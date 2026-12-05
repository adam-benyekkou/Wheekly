/* Wheekly — a new service worker must never reload the page under an open
   form (C12). The banner only appears once the new worker is installed and
   waiting, never on a first visit with no previous controller, and the
   reload happens on tap only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { shouldAnnounceUpdate, reloadPlan } from '../js/update.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const sw = readFileSync(join(appDir, 'sw.js'), 'utf8');
const main = readFileSync(join(appDir, 'js', 'main.js'), 'utf8');
const css = readFileSync(join(appDir, 'app.css'), 'utf8');

test('a first visit with no previous controller never shows the banner', () => {
  assert.equal(shouldAnnounceUpdate({ hadController: false, waiting: true }), false);
  assert.equal(shouldAnnounceUpdate({ hadController: false, waiting: false }), false);
});

test('the banner waits for a worker in the waiting state', () => {
  assert.equal(shouldAnnounceUpdate({ hadController: true, waiting: false }), false);
  assert.equal(shouldAnnounceUpdate({ hadController: true, waiting: true }), true);
});

test('the install step leaves the new worker waiting, never skipWaiting', () => {
  const start = sw.indexOf("addEventListener('install'");
  const install = sw.slice(start, sw.indexOf("self.addEventListener('message'", start));
  assert.ok(install.length > 0, 'install handler found');
  const code = install.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  assert.doesNotMatch(code, /skipWaiting/);
  /* The only way to activate a waiting worker is the person's tap. */
  assert.match(sw, /addEventListener\('message'/);
  assert.match(sw, /SKIP_WAITING/);
});

test('no automatic reload: reload only follows the tap (sheetDirty aware)', () => {
  /* controllerchange may reload only after the banner tap set the flag. */
  assert.doesNotMatch(main, /controllerchange[^\n]*=>\s*\{?\s*location\.reload/);
  assert.match(main, /reloading/);
  assert.match(main, /leaveSheetForReload/);
});

test('reload plan: dirty sheet asks first, tap only', () => {
  assert.deepEqual(reloadPlan({ hasSheet: false, dirty: false }), 'reload');
  assert.deepEqual(reloadPlan({ hasSheet: true, dirty: false }), 'close-then-reload');
  assert.deepEqual(reloadPlan({ hasSheet: true, dirty: true }), 'ask');
});

test('the banner is a 48 px line, not a boxed panel', () => {
  const rule = css.slice(css.indexOf('.update-banner{'), css.indexOf('.update-banner{') + 400);
  assert.match(rule, /min-height:48px/);
  assert.doesNotMatch(rule, /border-radius/);
  assert.doesNotMatch(rule, /border:1\.5px/);
});
