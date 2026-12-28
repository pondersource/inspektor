import Controller from '@ember/controller';
import EmberObject from '@ember/object';
import { computed, observer } from '@ember/object';
import { inject as service } from '@ember/service';
import { alias } from '@ember/object/computed';
import { isEmpty } from '@ember/utils';

export default Controller.extend({

  storage: service(),

  connecting: alias('storage.connecting'),
  connected: alias('storage.connected'),
  userAddress: alias('storage.userAddress'),
  rootListing: alias('storage.rootListing'),
  atomic: alias('storage.atomic'),
  canPick: alias('storage.client.canPick'),
  canChooseExternal: alias('storage.client.canChooseExternal'),
  sourceUrl: 'https://github.com/pondersource/inspektor',
  error: null,
  currentDirPath: null,

  connectedClass: computed('connected', function() {
    return this.get('connected') ? 'connected' : 'disconnected';
  }),

  categories: function() {
    let categories = [];
    let rootListing = this.get('rootListing');
    if (isEmpty(rootListing)) { return categories; }

    rootListing.forEach(item => {
      if (!item.isFolder) { return; }

      categories.push(EmberObject.create({
        name: this.atomic ? item.name : item.name.replace('/', ''),
        type: item.type,
        path: item.path
      }));
    });

    return categories;
  }.property('rootListing'),

  connectedChange: observer('connected', function() {
    if (this.get('connected')) {
      // console.debug('connectedChange connected');
    } else {
      this.set('currentDirPath', null);
    }
  }),

  actions: {
    async chooseResource() {
      this.set('error', null);
      try {
        const path = await this.storage.client.pickRoot();
        if (path === undefined) return;

        this.storage.set('userAddress', this.storage.client.rootName);
        await this.storage.fetchRootListing();
        if (path) this.transitionToRoute('inspect', { queryParams: { path } });
        else this.transitionToRoute('index', { queryParams: { path: null } });
      } catch (error) {
        this.set('error', error.message);
      }
    },

    async openSource() {
      try {
        await this.storage.client.openExternal(this.sourceUrl);
      } catch (error) {
        this.set('error', error.message);
      }
    }
  }

});
