'use strict';

// awesome-cityvibe: the CityVibe data-source catalog, adapters and SDK.

const catalog = require('./catalog.json');
const adapters = require('./adapters');
const SDK = require('./sdk');
const { runSource } = require('./sdk/run');
const { validateItem, validateManifest } = require('./sdk/validate');

module.exports = {
  catalog,
  runSource,
  validateItem,
  validateManifest,
  adapters,
  SDK,
};
