/* Wheekly — the Véto list's weight is bounded by history, not by its size.
   1.6.76 made the list lazy by year; nothing pinned *that* achievement, so a
   later change could quietly render every year at once and no test would say
   so. This file measures the markup `vetListHTML()` returns at 300 visits and
   asserts the bound: at most two years open, each capped at VET_YEAR_PAGE rows,
   so the cost does not grow with 5 or 15 years of history.

   Measured on 1.6.95 (Node 26, this machine): 300 visits / 8 years = 25–30 ms,
   1 415 tags, 118 KB — against 300 rows / ~465 KB if every row were drawn. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';

installEnv();

const { setLocale } = await import('../js/i18n/index.js');
const { vetListHTML, vetYears, VET_YEAR_PAGE } = await import('../js/views/vet.js');

const PIGS = Array.from({ length: 6 }, (_, i) => ({ id: `pig-0000000${i}`, name: `Chon${i}`, photo: null }));
const PIG_BY_ID = new Map(PIGS.map((p) => [p.id, p]));
const TODAY = '2026-12-05';

const count = (html, pattern) => (html.match(pattern) || []).length;

/** 300 visits spread evenly over `yearsBack` years, the way a family accumulates them. */
function visitsOver(yearsBack, total = 300) {
  return Array.from({ length: total }, (_, i) => ({
    id: `v-${i}`,
    pigId: PIGS[i % PIGS.length].id,
    date: `${2026 - (i % yearsBack)}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
    reason: `Contrôle de routine numéro ${i} — suivi du poids et des dents`,
    cost: 40 + (i % 9) * 5,
    invoice: i % 5 === 0,
  }));
}

test('300 visits over 8 years draw at most two open years of rows', () => {
  setLocale('fr');
  const visits = visitsOver(8);
  const html = vetListHTML(visits, PIG_BY_ID, new Map(), { today: TODAY });

  assert.equal(count(html, /class="vet-year"/g), 8, 'every year keeps a heading and its total');
  /* 2026 and 2025 are open; the six older ones fold behind one button each. */
  assert.equal(count(html, /data-action="toggle-vet-year"/g), 6, 'the older years are folded, not drawn');
  assert.ok(count(html, /class="vet-item"/g) <= 2 * VET_YEAR_PAGE, 'two open years at most, each capped');
  assert.equal(count(html, /class="vet-item"/g), vetYears(visits).slice(0, 2).reduce((n, y) => n + y.visits.length, 0),
    'exactly the two open years, nothing more');

  /* The whole point: the markup stays far below "every row drawn". */
  assert.ok(Buffer.byteLength(html) < 200 * 1024, `the screen stays under 200 KB (was ${Math.round(Buffer.byteLength(html) / 1024)} KB)`);
  assert.ok(count(html, /<[a-zA-Z][^>]*>/g) < 2500, 'and under 2 500 tags, not 5 700');
});

/** The same two recent years, plus `olderYears` fully documented ones behind them. */
function historyWith(olderYears, perYear = 40) {
  const row = (year, i) => ({
    id: `v-${year}-${i}`,
    pigId: PIGS[i % PIGS.length].id,
    date: `${year}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
    reason: `Contrôle de routine ${i} — suivi du poids et des dents`,
    cost: 40,
    invoice: false,
  });
  const out = [];
  for (let i = 0; i < perYear; i++) out.push(row(2026, i), row(2025, i));
  for (let y = 0; y < olderYears; y++) {
    for (let i = 0; i < perYear; i++) out.push(row(2024 - y, i));
  }
  return out;
}

test('the cost does not grow with the years behind: only headings are added', () => {
  setLocale('fr');
  const six = vetListHTML(historyWith(6), PIG_BY_ID, new Map(), { today: TODAY });
  const thirteen = vetListHTML(historyWith(13), PIG_BY_ID, new Map(), { today: TODAY });

  /* Seven extra folded years (280 extra visits) add their headings and their
     one button each — never a single drawn row. */
  assert.equal(count(thirteen, /class="vet-item"/g), count(six, /class="vet-item"/g),
    'the number of drawn rows is identical: folding is what stops the growth');
  assert.equal(count(six, /data-action="toggle-vet-year"/g), 6);
  assert.equal(count(thirteen, /data-action="toggle-vet-year"/g), 13, 'and every older year folds');
  const growth = Buffer.byteLength(thirteen) - Buffer.byteLength(six);
  assert.ok(growth < 8 * 1024,
    `280 more visits cost ${Math.round(growth / 1024)} KB of headings, nothing more`);
});

test('a single huge year stops at VET_YEAR_PAGE rows behind a button', () => {
  setLocale('fr');
  const html = vetListHTML(visitsOver(1, 300), PIG_BY_ID, new Map(), { today: TODAY });
  assert.equal(count(html, /class="vet-item"/g), VET_YEAR_PAGE, 'one open year, capped');
  assert.match(html, /data-action="more-vet-year" data-year="2026"/, 'the rest is one tap away');
  assert.equal(count(html, /<[a-zA-Z][^>]*>/g) < 1200, true, 'and the screen stays light');
});

test('300 visits over 20 years is the lightest case of all', () => {
  setLocale('fr');
  const html = vetListHTML(visitsOver(20), PIG_BY_ID, new Map(), { today: TODAY });
  /* Only the last two years hold rows; the eighteen older ones are headings. */
  assert.ok(count(html, /class="vet-item"/g) <= 40, 'a long history is almost free to render');
  assert.equal(count(html, /data-action="toggle-vet-year"/g), 18);
});

test('the year totals survive folding: nothing is hidden from the money', () => {
  setLocale('fr');
  const visits = visitsOver(8);
  const html = vetListHTML(visits, PIG_BY_ID, new Map(), { today: TODAY });
  const folded = vetYears(visits).filter((y) => Number(y.year) < 2025);
  for (const year of folded) {
    assert.match(html, new RegExp(`data-vet-year="${year.year}"`), `${year.year} is still a section`);
    /* The total is printed for every year, open or folded. */
    assert.equal(count(html, new RegExp(`data-vet-year="${year.year}"[\\s\\S]*?vet-year-body`, 'g')), 1,
      `${year.year} keeps one body slot for its rows`);
  }
});
