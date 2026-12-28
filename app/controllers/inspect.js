import Controller from '@ember/controller';
import { inject as controller } from '@ember/controller';
import { inject as service } from '@ember/service';
import { computed } from '@ember/object';
import { alias } from '@ember/object/computed';
import { isEmpty } from '@ember/utils';

export default Controller.extend({

  application: controller(),
  storage: service(),

  currentDirPath: alias('application.currentDirPath'),

  queryParams: ['path'],

  // documentIsEditable: computed.not('model.documentMetaData.isBinary'),
  documentIsEditable: computed('documentIsJSON', 'model.documentMetaData.canEdit', function() {
    return this.documentIsJSON && this.get('model.documentMetaData.canEdit');
  }),

  canOpenInAtomic: alias('storage.client.canOpen'),
  canDelete: alias('model.documentMetaData.canDelete'),
  childrenPath: alias('model.documentMetaData.childrenPath'),

  documentShowEditor: false,
  documentHideEditor: computed.not('documentShowEditor'),

  documentIsJSON: computed('model.documentMetaData.type', function(){
    if (isEmpty(this.get('model.documentMetaData'))) { return false; }

    return !!this.get('model.documentMetaData.type').match(/application\/json/i);
  }),

  jsonView: 'tree',
  jsonShowTree: computed.equal('jsonView', 'tree'),
  jsonShowSource: computed.equal('jsonView', 'source'),

  publicItemURL: alias('model.publicItemURL'),

  metadataHidden: false,

  actions: {

    showJsonTree () {
      this.set('jsonView', 'tree');
    },

    showJsonSource () {
      this.set('documentShowEditor', false);
      this.set('jsonView', 'source');
    },

    showEditor () {
      this.set('documentShowEditor', true);
    },

    cancelEditor () {
      this.set('documentShowEditor', false);
      // TODO remove changes from tree/source
    },

    toggleMetadata () {
      this.toggleProperty('metadataHidden');
    },

    async openInAtomic() {
      try {
        await this.storage.client.openResource(this.path);
      } catch (error) {
        this.application.set('error', error.message);
      }
    },

    async deleteItem() {
      const client = this.get('storage.client');
      try {
        const confirmed = this.storage.atomic ? await client.confirm('Delete?') : window.confirm('Delete?');
        if (!confirmed) return;
        await client.remove(this.path);
        await this.storage.fetchRootListing();
        this.transitionToRoute('index', {
          queryParams: { path: this.get('currentDirPath') || null }
        });
      } catch (error) {
        this.application.set('error', error.message);
      }
    }

  }

});
