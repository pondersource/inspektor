import Component from '@ember/component';
import { inject as service } from '@ember/service';

export default Component.extend({

  storage: service(),

  classNames: ['conflict-notices'],
  attributeBindings: ['role'],
  role: 'status',

  actions: {

    useMyVersion (conflict) {
      this.get('storage').useMyVersion(conflict).catch(error => {
        alert('Failed to update the file. Check the console for more info.');
        console.error(error);
      });
    },

    close (conflict) {
      this.get('storage').dismissConflict(conflict.path);
    }

  }

});
