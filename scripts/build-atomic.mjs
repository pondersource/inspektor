import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const output = process.argv[2] || 'atomic/inspektor-0.2.0.js';
const dist = mkdtempSync(join(tmpdir(), 'inspektor-atomic-'));

try {
  execFileSync(
    process.execPath,
    ['node_modules/ember-cli/bin/ember', 'build', '--environment=production', '--output-path', dist],
    { env: { ...process.env, INSPEKTOR_ATOMIC: 'true' }, stdio: 'inherit' },
  );

  const index = readFileSync(join(dist, 'index.html'), 'utf8');
  const config = index.match(/<meta name="inspektor\/config\/environment" content="([^"]+)"/)?.[1];
  if (!config) throw new Error('The Ember build did not include Inspektor configuration.');

  const scripts = [...index.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)]
    .map(([, src]) => src)
    .filter(src => src.startsWith('/assets/'))
    .map(src => readFileSync(join(dist, src), 'utf8'));
  if (scripts.length < 2) throw new Error('The Ember build did not include its application scripts.');

  const css = ['vendor.css', 'inspektor.css']
    .map(name => readFileSync(join(dist, 'assets', name), 'utf8'))
    .join('\n');

  const iconDir = join(dist, 'img', 'file-icons');
  const icons = Object.fromEntries(readdirSync(iconDir).filter(name => name.endsWith('.svg')).map(name => {
    const base64 = readFileSync(join(iconDir, name)).toString('base64');
    return [name, `data:image/svg+xml;base64,${base64}`];
  }));
  const declarations = {
    INSPEKTOR_CONFIG: config,
    INSPEKTOR_STYLES: css,
    INSPEKTOR_SCRIPTS: scripts,
    INSPEKTOR_ICONS: icons,
  };
  const globals = Object.entries(declarations).map(([name, value]) => `const ${name} = ${JSON.stringify(value)};\n`);
  const entry = readFileSync('drive/entry.mjs', 'utf8').replace(/^import .*\n/, '');
  const adapter = readFileSync('drive/inspector.mjs', 'utf8').replace('export async', 'async');
  const bundle = globals.join('') + adapter + entry;
  if (Buffer.byteLength(bundle) > 5 * 1024 * 1024) throw new Error('Inspektor exceeds the Atomic app module limit.');
  writeFileSync(output, bundle);
} finally {
  rmSync(dist, { recursive: true, force: true });
}
