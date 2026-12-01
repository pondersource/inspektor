import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const bundle = readFileSync(process.argv[2] || 'atomic/inspektor-0.2.0.js', 'utf8');
const fixture = readFileSync(new URL('./drive-inspector-fixture.mjs', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'inspektor-browser-'));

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
    parent.postMessage({ result: 'PASS' }, '*');
  } catch (error) {
    parent.postMessage({ result: error.stack || error.message }, '*');
  }
}

try {
  const csp = "default-src 'none'; script-src 'nonce-inspektor'; style-src 'unsafe-inline'; img-src data: blob:; media-src data:; connect-src 'none'";
  const js = `${bundle}\n${fixture}\n(${checkView.toString()})();`.replace(/<\/script/gi, '<\\/script');
  const frame = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}">
      <div id="root"></div><script type="module" nonce="inspektor">${js}</script>`;
  const page = join(dir, 'index.html');
  writeFileSync(page, `<!doctype html><iframe sandbox="allow-scripts"></iframe><output>Waiting for Inspektor</output>
    <script>
    const frame = document.querySelector('iframe');
    window.addEventListener('message', ({source, data}) => {
      if (source === frame.contentWindow) document.querySelector('output').textContent = data.result;
    });
    frame.srcdoc = ${JSON.stringify(frame).replaceAll('<', '\\u003c')};
    </script>`);
  const output = execFileSync(process.env.CHROME_BIN || 'google-chrome', [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--virtual-time-budget=12000', '--dump-dom', `--user-data-dir=${join(dir, 'profile')}`,
    pathToFileURL(page).href,
  ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 45_000 });
  const result = output.match(/<output>([\s\S]*?)<\/output>/)?.[1];
  assert.equal(result, 'PASS');
  console.log('Inspektor iframe browser check passed');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
