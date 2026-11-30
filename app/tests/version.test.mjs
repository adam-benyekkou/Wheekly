/* Wheekly — the version shown in Settings must be the version being served.
   sw.js cannot import an ES module, so the suffix is duplicated on purpose;
   this test fails the build if the two ever drift. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { APP_VERSION } from '../js/version.js';

const here = dirname(fileURLToPath(import.meta.url));
const sw = readFileSync(join(here, '..', 'sw.js'), 'utf8');

test('APP_VERSION matches CACHE_VERSION in the service worker', () => {
  const match = sw.match(/const CACHE_VERSION = 'wheekly-v([\d.]+)'/);
  assert.ok(match, 'CACHE_VERSION is declared');
  assert.equal(APP_VERSION, match[1]);
});

test('the app version looks like a real version and is not the old placeholder', () => {
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/);
  assert.notEqual(APP_VERSION, '0.2.0');
});
