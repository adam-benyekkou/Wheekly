/* Wheekly — structural guard, no dependency.
   Fails (exit 1) on:
     - a syntax error in any app module (`node --check`),
     - a file that ships but is missing from APP_SHELL (404 offline),
     - an APP_SHELL entry with no file on disk,
     - a French key without its English twin (or the reverse),
     - a raw hex colour outside the `:root` fallback block.

   Usage: node scripts/check.mjs [app-root]   (default: this script's parent) */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || path.join(HERE, '..'));
const problems = [];

const rel = (p) => path.relative(root, p).split(path.sep).join('/');
const walk = (dir, out = []) => {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
};

/* ---- 1. syntax ---------------------------------------------------- */
const modules = walk(path.join(root, 'js')).filter((f) => f.endsWith('.js'));
for (const file of modules) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    problems.push(`syntax: ${rel(file)}\n${String(err.stderr || err).trim().slice(0, 400)}`);
  }
}

/* ---- 2. every shipped file is precached --------------------------- */
const swPath = path.join(root, 'sw.js');
const sw = fs.existsSync(swPath) ? fs.readFileSync(swPath, 'utf8') : '';
const shellBlock = (sw.match(/const APP_SHELL\s*=\s*\[([\s\S]*?)\];/) || [])[1] || '';
const shell = [...shellBlock.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]);
const shellSet = new Set(shell);

const shipped = [
  ...modules.map(rel),
  ...walk(path.join(root, 'vendor')).filter((f) => f.endsWith('.js')).map(rel),
  ...walk(path.join(root, 'fonts')).filter((f) => f.endsWith('.woff2')).map(rel),
  ...['app.css', 'index.html', 'offline.html', 'manifest.webmanifest'].filter((f) => fs.existsSync(path.join(root, f))),
];
for (const file of shipped) {
  if (!shellSet.has(file)) problems.push(`not precached: ${file} (add it to APP_SHELL in sw.js)`);
}
for (const entry of shell) {
  if (entry === './' || entry === '.') continue;
  if (!fs.existsSync(path.join(root, entry))) problems.push(`ghost APP_SHELL entry: ${entry}`);
}

/* ---- 3. i18n parity ----------------------------------------------- */
let keys = { fr: [], en: [] };
try {
  const dict = await import(path.join(root, 'js/i18n/dict.js').replace(/\\/g, '/'));
  keys = { fr: Object.keys(dict.DICT.fr || {}), en: Object.keys(dict.DICT.en || {}) };
} catch (err) {
  problems.push(`dict.js cannot be imported: ${err.message}`);
}
const fr = new Set(keys.fr);
const en = new Set(keys.en);
for (const k of fr) if (!en.has(k)) problems.push(`i18n: ${k} is French-only`);
for (const k of en) if (!fr.has(k)) problems.push(`i18n: ${k} is English-only`);

/* ---- 4. no raw hex colour outside the :root fallback -------------- */
const cssPath = path.join(root, 'app.css');
if (fs.existsSync(cssPath)) {
  let css = fs.readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /* Keep the fallback token block, which is where hex belongs. */
  css = css.replace(/:root\s*\{[\s\S]*?\}/g, '');
  css.split('\n').forEach((line, i) => {
    if (/#[0-9a-fA-F]{3,8}\b/.test(line)) problems.push(`raw colour: app.css:${i + 1} ${line.trim().slice(0, 80)}`);
  });
}

if (problems.length) {
  console.error(`check failed (${problems.length}):`);
  for (const p of problems.slice(0, 30)) console.error(' - ' + p);
  process.exit(1);
}
console.log(`ok: ${modules.length} modules, ${shell.length} precached, ${fr.size} keys ×2, no raw colour`);
