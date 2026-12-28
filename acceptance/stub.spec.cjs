// These tests run on a stand-in for rs.js, see rs-stub/README.md.
const { test: base, expect } = require('@playwright/test');
const { fixtures } = require('./rs-stub/playwright.cjs');

const test = base.extend(fixtures);

const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const note = { title: 'Shopping', done: false, tags: ['home', 'food'] };

const rows = page => page.locator('.directory-listing').getByRole('listitem');
const names = page => rows(page).locator('.name');
const row = (page, name) => rows(page).filter({ has: page.getByText(name, { exact: true }) }).getByRole('link');
const category = (page, name) => page.getByRole('complementary').getByRole('link', { name, exact: true });
const breadcrumb = (page, name) => page.locator('.breadcrumb-nav').getByRole('link', { name, exact: true });
const preview = page => page.locator('.file-preview');
const notices = page => page.getByRole('status');
const details = page => page.locator('.meta');
/** The value of one field in the tree view of a JSON document. */
const value = (page, name) => preview(page).locator('.jsonView')
  .filter({ has: page.locator(':scope > .name').getByText(name, { exact: true }) }).last().locator(':scope > .value');

/** The app looks for changes every 10 seconds. */
const atNextCheck = { timeout: 20_000 };

async function change(page, name, text) {
  await value(page, name).dblclick();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

/** Answers the question that the action asks. */
async function answer(page, choice, action) {
  const dialog = page.waitForEvent('dialog').then(async dialog => {
    await dialog[choice]();
    return dialog.message();
  });
  await action();
  return dialog;
}

test('walks through the folders of all apps and shows a text', async ({ page, storage }) => {
  await storage.write('/notes/2026/todo.txt', 'Buy milk');
  await storage.write('/notes/readme.txt', 'About these notes');
  await storage.write('/contacts/ann', { name: 'Ann' });
  await storage.write('/public/photos/a.png', picture, 'image/png');

  await page.goto('/');
  await expect(page.getByRole('complementary')).toContainText('tester');
  await expect(names(page)).toHaveText(['contacts/', 'notes/', 'public/']);
  await category(page, 'notes').click();
  await expect(names(page)).toHaveText(['2026/', 'readme.txt']);
  await row(page, '2026/').click();
  await expect(names(page)).toHaveText(['todo.txt']);
  await row(page, 'todo.txt').click();
  await expect(preview(page)).toHaveText('Buy milk');
  await expect(details(page)).toContainText('text/plain');
  await expect(page.getByRole('button', { name: 'Edit JSON' })).toHaveCount(0);

  await page.reload();
  await expect(preview(page)).toHaveText('Buy milk');
  await breadcrumb(page, 'notes').click();
  await expect(names(page)).toHaveText(['2026/', 'readme.txt']);
  await breadcrumb(page, 'Home').click();
  await expect(names(page)).toHaveText(['contacts/', 'notes/', 'public/']);
});

test('a changed JSON document is saved, and a second device shows it', async ({ page, storage, newDevice }) => {
  await storage.write('/notes/shopping', note);
  await page.goto('/?path=notes/');
  await row(page, 'shopping').click();
  await expect(value(page, 'title')).toHaveText('Shopping');

  await page.getByRole('button', { name: 'Edit JSON' }).click();
  await change(page, 'title', 'Groceries');
  await change(page, 'done', 'true');
  expect(storage.json('/notes/shopping')).toEqual(note);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  await expect.poll(() => storage.json('/notes/shopping')).toEqual({ ...note, title: 'Groceries', done: true });
  expect(storage.contentType('/notes/shopping')).toMatch(/^application\/json/);
  expect(storage.paths()).toEqual(['/notes/shopping']);

  const other = await newDevice();
  await other.goto('/inspect?path=notes/shopping');
  for (const device of [page, other]) {
    await expect(value(device, 'title')).toHaveText('Groceries');
    await device.getByRole('button', { name: 'Show source' }).click();
    await expect(preview(device)).toHaveText(JSON.stringify({ ...note, title: 'Groceries', done: true }));
  }
});

test('cancelling an edit keeps the document as it was', async ({ page, storage }) => {
  await storage.write('/notes/shopping', note);
  await page.goto('/inspect?path=notes/shopping');
  await page.getByRole('button', { name: 'Edit JSON' }).click();
  await change(page, 'title', 'Groceries');
  await expect(value(page, 'title')).toHaveText('Groceries');
  await preview(page).getByRole('button', { name: 'Cancel editing' }).click();
  await expect(value(page, 'title')).toHaveText('Shopping');
  await value(page, 'title').dblclick();
  await expect(value(page, 'title')).not.toHaveAttribute('contenteditable');
  expect(storage.json('/notes/shopping')).toEqual(note);
});

test('shows a picture, links to it when it is public, and has no preview for other files', async ({ page, storage }) => {
  await storage.write('/photos/private.png', picture, 'image/png');
  await storage.write('/photos/data.bin', Buffer.from([1, 2, 3]));
  await storage.write('/public/photos/a b.png', picture, 'image/png');
  const shown = name => expect.poll(() => page.getByRole('img', { name }).evaluate(img => img.naturalWidth)).toBe(1);
  const link = page.getByRole('link', { name: 'Open document in new tab' });

  await page.goto('/?path=public/photos/');
  await row(page, 'a b.png').click();
  await shown('a b.png');
  await expect(link).toHaveAttribute('href', storage.href + '/public/photos/a%20b.png');

  await category(page, 'photos').click();
  await row(page, 'private.png').click();
  await shown('private.png');
  await expect(link).toHaveCount(0);

  await breadcrumb(page, 'photos').click();
  await row(page, 'data.bin').click();
  await expect(preview(page)).toHaveText('No preview available for this content type.');
});

test('deleting a file asks first, and then removes it from the storage', async ({ page, storage }) => {
  await storage.write('/notes/a.txt', 'A');
  await storage.write('/notes/b.txt', 'B');
  await page.goto('/?path=notes/');
  await row(page, 'a.txt').click();
  const remove = page.getByRole('button', { name: 'Delete', exact: true });
  expect(await answer(page, 'dismiss', () => remove.click())).toBe('Delete?');
  await expect(preview(page)).toHaveText('A');
  expect(storage.paths()).toEqual(['/notes/a.txt', '/notes/b.txt']);
  await answer(page, 'accept', () => remove.click());
  await expect(names(page)).toHaveText(['b.txt']);
  await expect.poll(() => storage.paths()).toEqual(['/notes/b.txt']);
});

test('deleting the files of a folder leaves its subfolders and the other folders', async ({ page, storage }) => {
  for (const path of ['/notes/a.txt', '/notes/b.txt', '/notes/old/c.txt', '/other/d.txt']) await storage.write(path, path);
  await page.goto('/?path=notes/');
  const remove = page.getByRole('button', { name: 'Delete documents/files' });
  expect(await answer(page, 'dismiss', () => remove.click())).toContain('Delete all 2 documents/files');
  await expect(rows(page)).toHaveCount(3);
  await answer(page, 'accept', () => remove.click());
  await expect.poll(() => storage.paths()).toEqual(['/notes/old/c.txt', '/other/d.txt']);
  await expect(names(page)).toHaveText(['notes/', 'other/']);
  await category(page, 'notes').click();
  await expect(names(page)).toHaveText(['old/']);
});

test('a folder that is opened again shows what other apps changed', async ({ page, storage }) => {
  await storage.write('/notes/a.txt', 'A');
  await page.goto('/?path=notes/');
  await expect(names(page)).toHaveText(['a.txt']);
  await breadcrumb(page, 'Home').click();
  await expect(names(page)).toHaveText(['notes/']);
  await storage.write('/notes/b.txt', 'B');
  await storage.write('/notes/a.txt', 'New A');
  await category(page, 'notes').click();
  await expect(names(page)).toHaveText(['a.txt', 'b.txt']);
  await row(page, 'a.txt').click();
  await expect(preview(page)).toHaveText('New A');
});

test('an open file and an open folder show what another device changed', async ({ page, storage, newDevice }) => {
  await storage.write('/notes/shopping', note);
  await storage.write('/notes/a.txt', 'A');
  await page.goto('/inspect?path=notes/shopping');
  await expect(value(page, 'title')).toHaveText('Shopping');
  const folder = await newDevice();
  await folder.goto('/?path=notes/');
  await expect(names(folder)).toHaveText(['a.txt', 'shopping']);
  const root = await newDevice();
  await root.goto('/');
  await expect(names(root)).toHaveText(['notes/']);

  await storage.write('/notes/shopping', { ...note, title: 'Groceries' });
  await storage.write('/notes/b.txt', 'B');
  await storage.write('/work/c.txt', 'C');
  await expect(value(page, 'title')).toHaveText('Groceries', atNextCheck);
  await expect(names(folder)).toHaveText(['a.txt', 'b.txt', 'shopping'], atNextCheck);
  await expect(names(root)).toHaveText(['notes/', 'work/'], atNextCheck);

  await storage.remove('/notes/shopping');
  await expect(names(page)).toHaveText(['a.txt', 'b.txt'], atNextCheck);
  await expect(names(folder)).toHaveText(['a.txt', 'b.txt'], atNextCheck);
  await expect(notices(page)).toHaveText('');
});

test('shows the version of another device when it changed the same file, and can put back the edit', async ({ page, storage, newDevice }) => {
  await storage.write('/notes/shopping', note);
  const theirs = { ...note, title: 'Theirs' };
  const mine = { ...note, title: 'Mine' };
  await page.goto('/inspect?path=notes/shopping');
  const other = await newDevice();
  await other.goto('/inspect?path=notes/shopping');

  await page.getByRole('button', { name: 'Edit JSON' }).click();
  await change(page, 'title', 'Mine');
  await storage.write('/notes/shopping', theirs);
  await expect(value(other, 'title')).toHaveText('Theirs', atNextCheck);
  await expect(value(page, 'title')).toHaveText('Mine');
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(notices(page)).toContainText('"shopping" was also changed on another device. That version is shown now.');
  await expect(value(page, 'title')).toHaveText('Theirs');
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  expect(storage.json('/notes/shopping')).toEqual(theirs);

  await notices(page).getByRole('button', { name: 'Use my version' }).click();
  await expect(value(page, 'title')).toHaveText('Mine');
  await expect(notices(page)).toHaveText('');
  expect(storage.json('/notes/shopping')).toEqual(mine);
  await expect(value(other, 'title')).toHaveText('Mine', atNextCheck);
});

test('an edit of a file that was deleted elsewhere can be put back', async ({ page, storage }) => {
  await storage.write('/notes/shopping', note);
  await storage.write('/notes/a.txt', 'A');
  await page.goto('/inspect?path=notes/shopping');
  await page.getByRole('button', { name: 'Edit JSON' }).click();
  await change(page, 'title', 'Mine');
  await storage.remove('/notes/shopping');
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(notices(page)).toContainText('"shopping" was deleted on another device.');
  await expect(names(page)).toHaveText(['a.txt']);
  expect(storage.paths()).toEqual(['/notes/a.txt']);
  await notices(page).getByRole('button', { name: 'Use my version' }).click();
  await expect(names(page)).toHaveText(['a.txt', 'shopping']);
  expect(storage.json('/notes/shopping')).toEqual({ ...note, title: 'Mine' });
});

test('a file that changed elsewhere is not deleted before it was seen', async ({ page, storage }) => {
  await storage.write('/notes/shopping', note);
  await page.goto('/inspect?path=notes/shopping');
  await expect(value(page, 'title')).toHaveText('Shopping');
  await storage.write('/notes/shopping', { ...note, title: 'Theirs' });
  const remove = page.getByRole('button', { name: 'Delete', exact: true });
  await answer(page, 'accept', () => remove.click());

  await expect(notices(page)).toContainText('"shopping" was changed on another device, so it was not deleted.');
  await expect(notices(page).getByRole('button', { name: 'Use my version' })).toHaveCount(0);
  await expect(value(page, 'title')).toHaveText('Theirs');
  await notices(page).getByRole('button', { name: 'Close' }).click();
  await expect(notices(page)).toHaveText('');
  await answer(page, 'accept', () => remove.click());
  await expect.poll(() => storage.paths()).toEqual([]);
});

test('asks to connect again when the access was withdrawn', async ({ page, storage }) => {
  await storage.write('/notes/a.txt', 'A');
  await page.goto('/');
  await expect(names(page)).toHaveText(['notes/']);
  storage.unauthorized = true;
  await storage.notify();
  await expect(page).toHaveURL(/\/connect$/);
  await expect(page.locator('.directory-listing')).toHaveCount(0);
  await expect(category(page, 'notes')).toHaveCount(0);
});

test('the way back up works when a folder has the name of its parent', async ({ page, storage }) => {
  await storage.write('/notes/2026/notes/a.txt', 'A');
  await page.goto('/?path=notes/2026/notes/');
  await breadcrumb(page, 'notes').first().click();
  await expect(names(page)).toHaveText(['2026/']);
});

test('opens a folder with a plus sign in its name', async ({ page, storage }) => {
  await storage.write('/notes/C++/a.txt', 'A');
  await page.goto('/?path=notes/');
  await row(page, 'C++/').click();
  await expect(names(page)).toHaveText(['a.txt']);
  await expect(breadcrumb(page, 'C++')).toBeVisible();
});

test('a public file has its link when it is reached from Home', async ({ page, storage }) => {
  await storage.write('/public/a.txt', 'A');
  await page.goto('/');
  await breadcrumb(page, 'Home').click();
  await expect(page).toHaveURL(/path=%2F$/);
  await row(page, 'public/').click();
  await row(page, 'a.txt').click();
  await expect(page.getByRole('link', { name: 'Open document in new tab' })).toBeVisible();
});

test('a document that says it is JSON but is not still shows its text', async ({ page, storage }) => {
  await storage.write('/notes/broken.json', '{"title": ', 'application/json');
  await page.goto('/inspect?path=notes/broken.json');
  await expect(preview(page)).toContainText('{"title":');
  await expect(page.getByRole('button', { name: 'Edit JSON' })).toHaveCount(0);
});

test.describe('without a connection', () => {
  test.use({ connected: false });

  test('connects through the storage widget, and forgets everything after disconnecting', async ({ page, storage }) => {
    await storage.write('/notes/a.txt', 'A');
    await page.goto('/?path=notes/');
    await expect(page).toHaveURL(/\/connect$/);
    await page.getByRole('button', { name: 'RemoteStorage' }).click();
    const address = page.locator('input[name=rs-user-address]');
    const connect = page.getByRole('button', { name: 'Connect', exact: true });
    await address.fill('someone@else.test');
    await connect.click();
    await expect(page.locator('.rs-box-sign-in')).toContainText('not found');
    await address.fill(storage.userAddress);
    await connect.click();

    await category(page, 'notes').click();
    await expect(names(page)).toHaveText(['a.txt']);
    await page.getByRole('link', { name: 'disconnect' }).click();
    await expect(page).toHaveURL(/\/connect$/);
    await expect(page.locator('.directory-listing')).toHaveCount(0);
    await page.goto('/?path=notes/');
    await expect(page).toHaveURL(/\/connect$/);
    expect(storage.paths()).toEqual(['/notes/a.txt']);
  });
});
