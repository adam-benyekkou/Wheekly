/* Wheekly — the photo timeline ends on its last photo.
   Adam removed the closing box: a follow-up screen is a timeline, not a
   preface. The three boxes that stay are guarded here too, so a later cleanup
   cannot take them along by accident. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { DICT } from '../js/i18n/dict.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

test('the photo timeline carries no notice box and no dead key', () => {
  const photos = read('js', 'views', 'photos.js');
  assert.doesNotMatch(photos, /class="notice"/, 'no box under the last photo');
  assert.doesNotMatch(photos, /symptom\.notice/, 'nothing points at the key');
  assert.equal(DICT.fr['symptom.notice'], undefined);
  assert.equal(DICT.en['symptom.notice'], undefined);
  assert.match(read('app.css'), /\.notice\{/, 'the shared style is still used elsewhere');
});

test('the three kept notice lines are untouched', () => {
  for (const key of ['care.add_pig_notice', 'settings.backup_nudge', 'settings.install_hint']) {
    assert.ok(DICT.fr[key], `fr:${key}`);
    assert.ok(DICT.en[key], `en:${key}`);
  }
  assert.match(read('js', 'views', 'care.js'), /care\.add_pig_notice/);
  assert.match(read('js', 'views', 'settings.js'), /settings\.backup_nudge/);
});
