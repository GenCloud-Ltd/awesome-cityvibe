'use strict';

// Built-in adapters by name (manifest `adapter:`). Add a new one here and in STANDARD.md.

const datex2 = require('./datex2');
const geojson = require('./geojson');
const json = require('./json');

module.exports = Object.freeze({
  [datex2.name]: datex2,
  [geojson.name]: geojson,
  [json.name]: json,
});
