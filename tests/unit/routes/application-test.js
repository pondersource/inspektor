import Service from '@ember/service';
import { run } from '@ember/runloop';
import { moduleFor, test } from 'ember-qunit';

moduleFor('route:application', 'Unit | Route | application', {
  needs: ['service:storage'],

  async beforeEach() {
    this.register('service:router', Service.extend({ currentRouteName: 'connect' }));
    this.transitions = [];
    this.route = this.subject({
      transitionTo: name => this.transitions.push(name)
    });
    this.route.beforeModel();

    this.storage = this.route.get('storage');
    this.storage.set('client', { getListing: async () => ({}) });
    await this.storage.waitForConnectionState();
    this.connect = () => run(() => this.storage.get('rs')._emit('connected'));
  }
});

test('shows the files when a storage connects without a page redirect', function(assert) {
  this.connect();
  assert.true(this.storage.get('connected'));
  assert.deepEqual(this.transitions, ['index']);
});

test('stays on any other page when the storage connects', function(assert) {
  this.route.set('router.currentRouteName', 'inspect');
  this.connect();
  assert.deepEqual(this.transitions, []);
});
