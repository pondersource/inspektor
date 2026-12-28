import EmberObject from '@ember/object';
import Service from '@ember/service';
import { computed, observer } from '@ember/object';
import { isEmpty } from '@ember/utils';
import { later } from '@ember/runloop';
import { A } from '@ember/array';
import { Promise } from 'rsvp';
import RemoteStorage from 'remotestoragejs';
import { inspectionModule } from '@pondersource/rs-apps';
import storageApiKeys from '../config/storage-providers';
import { configureProviderRedirects } from '../utils/provider-redirects';
import Widget from 'remotestorage-widget';
import simpleContentType from 'inspektor/utils/simple-content-type';
import sameContent from 'inspektor/utils/same-content';

const isSaved = ({ statusCode }) => [200, 201, 204].includes(statusCode);

export default Service.extend({

  rs: null,
  widget: null,
  connecting: true,
  connected: false,
  unauthorized: false,
  userAddress: null,
  disconnected: computed.not('connected'),
  client: null,
  rootListing: null,
  // Changes made here that lost from a change on another device
  conflicts: null,

  setup: function() {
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
      // this.set('connecting', false);
    });

    rs.on('connected', () => {
      console.debug('rs.on connected');
      this.set('connecting', false);
      this.set('connected', true);
      this.set('userAddress', this.get('rs').remote.userAddress);
    });

    rs.on('not-connected', () => {
      console.debug('rs.on not-connected');
      this.set('connecting', false);
      this.set('connected', false);
    });

    rs.on('disconnected', () => {
      console.debug('rs.on disconnected');
      this.set('connecting', false);
      this.set('connected', false);
    });

    rs.on('connecting', () => {
      console.debug('rs.on connecting');
      this.set('connecting', true);
      this.set('connected', false);
    });

    rs.on('authing', () => {
      console.debug('rs.on authing');
      this.set('connecting', true);
      this.set('connected', false);
    });

    this.set('rs', rs);
    this.set('widget', widget);
    this.set('client', rs.inspection);
    this.set('conflicts', A());
    this.followers = new Set();
    this.checkForChanges = this.checkForChanges.bind(this);
    document.addEventListener('visibilitychange', this.checkForChanges);
    this.scheduleCheck(rs.getCurrentSyncInterval());
  }.on('init'),

  willDestroy() {
    clearTimeout(this.checkTimer);
    document.removeEventListener('visibilitychange', this.checkForChanges);
    this._super(...arguments);
  },

  connectedChange: observer('connected', function() {
    if (this.get('connected')) {
      this.fetchRootListing();
    } else {
      this.clearLocalData();
    }
  }),

  clearLocalData() {
    this.setProperties({
      userAddress: null,
      rootListing: null,
      conflicts: A()
    });
  },

  /**
   * Calls `check` regularly, to show what other apps and devices changed.
   * rs.js only sends change events for files that it caches, and this app has
   * the cache turned off. Returns a function that stops it.
   */
  follow(check) {
    this.followers.add(check);
    return () => this.followers.delete(check);
  },

  scheduleCheck(delay) {
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(this.checkForChanges, delay);
  },

  /** Checks now, after a check that is still busy. */
  checkForChanges() {
    this.checking = Promise.resolve(this.checking).then(() => this.runChecks());
    return this.checking;
  },

  async runChecks() {
    const start = Date.now();
    if (this.get('connected') && !document.hidden) {
      await Promise.all([...this.followers].map(async check => {
        try {
          await check();
        } catch (error) {
          console.debug('Could not check for changes', error);
        }
      }));
    }
    if (this.isDestroying) { return; }
    // Some storages need a request for each file in a folder, so take it slower there
    this.scheduleCheck(Math.max(this.get('rs').getCurrentSyncInterval(), 10 * (Date.now() - start)));
  },

  fetchRootListing() {
    this.fetchListing('').then(items => {
      this.set('rootListing', items.sortBy('name'));
    });
  },

  waitForConnectionState() {
    return new Promise(resolve => {
      const check = () => {
        if (this.get('connecting')) {
          later(check, 20);
        } else {
          resolve();
        }
      };
      check();
    });
  },

  async fetchMedia(path, type) {
    const file = await this.get('client').getFile(path);
    if (!file) throw new Error('File not found');
    return new Blob([file.data], { type });
  },

  /** The file, null when it still has this revision, or `{ deleted: true }`. */
  async getNewerFile(path, revision) {
    const file = await this.get('rs').remote.get('/' + path, revision ? { ifNoneMatch: revision } : {});
    if (file.statusCode === 404) { return { deleted: true }; }
    if (file.statusCode === 304 || revision && file.revision === revision) { return null; }
    if (file.statusCode !== 200) { throw new Error(`Reading ${path} failed with status ${file.statusCode}`); }
    return { data: file.body, contentType: file.contentType, revision: file.revision };
  },

  /**
   * Saves a file, unless it is no longer the version that `known` tells about.
   * The version on the storage then stays, as with the conflicts of rs.js, and
   * is returned as `theirs`.
   */
  async saveFile(path, type, content, known) {
    // Some servers ignore the condition below when the file was deleted, so look first
    let theirs = known.revision ? await this.getNewerFile(path, known.revision) : null;
    if (!theirs) {
      const condition = known.deleted ? { ifNoneMatch: '*' } : known.revision ? { ifMatch: known.revision } : {};
      const response = await this.get('rs').remote.put('/' + path, content, type, condition);
      if (isSaved(response)) {
        this.dismissConflict(path);
        return { revision: response.revision };
      }
      if (response.statusCode !== 412) { throw new Error(`Saving ${path} failed with status ${response.statusCode}`); }
      theirs = await this.getNewerFile(path);
    }

    if (!theirs.deleted && sameContent(theirs.data, content)) {
      this.dismissConflict(path);
      return { revision: theirs.revision };
    }
    this.addConflict(path, { theirs, mine: { type, content } });
    return { theirs };
  },

  /** Deletes a file, unless it is no longer the version that `known` tells about. */
  async removeFile(path, known) {
    const response = await this.get('rs').remote.delete('/' + path, known.revision ? { ifMatch: known.revision } : {});
    if (response.statusCode === 412) {
      const theirs = await this.getNewerFile(path);
      if (!theirs.deleted) {
        this.addConflict(path, { theirs });
        return { theirs };
      }
    } else if (!isSaved(response) && response.statusCode !== 404) {
      throw new Error(`Deleting ${path} failed with status ${response.statusCode}`);
    }
    this.dismissConflict(path);
    return {};
  },

  addConflict(path, { theirs, mine }) {
    const name = path.slice(path.lastIndexOf('/') + 1);
    const message = theirs.deleted ? `"${name}" was deleted on another device.`
      : mine ? `"${name}" was also changed on another device. That version is shown now.`
        : `"${name}" was changed on another device, so it was not deleted.`;
    this.dismissConflict(path);
    this.get('conflicts').pushObject({ path, message, theirs, mine });
  },

  dismissConflict(path) {
    this.get('conflicts').removeObjects(this.get('conflicts').filter(conflict => conflict.path === path));
  },

  async useMyVersion({ path, theirs, mine }) {
    await this.saveFile(path, mine.type, mine.content, theirs);
    await this.checkForChanges();
  },

  async resolveDocumentType(metadata) {
    // Dropbox folder listings omit Content-Type. Its download response can
    // identify JSON (including extensionless records) even when listing cannot.
    const file = await this.get('client').getFile(metadata.path);
    if (!file) return;
    const type = simpleContentType(file.contentType);
    metadata.setProperties({ type, isBinary: this.isBinary(file.contentType) });
  },

  isBinary(contentType) {
    const type = simpleContentType(contentType);
    return /charset\s*=\s*binary/i.test(contentType) ||
      /^(image|audio|video)\//i.test(type) || type === 'application/octet-stream';
  },

  /** The items of a folder, or null when these are still the same. */
  async fetchNewerListing(path, items) {
    const listing = await this.get('client').getListing(path);
    // rs.js gives no listing when the request failed
    if (!listing) { return null; }
    const describe = items => JSON.stringify(items.map(({ name, type, size, etag }) => [name, type, size, etag]).sort());
    const newItems = this.listItems(path, listing);
    return describe(newItems) === describe(items) ? null : newItems;
  },

  fetchListing(path) {
    return this.get('client').getListing(path).then(listing => this.listItems(path, listing));
  },

  listItems(path, listing) {
    let items = [];
    if (isEmpty(listing)) { return items; }

    Object.keys(listing).forEach(name => {
      const item = listing[name] || {};
      const isFolder = name.endsWith('/');
      const contentType = item['Content-Type'];
      const type = isFolder ? 'folder' : simpleContentType(contentType);
      const isBinary = !isFolder && this.isBinary(contentType);

      items.push(EmberObject.create({
        name: name,
        type: type,
        isBinary: isBinary,
        isFolder: isFolder,
        size: item['Content-Length'] ?? null,
        path: path + name,
        etag: item['ETag']
      }));
    });

    return items;
  }

});
