import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { openInspector } from '../drive/inspector.mjs';
import { inspectorFixture } from './drive-inspector-fixture.mjs';

const folderPath = subject => encodeURIComponent(subject) + '/';

test('browses Atomic Drive using stable paths and uses the host for previews and native links', async () => {
  const { store, folder, document, file, events } = inspectorFixture();
  const inspector = await openInspector(store);
  assert.equal(inspector.rootName, 'Example Drive');
  const listing = await inspector.getListing('');
  const path = folderPath(folder);
  assert.equal(listing[path].name, 'Projects');
  assert.deepEqual(inspector.getBreadcrumbs(path), [{ name: 'Projects', path }]);
  const children = await inspector.getListing(path);
  assert.equal(children[encodeURIComponent(document)].canEdit, false);
  const contents = await inspector.getFile(path + encodeURIComponent(file));
  assert.ok(contents.data instanceof Blob);
  assert.equal(contents.contentType, 'image/png');
  await inspector.openResource(path + encodeURIComponent(document));
  assert.deepEqual(events, [['read', file], ['open', document]]);

  const selected = await inspector.pickRoot();
  assert.equal(selected, encodeURIComponent(document));
  assert.equal(inspector.rootName, 'Notes');
  assert.deepEqual(Object.keys(await inspector.getListing('')), [selected]);
  assert.deepEqual(await inspector.getListing(selected + '/'), {});
});

test('validates listed children and routes mutations outside the app table to Atomic', async () => {
  const { store, core, folder, document, row, events } = inspectorFixture();
  const query = store.query;
  store.query = async args => args.value === folder ? [document, row] : query(args);
  const inspector = await openInspector(store);
  await inspector.getListing('');
  const path = folderPath(folder);
  assert.deepEqual(Object.keys(await inspector.getListing(path)), [encodeURIComponent(document)]);
  const documentPath = path + encodeURIComponent(document);
  const { data } = await inspector.getFile(documentPath);
  const next = { ...JSON.parse(data), [core + 'name']: 'Other' };
  await assert.rejects(inspector.storeFile('application/json', documentPath, JSON.stringify(next)), /Open this resource in Atomic/);
  await assert.rejects(inspector.remove(documentPath), /Open this resource in Atomic/);
  await assert.rejects(inspector.removeMany([documentPath]), /Open this resource in Atomic/);
  assert.deepEqual(events, []);
});

test('edits owned rows without changing ownership or overwriting newer values', async () => {
  const { store, core, app, table, row, rows, events } = inspectorFixture();
  const inspector = await openInspector(store);
  await inspector.getListing('');
  await inspector.getListing(folderPath(app));
  const folder = folderPath(app) + folderPath(table);
  await inspector.getListing(folder);
  const path = folder + encodeURIComponent(row);
  const original = JSON.parse((await inspector.getFile(path)).data);
  const changedOwner = { ...original, [core + 'parent']: app };
  await assert.rejects(inspector.storeFile('application/json', path, JSON.stringify(changedOwner)), /identity/);
  const updated = { ...original, [core + 'name']: 'New title' };
  await inspector.storeFile('application/json', path, JSON.stringify(updated));
  assert.equal(rows.get(row)[core + 'name'], 'New title');
  rows.get(row)[core + 'name'] = 'Changed outside this view';
  await assert.rejects(inspector.storeFile('application/json', path, JSON.stringify(original)), /changed/);
  assert.equal(await inspector.confirm('Delete?'), true);
  await inspector.removeMany([path]);
  assert.deepEqual(events, [
    ['save', row],
    ['confirm', { title: 'Delete?', confirmLabel: 'Delete', danger: true }],
    ['apply', [{ op: 'destroy', subject: row }]],
  ]);
  assert.equal(rows.has(row), false);
});
