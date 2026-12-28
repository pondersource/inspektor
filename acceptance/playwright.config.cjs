const { defineConfig } = require('@playwright/test');

const app = (port, env) => ({
  command: `npm start -- --host 127.0.0.1 --port ${port} --live-reload=false`,
  cwd: '..',
  env,
  url: `http://127.0.0.1:${port}`,
  timeout: 180_000,
});

module.exports = defineConfig({
  testDir: '.',
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  use: { locale: 'en-US', serviceWorkers: 'block', trace: 'retain-on-failure' },
  projects: [
    { name: 'stub', testMatch: 'stub.spec.cjs', use: { baseURL: 'http://127.0.0.1:8300' } },
    { name: 'real rs.js', testMatch: 'remotestorage.spec.cjs', use: { baseURL: 'http://127.0.0.1:8301' } },
  ],
  webServer: [
    // RS_STUB replaces rs.js with uncached-stub.mjs, see ember-cli-build.js.
    app(8300, { RS_STUB: '1' }),
    app(8301, {}),
    { command: 'node rs-stub/storage-server.cjs 8302', url: 'http://127.0.0.1:8302' },
  ],
});
