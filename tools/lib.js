'use strict';

// Shared by the tools: catalog building and the checks of one source.

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const adapters = require('../adapters');
const { validateManifest, validateItem } = require('../sdk/validate');
const { hostOf } = require('../sdk/http');
const testing = require('../sdk/testing');

const ROOT = path.resolve(__dirname, '..');

function packageVersion() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
}

/** catalog.json content (without writing it). */
function buildCatalog({ generatedAt = new Date().toISOString() } = {}) {
  const sources = testing.listSources(ROOT).map((dir) => ({
    ...testing.loadManifest(dir),
    path: testing.relPath(ROOT, dir),
  }));
  return { version: packageVersion(), generatedAt, sources };
}

/** Resolves a CLI argument (sources/bg/x or bg/x) to a source folder. */
function resolveSourceDir(arg) {
  if (!arg) throw new Error('usage: <path to a source folder>, e.g. sources/bg/api-bg-roadworks');
  const candidates = [path.resolve(arg), path.join(ROOT, arg), path.join(ROOT, 'sources', arg)];
  const dir = candidates.find((d) => fs.existsSync(path.join(d, testing.MANIFEST_FILE)));
  if (!dir) throw new Error(`no ${testing.MANIFEST_FILE} in ${arg}`);
  return dir;
}

/** Checks one item against its manifest (schema + produces). Returns error strings. */
function itemErrors(item, manifest) {
  const errors = [];
  const v = validateItem(item);
  if (!v.ok) errors.push(...v.errors);
  if (manifest.produces) {
    if (item.kind !== manifest.produces.kind) errors.push(`kind "${item.kind}" is not produces.kind`);
    if (!manifest.produces.categories.includes(item.category)) {
      errors.push(`category "${item.category}" is not in produces.categories`);
    }
  }
  return errors;
}

/**
 * Every check of one source folder. Returns { id, errors: string[], warnings: string[], items? }.
 */
async function checkSource(dir) {
  const rel = testing.relPath(ROOT, dir);
  const errors = [];
  const warnings = [];
  let manifest;
  try {
    manifest = testing.loadManifest(dir);
  } catch (e) {
    return { id: rel, errors: [`source.yaml: ${e.message}`], warnings };
  }
  const v = validateManifest(manifest);
  if (!v.ok) errors.push(...v.errors.map((e) => `source.yaml ${e}`));
  if (manifest && manifest.path !== undefined) errors.push('source.yaml: `path` is set by the catalog, remove it');

  const [, regionDir, idDir] = rel.split('/');
  if (manifest.id !== idDir) errors.push(`folder name "${idDir}" must equal id "${manifest.id}"`);
  if (typeof manifest.region === 'string' && manifest.region.split('-')[0] !== regionDir) {
    errors.push(`region "${manifest.region}" does not belong in sources/${regionDir}/`);
  }
  if (!fs.existsSync(path.join(dir, 'README.md'))) errors.push('README.md missing');

  if (manifest.plugin !== undefined) {
    if (!fs.existsSync(path.join(dir, manifest.plugin))) errors.push(`plugin file ${manifest.plugin} missing`);
    warnings.push('code plugin: runs only in the sandbox runner (phase 2) and needs a human review');
  }

  if (manifest.adapter !== undefined) {
    const adapter = Object.prototype.hasOwnProperty.call(adapters, manifest.adapter)
      ? adapters[manifest.adapter]
      : null;
    if (!adapter) {
      errors.push(`adapter "${manifest.adapter}" does not exist (have: ${Object.keys(adapters).join(', ')})`);
    } else {
      const config = manifest.config || {};
      errors.push(...adapter.validateConfig(config, manifest));
      for (const url of adapter.urls(config)) {
        const host = hostOf(String(url).replace(/\{[^{}]*\}/g, 'x'));
        if (!host) errors.push(`${url}: not an http(s) URL`);
        else if (!(manifest.hosts || []).includes(host)) errors.push(`${url}: host ${host} is not in hosts`);
        if (String(url).startsWith('http:')) warnings.push(`${url}: plain http, use https when the site has it`);
      }
    }
  }

  let items;
  if (!testing.hasFixtures(dir)) {
    errors.push('fixtures/fixtures.yaml missing (record real responses, see AGENTS.md)');
  } else if (errors.length === 0 && manifest.adapter !== undefined) {
    try {
      ({ items } = await testing.runOnFixtures(dir));
      if (items.length === 0) warnings.push('the fixtures give no items');
      items.forEach((it, i) => {
        for (const e of itemErrors(it, manifest)) errors.push(`item ${i} (${it.id}): ${e}`);
      });
      const expected = testing.readExpected(dir);
      if (expected === undefined) errors.push('expected.json missing (npm run test-source -- <path> --update)');
      else if (!isDeepStrictEqual(JSON.parse(JSON.stringify(items)), expected)) {
        errors.push('fixtures no longer give expected.json (check the change, then --update)');
      }
    } catch (e) {
      errors.push(`run on fixtures failed: ${e.message}`);
    }
  }
  return { id: manifest.id || rel, path: rel, errors, warnings, items };
}

module.exports = { ROOT, packageVersion, buildCatalog, resolveSourceDir, checkSource, itemErrors };
