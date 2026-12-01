const core = 'https://atomicdata.dev/properties/';
const parent = core + 'parent';
const isA = core + 'isA';
const driveClass = 'https://atomicdata.dev/classes/Drive';
const fileClass = 'https://atomicdata.dev/classes/File';
const directoryClasses = [driveClass, 'https://atomicdata.dev/classes/Folder', 'https://atomicdata.dev/classes/Table'];
const protectedProperties = new Set([
  '@id', parent, isA, core + 'read', core + 'write', core + 'createdBy', core + 'lastCommit',
]);
const pageSize = 100;

function classes(resource) {
  const values = resource.get(isA);
  return Array.isArray(values) ? values : [];
}

function labelOf(resource) {
  return resource.get(core + 'filename') || resource.title || resource.get(core + 'name') || resource.subject;
}

function metadataOf(resource) {
  return { '@id': resource.subject, ...resource.props };
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Adapt the readable Atomic resource hierarchy to Inspektor's directory/document API. */
export async function openInspector(store) {
  const appSubject = await store.getApp();
  const data = await store.getData();
  const entries = new Map();
  const snapshots = new Map();
  const app = await store.getResource(appSubject);
  const table = data?.table && await store.getResource(data.table).catch(() => undefined);
  const ownTable = table?.get(parent) === appSubject ? table.subject : undefined;
  const drive = await findDrive(app);
  let root = drive;
  let pickedDocument;

  async function findDrive(resource) {
    const seen = new Set();
    let candidate = resource;
    while (candidate && !seen.has(candidate.subject) && seen.size < 30) {
      if (classes(candidate).includes(driveClass)) return candidate;
      seen.add(candidate.subject);
      const container = candidate.get(parent);
      if (typeof container !== 'string' || seen.has(container)) return;
      try {
        candidate = await store.getResource(container);
      } catch {
        return;
      }
    }
  }

  function record(prefix, resource) {
    const resourceClasses = classes(resource);
    const isFile = resourceClasses.includes(fileClass);
    const isDirectory = resourceClasses.some(value => directoryClasses.includes(value));
    const path = prefix + encodeURIComponent(resource.subject) + (isDirectory ? '/' : '');
    const ownRow = Boolean(ownTable && data.rowClass &&
      resource.get(parent) === ownTable && resourceClasses.includes(data.rowClass));
    const canEdit = ownRow && !isFile && !isDirectory;
    const name = labelOf(resource);
    const filePreview = isFile && typeof store.files?.read === 'function';
    const contentType = isDirectory ? undefined : filePreview
      ? resource.get(core + 'mimetype') || 'application/octet-stream'
      : 'application/json';
    const result = {
      resource,
      name,
      path,
      filePreview,
      info: {
        'Content-Type': contentType,
        'Content-Length': filePreview ? resource.get(core + 'filesize') : null,
        'ETag': resource.get(core + 'lastCommit'),
        name,
        canEdit,
        canDelete: ownRow && !isDirectory,
        childrenPath: isDirectory ? undefined : path + '/',
      },
    };
    entries.set(path, result);
    if (!isDirectory) entries.set(path + '/', result);
    return result;
  }

  function inspectPath(path) {
    const entry = entries.get(path);
    if (!entry) throw new Error('Choose a resource from the current listing.');
    return entry;
  }

  async function editableRow(path, permission) {
    const entry = inspectPath(path);
    const resource = await store.getResource(entry.resource.subject);
    const table = data?.table ? await store.getResource(data.table) : undefined;
    if (!entry.info[permission] || !table || table.get(parent) !== appSubject ||
        resource.get(parent) !== table.subject || !classes(resource).includes(data.rowClass)) {
      throw new Error('Open this resource in Atomic to make changes.');
    }
    return resource;
  }

  async function fetchChildren(subject) {
    if (!subject) return [];
    const children = [];
    const seen = new Set([subject]);
    for (let page = 0; ; page += 1) {
      const subjects = await store.query({ property: parent, value: subject, page, pageSize });
      const fresh = subjects.filter(id => !seen.has(id) && seen.add(id));
      if (fresh.length) {
        const rows = await store.getMany(fresh);
        children.push(...rows.filter(row => !row.error && row.get(parent) === subject));
      }
      if (subjects.length < pageSize || !fresh.length) return children;
    }
  }

  return {
    get rootName() { return root ? labelOf(root) : 'Atomic Drive'; },
    canPick: typeof store.ui?.pickResource === 'function',
    canOpen: typeof store.ui?.openResource === 'function',
    canChooseExternal: typeof store.ui?.openExternal === 'function',
    async getListing(path) {
      path = path === '/' ? '' : path;
      const directory = path ? inspectPath(path).resource : root;
      if (!path && pickedDocument) {
        const entry = record('', pickedDocument);
        return { [entry.path]: entry.info };
      }
      return Object.fromEntries((await fetchChildren(directory?.subject)).map(resource => {
        const entry = record(path, resource);
        const name = path ? entry.path.slice(path.length) : entry.path;
        return [name, entry.info];
      }));
    },
    getBreadcrumbs(path) {
      let prefix = '';
      return path.split('/').filter(Boolean).map(segment => {
        prefix += segment + '/';
        return { name: inspectPath(prefix).name, path: prefix };
      });
    },
    async pickRoot() {
      const subject = await store.ui.pickResource({ title: 'Choose a resource to inspect' });
      if (!subject) return undefined;
      const resource = await store.getResource(subject);
      entries.clear();
      snapshots.clear();
      root = resource;
      pickedDocument = classes(resource).some(value => directoryClasses.includes(value)) ? undefined : resource;
      return pickedDocument ? record('', resource).path : null;
    },
    async getFile(path) {
      const entry = inspectPath(path);
      const resource = await store.getResource(entry.resource.subject);
      if (entry.filePreview) {
        // The host resolves this File resource and controls readable bytes.
        const blob = await store.files.read(resource.subject);
        if (!(blob instanceof Blob)) throw new Error('No file content returned by Atomic.');
        const contentType = blob.type || entry.info['Content-Type'];
        const data = /^(image|audio|video)\//i.test(contentType) ? blob : await blob.text();
        return { data, contentType };
      }
      const json = metadataOf(resource);
      snapshots.set(path, json);
      return { data: JSON.stringify(json, null, 2), contentType: 'application/json' };
    },
    async storeFile(_type, path, text) {
      const original = snapshots.get(path);
      const edited = JSON.parse(text);
      if (!original || !edited || typeof edited !== 'object' || Array.isArray(edited)) {
        throw new Error('An Atomic resource must be a JSON object.');
      }
      const resource = await editableRow(path, 'canEdit');
      const current = metadataOf(resource);
      const changes = [...new Set([...Object.keys(original), ...Object.keys(edited)])]
        .filter(key => !same(original[key], edited[key]));
      for (const key of changes) {
        if (protectedProperties.has(key) || !/^https?:\/\//i.test(key)) {
          throw new Error('Resource identity, classes, parent, and access settings can only be edited in Atomic.');
        }
        if (!same(original[key], current[key])) throw new Error('The resource changed. Reopen it before editing.');
      }
      for (const key of changes) {
        if (Object.hasOwn(edited, key)) resource.set(key, edited[key]);
        else resource.remove(key);
      }
      if (changes.length) await resource.save();
      snapshots.set(path, edited);
      return resource.get(core + 'lastCommit');
    },
    async confirm(message) {
      return typeof store.ui?.confirm === 'function' &&
        await store.ui.confirm({ title: message, confirmLabel: 'Delete', danger: true });
    },
    async remove(path) {
      const resource = await editableRow(path, 'canDelete');
      return resource.destroy();
    },
    async removeMany(paths) {
      if (typeof store.apply !== 'function') throw new Error('This host does not support bulk deletion.');
      const rows = await Promise.all(paths.map(path => editableRow(path, 'canDelete')));
      return store.apply(rows.map(row => ({ op: 'destroy', subject: row.subject })));
    },
    canRemoveMany: typeof store.apply === 'function',
    async openResource(path) {
      const resource = inspectPath(path).resource;
      return store.ui.openResource(resource.subject);
    },
    async openExternal(url) {
      return store.ui.openExternal(url);
    },
  };
}
