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

  beforeModel() {
    return this.get('storage').waitForConnectionState().then(() => {
      if (this.get('storage.disconnected')) {
        this.transitionTo('connect');
      }
    });
  },

  model(params) {
    let path = params.path;

    if (isEmpty(params.path) || (this.storage.atomic && path === '/')) { return null; }

    if (path.substr(-1) !== '/') { path += '/'; }

    return hash({
      currentListing: this.get('storage').fetchListing(path),
      currentDirPath: path
    });
  },

  setupController(controller, model) {
    this._super(controller, model);
    controller.set('currentDirPath', model ? model.currentDirPath : null);

    if (!this.storage.atomic && isEmpty(this.get('storage.categories')) && this.get('storage.connected')) {
      this.get('storage').fetchRootListing();
    }

    if (!this.storage.atomic && isPresent(model)) {
      if (isEmpty(model.currentListing)) {
        this.transitionTo('index', {
          queryParams: { path: controller.get('parentDir') }
        });
      }
    }
  }

});
