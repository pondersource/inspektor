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
  documentIsEditable: alias('documentIsJSON'),

  documentShowEditor: false,
  documentHideEditor: computed.not('documentShowEditor'),

  documentIsJSON: computed('model.documentMetaData.{type,hasInvalidJSON}', function(){
    if (isEmpty(this.get('model.documentMetaData'))) { return false; }
    if (this.get('model.documentMetaData.hasInvalidJSON')) { return false; }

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

    showFolder () {
      this.transitionToRoute('index', {
        queryParams: {
          path: this.get('currentDirPath') || null
        }
      });
    },

    async deleteItem () {
      if (!window.confirm('Delete?')) { return; }

      const storage = this.get('storage');
      const metaData = this.get('model.documentMetaData');
      try {
        const { theirs } = await storage.removeFile(metaData.path, { revision: metaData.revision });
        if (theirs) {
          await storage.checkForChanges();
        } else if (this.get('model.documentMetaData') === metaData) {
          this.send('showFolder');
        }
      } catch (error) {
        alert('Failed to delete the file. Check the console for more info.');
        console.error(error);
      }
    }

  }

});
