import Controller from '@ember/controller';
import { inject as controller } from '@ember/controller';
import { inject as service } from '@ember/service';
import { computed, observer } from '@ember/object';
import { alias } from '@ember/object/computed';
import { isPresent, isEmpty } from '@ember/utils';
import { all } from 'rsvp';

export default Controller.extend({

  application: controller(),
  storage: service(),

  connected: alias('storage.connected'),
  rootListing: alias('storage.rootListing'),
  currentDirPath: alias('application.currentDirPath'),

  queryParams: ['path'],

  currentListing: function () {
    if (isPresent(this.get('model.currentListing'))) {
      return this.get('model.currentListing').sortBy('name');
    } else {
      return this.get('rootListing');
    }
  }.property('rootListing.[]', 'model.[]'),

  documents: computed('currentListing.[]', function () {
    if (isEmpty(this.get('currentListing'))) { return []; }

    return this.get('currentListing').filter(item =>
      !item.path.endsWith('/') && (!this.storage.atomic || item.canDelete));
  }),

  currentListingContainsDocuments: computed('documents.[]', function () {
    return isPresent(this.get('documents')) && (!this.storage.atomic || this.storage.client.canRemoveMany);
  }),

  documentCount: computed('documents.[]', function () {
    if (isPresent(this.get('documents'))) {
      return this.get('documents').length;
    } else {
      return 0;
    }
  }),

  parentDir: computed('currentDirPath', function () {
    const path = this.get('currentDirPath') || '';
    return path.slice(0, path.lastIndexOf('/', path.length - 2) + 1) || null;
  }),

  connectedChange: observer('connected', function () {
    if (this.get('connected')) {
      // console.debug('connectedChange connected');
    } else {
      this.set('model', null);
      this.set('path', null);
    }
  }),

  actions: {

    async deleteDocuments() {
      const client = this.get('storage.client');
      const message = this.storage.atomic
        ? `Delete ${this.documentCount} editable documents/files in the current directory?`
        : `Delete all ${this.documentCount} documents/files in the current directory?`;
      try {
        const confirmed = this.storage.atomic ? await client.confirm(message) : window.confirm(message);
        if (!confirmed) return;

        const paths = this.documents.map(item => item.path);
        if (this.storage.atomic) await client.removeMany(paths);
        else await all(paths.map(path => client.remove(path)));
        await this.storage.fetchRootListing();
        this.transitionToRoute('index', { queryParams: { path: this.get('parentDir') } });
      } catch (error) {
        this.application.set('error', error.message);
      }
    }

  }

});
