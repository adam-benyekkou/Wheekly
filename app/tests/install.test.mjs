/* Wheekly — install.js: the browser's own prompt, kept for the one Settings
   row, never replayed twice, never invented. The module reads `window` at load,
   so this file builds the listener table first and imports it fresh. */
import test from 'node:test';
import assert from 'node:assert/strict';

const handlers = new Map();
const events = [];
globalThis.document = {
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent(event) { events.push(event.type); return true; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  getElementById() { return null; },
  documentElement: {},
  body: {},
};
let standaloneMatch = false;
globalThis.window = {
  addEventListener(name, fn) { handlers.set(name, fn); },
  removeEventListener(name) { handlers.delete(name); },
  matchMedia: () => ({ matches: standaloneMatch, addEventListener() {}, removeEventListener() {} }),
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };

const { canInstall, isStandalone, promptInstall } = await import('../js/install.js?install-test');

/** What the browser dispatches: one event, with its own prompt() and choice. */
function offerInstall(outcome = 'accepted') {
  const event = {
    type: 'beforeinstallprompt',
    prevented: false,
    prompted: 0,
    preventDefault() { this.prevented = true; },
    prompt() { this.prompted += 1; },
    userChoice: Promise.resolve({ outcome }),
  };
  handlers.get('beforeinstallprompt')(event);
  return event;
}

test('nothing is offered before the browser says so', async () => {
  assert.equal(canInstall(), false, 'no prompt, no button');
  assert.equal(isStandalone(), false, 'a browser tab is not a home-screen app');
  assert.equal(await promptInstall(), null, 'and asking for one is a no-op, not an error');
});

test('the browser prompt is kept, then replayed exactly once', async () => {
  const event = offerInstall('accepted');
  assert.equal(event.prevented, true, 'the automatic banner is suppressed, the row is ours');
  assert.equal(canInstall(), true, 'the discreet Settings row can now appear');
  assert.ok(events.includes('wheekly:installable'), 'Settings is told to redraw');

  assert.equal(await promptInstall(), 'accepted', 'the real prompt answers');
  assert.equal(event.prompted, 1, 'the browser was asked once');
  assert.equal(canInstall(), false, 'the kept event is spent, never replayed');
  assert.equal(await promptInstall(), null, 'a dismissed prompt cannot be re-offered');
});

test('a dismissed prompt is still a settled answer', async () => {
  offerInstall('dismissed');
  assert.equal(await promptInstall(), 'dismissed');
  assert.equal(canInstall(), false);
});

test('a prompt that throws does not become a crash', async () => {
  const event = offerInstall('accepted');
  event.prompt = () => { throw new Error('not allowed'); };
  assert.equal(await promptInstall(), null, 'the caller gets null, not an exception');
});

test('once installed from the browser, the row stops offering it', () => {
  offerInstall('accepted');
  handlers.get('appinstalled')();
  assert.equal(canInstall(), false, 'an installed app has nothing left to prompt');
  assert.equal(isStandalone(), true, 'and it now runs standalone');
  assert.ok(events.includes('wheekly:installed'), 'the app is told it was installed');
});

test('a standalone display mode is recognised even before appinstalled', () => {
  standaloneMatch = true;
  assert.equal(isStandalone(), true, 'display-mode: standalone is enough');
  assert.equal(canInstall(), false, 'and it never offers to install itself');
  standaloneMatch = false;
});
