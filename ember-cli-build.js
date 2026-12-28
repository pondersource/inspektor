/* eslint-env node */
'use strict';

const EmberApp = require('ember-cli/lib/broccoli/ember-app');
const mergeTrees = require('ember-cli/lib/broccoli/merge-trees');
const { ProvidePlugin } = require('webpack');

module.exports = function(defaults) {
  const atomic = process.env.INSPEKTOR_ATOMIC === 'true';
  const atomicOptions = atomic ? {
    autoRun: false,
    fingerprint: { enabled: false },
    trees: { app: mergeTrees(['app', 'drive/app'], { overwrite: true }) },
  } : {};
  let app = new EmberApp(defaults, {
    ...atomicOptions,
    autoImport: {
      webpack: {
        // The JSON tree editor uses Node's util API via its browser polyfill.
        plugins: [new ProvidePlugin({ process: 'process/browser' })]
      }
    }
  });

  // Use `app.import` to add additional libraries to the generated
  // output files.
  //
  // If you need to use different assets in different
  // environments, specify an object as the first parameter. That
  // object's keys should be the environment name and the values
  // should be the asset to use in that environment.
  //
  // If the library that you are including contains AMD or ES6
  // modules that you would like to import into your application
  // please specify an object with the list of modules as keys
  // along with the exports of each module as its value.

  return app.toTree();
};
