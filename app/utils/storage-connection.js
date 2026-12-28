import RemoteStorage from 'remotestoragejs';
import { inspectionModule } from '@pondersource/rs-apps';
import storageApiKeys from '../config/storage-providers';
import { configureProviderRedirects } from './provider-redirects';
import Widget from 'remotestorage-widget';

export default function connect(storage) {
  RemoteStorage.Atomic.loadSDK = window.loadPonderSourceAtomicSDK;
  const rs = new RemoteStorage({
    cache: false
  });

  rs.addModule(inspectionModule(rs));
  rs.access.claim('*', 'rw');

  rs.setApiKeys(storageApiKeys);
  configureProviderRedirects(rs, '/connect');

  const widget = new Widget(rs, {
    solidProviders: { allowAnyProvider: true },
    skipInitial: true
  });

  // Attach widget to DOM
  widget.attach();

  rs.on('ready', () => {
    console.debug('rs.on ready');
    // storage.set('connecting', false);
  });

  rs.on('connected', () => {
    console.debug('rs.on connected');
    storage.set('connecting', false);
    storage.set('connected', true);
    storage.set('userAddress', storage.get('rs').remote.userAddress);
  });

  rs.on('not-connected', () => {
    console.debug('rs.on not-connected');
    storage.set('connecting', false);
    storage.set('connected', false);
  });

  rs.on('disconnected', () => {
    console.debug('rs.on disconnected');
    storage.set('connecting', false);
    storage.set('connected', false);
  });

  rs.on('connecting', () => {
    console.debug('rs.on connecting');
    storage.set('connecting', true);
    storage.set('connected', false);
  });

  rs.on('authing', () => {
    console.debug('rs.on authing');
    storage.set('connecting', true);
    storage.set('connected', false);
  });

  storage.set('rs', rs);
  storage.set('widget', widget);
  storage.set('client', rs.inspection);
}
