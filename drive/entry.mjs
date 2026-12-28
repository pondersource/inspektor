import { openInspector } from './inspector.mjs';

export async function view({ root, store }) {
  const inspector = await openInspector(store);
  const nonce = document.querySelector('script[nonce]')?.nonce;
  if (!nonce) throw new Error('Atomic did not supply a script nonce.');

  const config = document.createElement('meta');
  config.name = 'inspektor/config/environment';
  config.content = INSPEKTOR_CONFIG;
  document.head.append(config);

  const styles = document.createElement('style');
  styles.textContent = INSPEKTOR_STYLES;
  document.head.append(styles);

  // Ember's legacy loader and vendor assets are classic scripts sharing globals.
  for (const source of INSPEKTOR_SCRIPTS) {
    const script = document.createElement('script');
    script.nonce = nonce;
    script.textContent = source;
    document.head.append(script);
    script.remove();
  }

  const require = window.require;
  const App = require('inspektor/app').default;
  const options = require('inspektor/config/environment').default.APP;
  const app = App.create({ ...options, rootElement: root, autoboot: false });
  app.register('atomic:inspector', inspector, { instantiate: false });
  app.inject('service:storage', 'atomicInspector', 'atomic:inspector');
  app.register('atomic:icons', INSPEKTOR_ICONS, { instantiate: false });
  app.inject('component:item-icon', 'icons', 'atomic:icons');
  await app.visit('/');
}
