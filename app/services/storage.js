import connect from 'inspektor/utils/storage-connection';
import EmberObject from '@ember/object';
import Service from '@ember/service';
import { computed, observer } from '@ember/object';
import { isEmpty } from '@ember/utils';
import { later } from '@ember/runloop';
import { Promise } from 'rsvp';
import simpleContentType from 'inspektor/utils/simple-content-type';

export default Service.extend({

  rs: null,
  atomic: false,
  widget: null,
  connecting: true,
  connected: false,
  unauthorized: false,
  userAddress: null,
  disconnected: computed.not('connected'),
  client: null,
  rootListing: null,

  setup: function() {
    connect(this);
  }.on('init'),

  connectedChange: observer('connected', function() {
    if (this.get('connected')) {
      if (!this.atomic) this.fetchRootListing();
    } else {
      this.clearLocalData();
    }
  }),

  clearLocalData() {
    this.setProperties({
      userAddress: null,
      rootListing: null
    });
  },

  fetchRootListing() {
    return this.fetchListing('').then(items => {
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

  async resolveDocumentType(metadata) {
    // Dropbox folder listings omit Content-Type. Its download response can
    // identify JSON (including extensionless records) even when listing cannot.
    const file = await this.get('client').getFile(metadata.path);
    if (!file) return;
    const type = simpleContentType(file.contentType);
    metadata.setProperties({
      type,
      isBinary: /charset\s*=\s*binary/i.test(file.contentType) ||
        /^(image|audio|video)\//i.test(type) || type === 'application/octet-stream'
    });
  },

  fetchListing(path) {
    let items = [];

    return this.get('client').getListing(path).then(listing => {
      if (isEmpty(listing)) { return []; }

      Object.keys(listing).forEach(name => {
        const item = listing[name] || {};
        const isFolder = name.endsWith('/');
        const contentType = item['Content-Type'];
        const type = isFolder ? 'folder' : simpleContentType(contentType);
        const isBinary = !isFolder && (
          /charset\s*=\s*binary/i.test(contentType) ||
          /^(image|audio|video)\//i.test(type) ||
          type === 'application/octet-stream'
        );

        items.push(EmberObject.create({
          name: this.atomic ? item.name : name,
          type: type,
          isBinary: isBinary,
          isFolder: isFolder,
          size: item['Content-Length'] ?? null,
          path: path + name,
          etag: item['ETag'],
          canEdit: !this.atomic || item.canEdit,
          canDelete: !this.atomic || item.canDelete,
          childrenPath: item.childrenPath
        }));
      });

      return items;
    });
  }

});
