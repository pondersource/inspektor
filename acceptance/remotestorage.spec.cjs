// These tests use the real rs.js and a real storage server.
const { test, expect } = require('@playwright/test');
const { connect, signUp } = require('./rs-stub/real.cjs');

const origin = 'http://localhost:8302';
const names = page => page.locator('.directory-listing .name');
const row = (page, name) => page.locator('.directory-listing').getByRole('link').filter({ has: page.getByText(name, { exact: true }) });
const title = page => page.locator('.file-preview .value.string');

/** Connects, and returns a function that sends requests to the storage as another app would. */
async function open(page, request) {
  const account = await signUp(request, origin);
  await page.goto('/');
  await connect(page, account);
  await expect(page.getByRole('complementary')).toContainText(account.username);
  const { href, token } = await page.evaluate(() => JSON.parse(localStorage.getItem('remotestorage:wireclient')));
  return (method, path, body, type) => request.fetch(href + path, {
    method, data: body, headers: { Authorization: 'Bearer ' + token, ...(type && { 'Content-Type': type }) },
  });
}

test('shows, changes and deletes the files of the storage', async ({ page, request }) => {
  const send = await open(page, request);
  await send('PUT', '/notes/a.json', JSON.stringify({ title: 'Before' }), 'application/json');
  await send('PUT', '/notes/b.txt', 'Hello', 'text/plain');

  await page.goto('/?path=notes/');
  await expect(names(page)).toHaveText(['a.json', 'b.txt']);
  await expect(row(page, 'b.txt')).toContainText('5 bytes');
  await expect(row(page, 'b.txt')).toContainText('text/plain');
  await row(page, 'a.json').click();
  await page.getByRole('button', { name: 'Edit JSON' }).click();
  await title(page).dblclick();
  await page.keyboard.type('After');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  expect(await (await send('GET', '/notes/a.json')).json()).toEqual({ title: 'After' });

  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(names(page)).toHaveText(['b.txt']);
  expect((await send('GET', '/notes/a.json')).status()).toBe(404);
});

test('says so when a change cannot be saved, and saves it when the network is back', async ({ page, request }) => {
  const send = await open(page, request);
  await send('PUT', '/notes/a.json', JSON.stringify({ title: 'Before' }), 'application/json');
  await page.goto('/inspect?path=notes/a.json');
  await page.getByRole('button', { name: 'Edit JSON' }).click();
  await title(page).dblclick();
  await page.keyboard.type('After');
  await page.keyboard.press('Enter');

  const messages = [];
  page.on('dialog', dialog => {
    messages.push(dialog.message());
    return dialog.accept();
  });
  await page.context().setOffline(true);
  const save = page.getByRole('button', { name: 'Save changes' });
  await save.click();
  await expect.poll(() => messages).toContainEqual(expect.stringContaining('Failed to update the file'));
  expect(await (await send('GET', '/notes/a.json')).json()).toEqual({ title: 'Before' });

  await page.context().setOffline(false);
  await save.click();
  await expect(save).toHaveCount(0);
  await expect(title(page)).toHaveText('After');
  expect(await (await send('GET', '/notes/a.json')).json()).toEqual({ title: 'After' });
});

test('an edit that was made offline loses from a change on another device, and can be put back', async ({ page, request }) => {
  const send = await open(page, request);
  await send('PUT', '/notes/a.json', JSON.stringify({ title: 'Before' }), 'application/json');
  await page.goto('/inspect?path=notes/a.json');
  await expect(title(page)).toHaveText('Before');
  await send('PUT', '/notes/a.json', JSON.stringify({ title: 'Seen' }), 'application/json');
  await expect(title(page)).toHaveText('Seen', { timeout: 20_000 });

  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Edit JSON' }).click();
  await title(page).dblclick();
  await page.keyboard.type('Mine');
  await page.keyboard.press('Enter');
  await send('PUT', '/notes/a.json', JSON.stringify({ title: 'Theirs' }), 'application/json');
  await page.context().setOffline(false);
  await page.getByRole('button', { name: 'Save changes' }).click();

  const notice = page.getByRole('status');
  await expect(notice).toContainText('"a.json" was also changed on another device. That version is shown now.');
  await expect(title(page)).toHaveText('Theirs');
  expect(await (await send('GET', '/notes/a.json')).json()).toEqual({ title: 'Theirs' });

  await notice.getByRole('button', { name: 'Use my version' }).click();
  await expect(title(page)).toHaveText('Mine');
  await expect(notice).toHaveText('');
  expect(await (await send('GET', '/notes/a.json')).json()).toEqual({ title: 'Mine' });

  await send('DELETE', '/notes/a.json');
  await expect(page).toHaveURL(url => !url.pathname.startsWith('/inspect'), { timeout: 20_000 });
});
