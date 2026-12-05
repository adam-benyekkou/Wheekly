/* Wheekly — currency defaults (pure) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CURRENCIES, defaultCurrency, fmtMoney } from '../js/model.js';

test('the default currency follows the device locale, not the UI language', () => {
  assert.equal(defaultCurrency('fr-FR'), 'EUR');
  assert.equal(defaultCurrency('fr'), 'EUR');
  assert.equal(defaultCurrency('en-GB'), 'GBP');
  assert.equal(defaultCurrency('en-US'), 'USD');
  assert.equal(defaultCurrency('de-DE'), 'USD');
  /* No tag: Node reports en-US, so USD, even though the UI now defaults to
     English for everybody. A French phone keeps the euro in English. */
  assert.equal(defaultCurrency(''), 'USD');
  assert.equal(defaultCurrency(undefined), 'USD');
});

test('fmtMoney uses the chosen currency and refuses unknown codes', () => {
  assert.ok(fmtMoney(62.5, 'EUR').includes('€'));
  assert.ok(fmtMoney(62.5, 'GBP').includes('£'));
  assert.ok(fmtMoney(62.5, 'CHF').includes('CHF'));
  assert.ok(fmtMoney(62.5, 'XXX').includes('$'), 'unknown code falls back to USD');
  assert.equal(CURRENCIES.length, 5);
});
