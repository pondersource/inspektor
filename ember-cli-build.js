/* eslint-env node */
'use strict';

const EmberApp = require('ember-cli/lib/broccoli/ember-app');
const { ProvidePlugin } = require('webpack');

// The browser tests replace rs.js, see acceptance/uncached-stub.mjs.
const alias = process.env.RS_STUB ? { remotestoragejs$: require.resolve('./acceptance/uncached-stub.mjs') } : {};

module.exports = function(defaults) {
  let app = new EmberApp(defaults, {
    autoImport: {
      webpack: {
        resolve: { alias },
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
