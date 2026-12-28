import Component from '@ember/component';
import { inject as service } from '@ember/service';
import { computed, observer } from '@ember/object';
import { alias, not, or } from '@ember/object/computed';
import { scheduleOnce } from '@ember/runloop';
import JSONTreeView from 'json-tree-view';
import simpleContentType from 'inspektor/utils/simple-content-type';

export default Component.extend({

  storage: service(),

  classNames: ['file-preview'],

  fileLoaded: false,
  uploadingChanges: false,

  showEditor: null,
  hideEditor: not('showEditor'),

  fileContent: null,
  objectURL: null,
  metaData: null,
  isJSON: null,
  type: alias('metaData.type'),
  isBinary: alias('metaData.isBinary'),

  isMedia: or('isImage', 'isAudio', 'isVideo'),
  isUnknownBinary: computed('isBinary', 'isMedia', function() {
    return this.get('isBinary') && !this.get('isMedia');
  }),

  isImage: function() {
    return this.get('type').match(/^image\/.+$/);
  }.property('type'),

  isAudio: function() {
    return this.get('type').match(/^audio\/.+$/);
  }.property('type'),

  isVideo: function() {
    return this.get('type').match(/^video\/.+$/);
  }.property('type'),

  isText: function() {
    return !this.get('isBinary');
  }.property('isBinary'),

  async didReceiveAttrs() {
    this._super(...arguments);
    const path = this.get('metaData.path');
    if (!path || this.previewPath === path) { return; }

    this.previewPath = path;
    this.revokeObjectURL();
    this.setProperties({ fileLoaded: false, fileContent: null, loadFailed: false });
    if (this.get('isUnknownBinary')) {
      this.set('fileLoaded', true);
      return;
    }

    try {
      const storage = this.get('storage');
      const isMedia = this.get('isMedia');
      const file = isMedia
        ? { data: await storage.fetchMedia(path, this.get('type')) }
        : await storage.get('client').getFile(path);
      if (this.isDestroying || this.previewPath !== path) { return; }
      this.showFile(file);
      this.set('fileLoaded', true);
    } catch (error) {
      if (this.isDestroying || this.previewPath !== path) { return; }
      this.set('loadFailed', true);
      console.error(error);
    }
  },

  showFile({ data, revision }) {
    this.set('metaData.revision', revision);
    this.revokeObjectURL();
    if (this.get('isMedia')) {
      this.set('objectURL', window.URL.createObjectURL(data));
    } else {
      // Dropbox's rs.js adapter already parses JSON download responses.
      // Keep the preview's source text consistent with other backends.
      this.set('fileContent', this.get('isJSON') && typeof data !== 'string'
        ? JSON.stringify(data, null, 2)
        : data);
    }
  },

  didInsertElement() {
    this._super(...arguments);
    this.stopFollowing = this.get('storage').follow(() => this.showChanges());
  },

  /** Whether the tree has changes that are not saved yet. */
  hasEdits() {
    const view = this.get('showEditor') && this.get('jsonTreeView');
    return !!view && (JSON.stringify(view.value) !== this.renderedValue ||
      !!this.element.querySelector('[contenteditable]'));
  },

  /** Shows the open file as it is on the storage now. An edit stays, and is compared when it is saved. */
  async showChanges() {
    const path = this.previewPath;
    // Files without a preview are not read, and only have the revision of the listing
    const shownRevision = () => this.get('metaData.revision') || this.get('metaData.etag');
    const revision = shownRevision();
    const isIdle = () => !this.isDestroying && this.previewPath === path && shownRevision() === revision &&
      this.get('fileLoaded') && !this.get('uploadingChanges') && !this.hasEdits();
    if (!isIdle()) { return; }

    const file = await this.get('storage').getNewerFile(path, revision);
    if (file && isIdle()) { this.showVersion(file); }
  },

  showVersion(file) {
    if (file.deleted) {
      this.get('onDeleted')();
      return;
    }

    const { contentType, revision } = file;
    if (contentType) {
      this.set('metaData.type', simpleContentType(contentType));
      this.set('metaData.isBinary', this.get('storage').isBinary(contentType));
    }
    this.set('metaData.hasInvalidJSON', false);
    this.showFile(this.get('isMedia') ? { data: new Blob([file.data], { type: this.get('type') }), revision } : file);
    this.set('metaData.etag', revision);
    this.set('metaData.size', new Blob([this.get('isBinary') ? file.data : this.get('fileContent')]).size);
    scheduleOnce('afterRender', this, 'renderJsonTree');
  },

  revokeObjectURL() {
    const url = this.get('objectURL');
    if (url) {
      window.URL.revokeObjectURL(url);
      this.set('objectURL', null);
    }
  },

  willDestroyElement() {
    this.stopFollowing?.();
    this.revokeObjectURL();
    this._super(...arguments);
  },

  onFileLoaded: observer('fileLoaded', function(){
    if (this.get('fileLoaded') && this.get('isJSON') && this.get('jsonShowTree')) {
      scheduleOnce('afterRender', this, 'renderJsonTree');
    }
  }),

  onJsonViewChanged: observer('jsonShowTree', function(){
    if (this.get('fileLoaded') && this.get('isJSON') && this.get('jsonShowTree')) {
      scheduleOnce('afterRender', this, 'renderJsonTree');
    }
  }),

  didRender() {
    this._super(...arguments);
    const container = this.element.querySelector('#json-tree-view');
    if (this.get('fileLoaded') && this.get('isJSON') && container && !container.firstChild) {
      scheduleOnce('afterRender', this, 'renderJsonTree');
    }
  },

  renderJsonTree () {
    if (this.isDestroying || this.isDestroyed) return;
    const containerElement = this.element && this.element.querySelector('#json-tree-view');
    if (!containerElement) return;
    let value;
    try {
      value = JSON.parse(this.get('fileContent'));
    } catch (error) {
      // Show it as text
      this.setProperties({ showEditor: false, 'metaData.hasInvalidJSON': true });
      return;
    }

    let view = new JSONTreeView('content', value);
    // this.attachJsonTreeEventHandlers(view);

    containerElement.innerHTML = ''; // Throw away any existing treeviews
    containerElement.appendChild(view.dom);

    window.jsonview = view;

    view.expand(true);

    view.withRootName = false;
    view.readonly = this.get('hideEditor');

    this.set('jsonTreeView', view);
    this.renderedValue = JSON.stringify(view.value);
  },

  attachJsonTreeEventHandlers (view) {
    view.on('change', function(self, key, oldValue, newValue){
      console.log('change', key, oldValue, '=>', newValue);
    });
    view.on('rename', function(self, key, oldName, newName) {
      console.log('rename', key, oldName, '=>', newName);
    });
    view.on('delete', function(self, key) {
      console.log('delete', key);
    });
    view.on('append', function(self, key, nameOrValue, newValue) {
      console.log('append', key, nameOrValue, '=>', newValue);
    });
    view.on('click', function(self, key, value) {
      console.log('click', key, '=', value);
    });
    view.on('expand', function(self, key, value) {
      console.log('expand', key, '=', value);
    });
    view.on('collapse', function(self, key, value) {
      console.log('collapse', key, '=', value);
    });
    view.on('refresh', function(self, key, value) {
      console.log('refresh', key, '=', value);
    });
  },

  onShowEditor: observer('showEditor', function(){
    if (this.get('fileLoaded') && this.get('isJSON') && this.get('jsonShowTree')) {
      const showEditor = this.get('showEditor');

      if (showEditor) {
        this.set('jsonTreeView.readonly', false);
      } else {
        this.set('jsonTreeView.readonly', true);
        this.renderJsonTree();
      }
    }
  }),

  actions: {

    async saveChanges () {
      const path = this.get('metaData.path');

      if (this.get('isJSON') && this.get('jsonShowTree')) {
        const content = JSON.stringify(this.get('jsonTreeView.value'));
        this.set('uploadingChanges', true);

        const isOpen = () => !this.isDestroying && this.previewPath === path;
        const storage = this.get('storage');
        try {
          const { revision, theirs } = await storage.saveFile(path, 'application/json', content, {
            revision: this.get('metaData.revision')
          });
          // Without a revision, the storage has to be asked which version it has now
          const newer = theirs || (revision ? null : await storage.getNewerFile(path).catch(() => null));
          if (!isOpen()) { return; }
          if (newer) {
            this.showVersion(newer);
          } else {
            this.setProperties({
              'metaData.etag': revision,
              'metaData.revision': revision,
              'metaData.size': new Blob([content]).size,
              fileContent: content
            });
          }
          if (!this.isDestroying) { this.set('showEditor', false); }
        } catch (err) {
          alert('Failed to update the file. Check the console for more info.');
          console.error(err);
        } finally {
          if (!this.isDestroying) { this.set('uploadingChanges', false); }
        }
      } else {
        console.warn('not implemented');
      }
    },

    cancelEditor () {
      this.set('showEditor', false);
    }

  }

});
