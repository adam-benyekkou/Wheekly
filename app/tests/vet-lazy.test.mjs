/* Wheekly — the Véto list is lazy by year (C-verif §4: 300 visits = 487 KB of
   HTML before the screen is even read). Recent years render as before; older
   years keep their heading and total but draw their rows only when opened,
   and a huge year stops at 50 rows behind "Voir les autres". */
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.document = {
  addEventListener() {}, removeEventListener() {},
  querySelector() { return null; }, querySelectorAll() { return []; },
  getElementById() { return null; }, documentElement: {}, body: {},
};
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { DICT } = await import('../js/i18n/dict.js');
const { setLocale } = await import('../js/i18n/index.js');
const { vetListHTML, openVetYears, vetYears } = await import('../js/views/vet.js');

const PIGS = [{ id: 'pig-a', name: 'Choupi', photo: null }];
const PIG_BY_ID = new Map(PIGS.map((p) => [p.id, p]));
const TODAY = '2026-12-05';
const visit = (id, date, cost = 40) => ({ id, pigId: 'pig-a', date, reason: `Visite ${id}`, cost });

const VISITS = [
  visit('v-2026a', '2026-11-20'),
  visit('v-2026b', '2026-03-02'),
  visit('v-2025a', '2025-12-24'),
  ...Array.from({ length: 60 }, (_, i) => visit(`v-2024-${String(i).padStart(2, '0')}`, `2024-${String(1 + (i % 12)).padStart(2, '0')}-10`)),
];

test('the two most recent years open, older ones fold (same head, same total)', () => {
  setLocale('fr');
  assert.deepEqual([...openVetYears(['2026', '2025', '2024'], TODAY)], ['2026', '2025']);
  const html = vetListHTML(VISITS, PIG_BY_ID, new Map(), { today: TODAY });
  assert.equal((html.match(/class="vet-year"/g) || []).length, 3, 'every year keeps its heading');
  assert.equal((html.match(/class="vet-item"/g) || []).length, 3, '2026 and 2025 rows are drawn, 2024 is not');
  assert.match(html, /<h2>2024<\/h2>/);
  assert.match(html, /data-action="toggle-vet-year" data-year="2024"/);
  assert.match(html, /60/, 'the folded year still says how many visits it holds');
  /* The year totals are unchanged by folding. */
  const totals = vetYears(VISITS).map((y) => y.total);
  assert.deepEqual(totals, [80, 40, 2400]);
});

test('an open year stops at 50 rows and offers the rest', () => {
  setLocale('fr');
  const many = Array.from({ length: 60 }, (_, i) => visit(`x-${i}`, `2026-${String(1 + (i % 12)).padStart(2, '0')}-05`));
  const html = vetListHTML(many, PIG_BY_ID, new Map(), { today: TODAY });
  assert.equal((html.match(/class="vet-item"/g) || []).length, 50);
  assert.match(html, /data-action="more-vet-year" data-year="2026"/);
});

test('the folded labels exist in both languages', () => {
  for (const lang of ['fr', 'en']) {
    setLocale(lang);
    const html = vetListHTML(VISITS, PIG_BY_ID, new Map(), { today: TODAY });
    assert.ok(html.includes(DICT[lang]['vet.show_year'].replace('{n}', '60')), `vet.show_year in ${lang}`);
    const many = Array.from({ length: 60 }, (_, i) => visit(`x-${i}`, `2026-${String(1 + (i % 12)).padStart(2, '0')}-05`));
    const full = vetListHTML(many, PIG_BY_ID, new Map(), { today: TODAY });
    assert.ok(full.includes(DICT[lang]['vet.show_more'].replace('{n}', '10')), `vet.show_more in ${lang}`);
  }
  setLocale('fr');
});
