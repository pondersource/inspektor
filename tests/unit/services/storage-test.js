import EmberObject from '@ember/object';
import { moduleFor, test } from 'ember-qunit';

moduleFor('service:storage', 'Unit | Service | storage', {
  // Specify the other units that are required for this test.
  // needs: ['service:foo']
});

test('missing content type does not turn a file into a folder', async function(assert) {
  const service = this.subject();
  service.set('client', {
    getListing: async () => ({ 'subfolder/': true, 'empty-file': { 'Content-Length': 0 } })
  });

  const [folder, file] = await service.fetchListing('category/');

  assert.true(folder.isFolder);
  assert.false(file.isFolder);
  assert.equal(file.type, 'application/octet-stream');
  assert.equal(file.size, 0);
});


test('provider media reads use the storage client instead of public links', async function(assert) {
  const service = this.subject();
  service.set('rs', { backend: 'googledrive', remote: {} });
  service.set('client', {
    getFile: async (path) => {
      assert.equal(path, 'pictures/image.png');
      return { data: new Uint8Array([0, 128, 255]).buffer };
    },
    getItemURL: () => { throw new Error('Must not request a public sharing URL'); }
  });
  const blob = await service.fetchMedia('pictures/image.png', 'image/png');
  assert.equal(blob.type, 'image/png');
  assert.equal(blob.size, 3);
});

test('resolves extensionless Dropbox JSON from the downloaded file', async function(assert) {
  const service = this.subject();
  const metadata = EmberObject.create({ path: 'bookmarks/archive/id', type: 'application/octet-stream', isBinary: true });
  service.set('client', { getFile: async path => {
    assert.equal(path, 'bookmarks/archive/id');
    return { data: { title: 'fixture' }, contentType: 'application/json; charset=UTF-8' };
  } });
  await service.resolveDocumentType(metadata);
  assert.equal(metadata.type, 'application/json');
  assert.false(metadata.isBinary);
});

test('does not guess JSON for unknown binary files', async function(assert) {
  const service = this.subject();
  const metadata = EmberObject.create({ path: 'file', type: 'application/octet-stream', isBinary: true });
  service.set('client', { getFile: async () => ({ data: new ArrayBuffer(4), contentType: 'application/octet-stream' }) });
  await service.resolveDocumentType(metadata);
  assert.equal(metadata.type, 'application/octet-stream');
  assert.true(metadata.isBinary);
});

/** A storage that has one file, and refuses changes to another version of it. */
function fakeRemote(file) {
  const allows = ({ ifMatch, ifNoneMatch }) => ifNoneMatch ? !file : !ifMatch || file && ifMatch === file.revision;
  return {
    get: async (path, { ifNoneMatch } = {}) => {
      if (!file) { return { statusCode: 404 }; }
      return ifNoneMatch === file.revision ? { statusCode: 304 } : { statusCode: 200, ...file };
    },
    put: async (path, body, contentType, options) => {
      if (!allows(options)) { return { statusCode: 412 }; }
      file = { body, contentType, revision: 'saved' };
      return { statusCode: 200, revision: 'saved' };
    },
    delete: async (path, options) => {
      if (!allows(options)) { return { statusCode: 412 }; }
      file = null;
      return { statusCode: 200 };
    },
    read: () => file && file.body
  };
}

function serviceWith(context, file) {
  const service = context.subject();
  const remote = fakeRemote(file);
  service.set('rs', { remote, getCurrentSyncInterval: () => 10000 });
  return { service, remote };
}

test('a file that changed elsewhere is not overwritten, unless the person asks for it', async function(assert) {
  const { service, remote } = serviceWith(this, { body: '{"title":"Theirs"}', revision: '2' });
  const { theirs } = await service.saveFile('notes/a', 'application/json', '{"title":"Mine"}', { revision: '1' });
  assert.equal(theirs.data, '{"title":"Theirs"}');
  assert.equal(remote.read(), '{"title":"Theirs"}');

  const [conflict] = service.get('conflicts');
  assert.equal(conflict.message, '"a" was also changed on another device. That version is shown now.');
  await service.useMyVersion(conflict);
  assert.equal(remote.read(), '{"title":"Mine"}');
  assert.equal(service.get('conflicts.length'), 0);
});

test('saving the same content as another device is no conflict', async function(assert) {
  const { service } = serviceWith(this, { body: '{ "title": "Same" }', revision: '2' });
  const saved = await service.saveFile('notes/a', 'application/json', '{"title":"Same"}', { revision: '1' });
  assert.deepEqual(saved, { revision: '2' });
  assert.equal(service.get('conflicts.length'), 0);
});

test('a file that was deleted elsewhere can be put back, but not over a newer one', async function(assert) {
  const { service, remote } = serviceWith(this, null);
  const { theirs } = await service.saveFile('notes/a', 'text/plain', 'Mine', { revision: '1' });
  assert.true(theirs.deleted);
  const [conflict] = service.get('conflicts');
  await remote.put('/notes/a', 'Newer', 'text/plain', {});
  await service.useMyVersion(conflict);
  assert.equal(remote.read(), 'Newer');
  assert.equal(service.get('conflicts.length'), 1);
  await service.useMyVersion(service.get('conflicts')[0]);
  assert.equal(remote.read(), 'Mine');
});

test('a change that comes in between looking and saving is not overwritten either', async function(assert) {
  const { service, remote } = serviceWith(this, { body: 'Seen', revision: '1' });
  const put = remote.put;
  remote.put = async (...args) => {
    await put(null, 'Theirs', 'text/plain', {});
    return put(...args);
  };
  const { theirs } = await service.saveFile('notes/a', 'text/plain', 'Mine', { revision: '1' });
  assert.equal(theirs.data, 'Theirs');
  assert.equal(remote.read(), 'Theirs');
});

test('a failed request is an error and not a conflict', async function(assert) {
  const { service } = serviceWith(this, { body: 'A', revision: '1' });
  service.get('rs').remote.put = service.get('rs').remote.delete = async () => ({ statusCode: 507 });
  await assert.rejects(service.saveFile('notes/a', 'text/plain', 'Mine', { revision: '1' }), /507/);
  await assert.rejects(service.removeFile('notes/a', { revision: '1' }), /507/);
  assert.equal(service.get('conflicts.length'), 0);
});
