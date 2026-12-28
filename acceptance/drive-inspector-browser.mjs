import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const bundle = readFileSync(process.argv[2] || 'atomic/inspektor-0.2.0.js', 'utf8');
const fixture = readFileSync(new URL('./drive-inspector-fixture.mjs', import.meta.url), 'utf8');

async function checkView() {
  const { store, core, document: subject, file, events } = inspectorFixture();
  const doc = window.document;
  async function waitFor(getValue, label) {
    for (let attempt = 0; attempt < 80; attempt++) {
      const value = getValue();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error('Missing ' + label + ': ' + doc.body.innerText.trim());
  }
  async function find(selector) {
    return waitFor(() => doc.querySelector(selector), selector);
  }
  async function clickListing(name) {
    const link = await waitFor(() => Array.from(doc.querySelectorAll('.listing a'))
      .find(el => el.querySelector('.name').textContent.trim() === name), name);
    link.click();
  }
  try {
    await view({ root: doc.getElementById('root'), store });
    await find('#app-container aside');
    if (doc.querySelector('#remotestorage-widget')) throw new Error('Remote storage widget loaded');
    if (!doc.querySelector('#app-container').classList.contains('connected')) throw new Error('Storage did not connect');
    await waitFor(() => doc.querySelector('.listing img.item-icon')?.naturalWidth > 0, 'embedded file icon');
    await clickListing('Projects');
    await clickListing('Empty folder');
    await waitFor(() => doc.querySelector('.breadcrumb-nav').textContent.includes('Empty folder'), 'empty-folder breadcrumb');
    Array.from(doc.querySelectorAll('.breadcrumb-nav a')).find(el => el.textContent === 'Projects').click();
    await clickListing('preview.png');
    await waitFor(() => doc.querySelector('.file-preview img')?.naturalWidth === 1, 'loaded image');
    if (!events.some(([kind, id]) => kind === 'read' && id === file)) throw new Error('Preview did not come from Atomic');
    (await find('.choose-resource')).click();
    await waitFor(() => doc.querySelector('#json-tree-view')?.textContent.includes('Notes'), 'JSON tree');
    (await find('button[title="Show source"]')).click();
    await waitFor(() => doc.querySelector('.file-preview').textContent.includes(core + 'name'), 'JSON source');
    if (doc.querySelector('button[title="Edit JSON"], button[title="Delete"]')) throw new Error('Non-owned resource has write controls');
    (await find('button[title="Open resource in Atomic"]')).click();
    await waitFor(() => events.some(([kind, id]) => kind === 'open' && id === subject), 'native navigation');
    (await find('.source-link button')).click();
    await waitFor(() => events.some(([kind, url]) => kind === 'external' && url.endsWith('/inspektor')), 'host-mediated source link');
    window.parent.postMessage({ result: 'PASS' }, '*');
  } catch (error) {
    window.parent.postMessage({ result: error.stack || error.message }, '*');
  }
}

const browser = await chromium.launch();
try {
  const csp = "default-src 'none'; script-src 'nonce-inspektor'; style-src 'unsafe-inline'; img-src data: blob:; media-src data:; connect-src 'none'";
  const js = `${bundle}\n${fixture}\n(${checkView.toString()})();`.replace(/<\/script/gi, '<\\/script');
  const frame = `<!doctype html>
      <div id="root"></div><script type="module" nonce="inspektor">${js}</script>`;
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const host = 'http://atomic.test';
  await page.route(`${host}/inspektor`, route => route.fulfill({ contentType: 'text/html', headers: {
    'content-security-policy': csp,
  }, body: frame }));
  await page.route(`${host}/`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <iframe src="/inspektor" sandbox="allow-scripts"></iframe><output></output>
    <script>
    const frame = document.querySelector('iframe');
    window.addEventListener('message', ({source, data}) => {
      if (source === frame.contentWindow) document.querySelector('output').textContent = data.result;
    });
    </script>` }));
  await page.goto(`${host}/`);
  try {
    await page.waitForFunction(() => document.querySelector('output').textContent, null, { timeout: 10_000 });
  } catch (error) {
    throw new Error(`Inspektor iframe did not report a result. ${errors.join(' ')}`, { cause: error });
  }
  assert.equal(await page.locator('output').textContent(), 'PASS');
  assert.deepEqual(errors, []);
  console.log('Inspektor iframe browser check passed');
} finally {
  await browser.close();
}
