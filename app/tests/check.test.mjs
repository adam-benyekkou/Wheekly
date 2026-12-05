/* Wheekly — the structural guard itself must fail on the cases it claims. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = path.join(APP, 'scripts/check.mjs');
const run = (root) => spawnSync(process.execPath, [CHECK, root], { encoding: 'utf8' });

function fixture({ shell = ['./js/a.js'], files = { 'js/a.js': 'export const a = 1;\n' }, dict = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wheekly-check-'));
  fs.mkdirSync(path.join(dir, 'js'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sw.js'), `const APP_SHELL = [\n${shell.map((s) => `  '${s}',`).join('\n')}\n];\n`);
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  if (dict) {
    fs.mkdirSync(path.join(dir, 'js/i18n'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'js/i18n/dict.js'), "export const DICT = { fr: { 'a.b': 'x' }, en: { 'a.b': 'x' } };\n");
  }
  return dir;
}

test('the real app passes its own guard', () => {
  const res = run(APP);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /ok: \d+ modules/);
});

test('a shipped module missing from APP_SHELL fails', () => {
  const dir = fixture({ files: { 'js/a.js': 'export const a = 1;\n', 'js/b.js': 'export const b = 2;\n' } });
  const res = run(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /not precached: js\/b\.js/);
});

test('a ghost APP_SHELL entry fails', () => {
  const dir = fixture({ shell: ['./js/a.js', './js/ghost.js'] });
  assert.equal(run(dir).status, 1);
  assert.match(run(dir).stderr, /ghost APP_SHELL entry: js\/ghost\.js/);
});

test('a French key without its English twin fails', () => {
  const dir = fixture();
  fs.writeFileSync(path.join(dir, 'js/i18n/dict.js'), "export const DICT = { fr: { 'a.b': 'x', 'only.fr': 'y' }, en: { 'a.b': 'x' } };\n");
  const res = run(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /only\.fr is French-only/);
});

test('a syntax error fails', () => {
  const dir = fixture({ files: { 'js/a.js': 'export const = ;\n' } });
  const res = run(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /syntax: js\/a\.js/);
});

test('a raw hex colour outside :root fails', () => {
  const dir = fixture();
  fs.writeFileSync(path.join(dir, 'app.css'), ':root{--a:#fff}\n.x{color:#ff0000}\n');
  const res = run(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /raw colour: app\.css:2/);
});
