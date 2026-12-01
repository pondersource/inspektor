import Component from '@ember/component';
import EmberObject from '@ember/object';
import { isEmpty } from '@ember/utils';
import { inject as service } from '@ember/service';

export default Component.extend({

  tagName: 'nav',
  classNames: ['breadcrumb-nav'],

  currentDirPath: null,
  storage: service(),

  linkItems: function() {
    let currentDirPath = this.get('currentDirPath');
    if (isEmpty(currentDirPath)) { return []; }
    if (this.storage.atomic) return this.storage.client.getBreadcrumbs(currentDirPath);
    let linkItems = [];

    let dirs = currentDirPath.split('/')
                             .reject(i => isEmpty(i));

    dirs.forEach(dirname => {
      let path = currentDirPath.match(`(.*${dirname})/`)[0];

      linkItems.pushObject(EmberObject.create({
        name: dirname,
        path: path
      }));
    });

    return linkItems;
  }.property('currentDirPath')

});
