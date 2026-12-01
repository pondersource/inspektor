export function inspectorFixture() {
  const core = 'https://atomicdata.dev/properties/';
  const classes = 'https://atomicdata.dev/classes/';
  const root = 'https://example.test/drive';
  const folder = root + '/folder';
  const emptyFolder = folder + '/empty';
  const app = root + '/inspektor';
  const table = app + '/data';
  const rowClass = app + '/row';
  const document = folder + '/notes';
  const row = table + '/notes';
  const file = folder + '/preview';
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNIZWD4DwACmAFlkpy+jQAAAABJRU5ErkJggg==';
  const rows = new Map();
  function put(subject, title, parent, types, extras = {}) {
    rows.set(subject, {
      [core + 'name']: title,
      [core + 'parent']: parent,
      [core + 'isA']: types,
      ...extras,
    });
  }
  put(root, 'Example Drive', undefined, [classes + 'Drive']);
  put(folder, 'Projects', root, [classes + 'Folder']);
  put(emptyFolder, 'Empty folder', folder, [classes + 'Folder']);
  put(app, 'Inspektor', root, [classes + 'Plugin']);
  put(table, 'Inspektor data', app, [classes + 'Table']);
  put(document, 'Notes', folder, [rowClass]);
  put(row, 'Private row', table, [rowClass]);
  put(file, 'Preview', folder, [classes + 'File'], {
    [core + 'filename']: 'preview.png',
    [core + 'mimetype']: 'image/png',
    [core + 'filesize']: 70,
  });
  const events = [];
  function resource(subject) {
    const stored = rows.get(subject);
    if (!stored) throw new Error('Missing fixture resource');
    const props = structuredClone(stored);
    return {
      subject, props, title: props[core + 'name'],
      get: key => props[key],
      set: (key, value) => { props[key] = value; },
      remove: key => { delete props[key]; },
      save: async () => { rows.set(subject, props); events.push(['save', subject]); },
      destroy: async () => { rows.delete(subject); events.push(['destroy', subject]); },
    };
  }
  const store = {
    getApp: async () => app,
    getData: async () => ({ table, rowClass }),
    getResource: async subject => resource(subject),
    getMany: async subjects => subjects.map(resource),
    query: async ({ property, value, page, pageSize }) => [...rows]
      .filter(([, props]) => props[property] === value)
      .map(([subject]) => subject)
      .slice(page * pageSize, (page + 1) * pageSize),
    apply: async intents => {
      events.push(['apply', intents]);
      for (const { subject } of intents) rows.delete(subject);
    },
    files: {
      read: async subject => {
        events.push(['read', subject]);
        return new Blob([Uint8Array.from(atob(png), char => char.charCodeAt(0))], { type: 'image/png' });
      },
    },
    ui: {
      confirm: async options => { events.push(['confirm', options]); return true; },
      pickResource: async () => document,
      openResource: async subject => { events.push(['open', subject]); },
      openExternal: async url => { events.push(['external', url]); return true; },
    },
  };
  return { store, core, root, app, folder, emptyFolder, table, document, row, file, rows, events };
}
