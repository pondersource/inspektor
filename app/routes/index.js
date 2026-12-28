import Route from '@ember/routing/route';
import { inject as service } from '@ember/service';
import { isEmpty, isPresent } from '@ember/utils';
import { hash } from 'rsvp';

export default Route.extend({

  storage: service(),

  queryParams: {
    path: {
      refreshModel: true
    }
  },

  activate() {
    this._super(...arguments);
    this.stopFollowing = this.get('storage').follow(() => this.showChanges());
  },

  deactivate() {
    this._super(...arguments);
    this.stopFollowing();
  },

  /** Shows the open folder as it is on the storage now. */
  async showChanges() {
    const { controller, storage } = this;
    const model = controller.get('model');
    const items = model ? model.currentListing : storage.get('rootListing');
    if (!items) { return; }

    const newItems = await storage.fetchNewerListing(model ? model.currentDirPath : '', items);
    if (!newItems || controller.get('model') !== model || !storage.get('connected')) { return; }
    if (!model) {
      storage.set('rootListing', newItems.sortBy('name'));
    } else if (isEmpty(newItems)) {
      this.transitionTo('index', { queryParams: { path: controller.get('parentDir') } });
    } else {
      controller.set('model', { currentListing: newItems, currentDirPath: model.currentDirPath });
    }
  },

  beforeModel() {
    return this.get('storage').waitForConnectionState().then(() => {
      if (this.get('storage.disconnected')) {
        this.transitionTo('connect');
      }
    });
  },

  model(params) {
    // Home links to a single slash
    let path = (params.path || '').replace(/^\/+/, '');

    if (isEmpty(path)) { return null; }

    if (path.substr(-1) !== '/') { path += '/'; }

    return hash({
      currentListing: this.get('storage').fetchListing(path),
      currentDirPath: path
    });
  },

  setupController(controller, model) {
    this._super(controller, model);
    controller.set('currentDirPath', model ? model.currentDirPath : null);

    if (isEmpty(this.get('storage.categories')) && this.get('storage.connected')) {
      this.get('storage').fetchRootListing();
    }

    if (isPresent(model)) {
      if (isEmpty(model.currentListing)) {
        this.transitionTo('index', {
          queryParams: { path: controller.get('parentDir') }
        });
      }
    }
  }

});
