'use strict';

// Built-in adapters by name (manifest `adapter:`). Add a new one here and in STANDARD.md.

const datex2 = require('./datex2');

module.exports = Object.freeze({
  [datex2.name]: datex2,
});
