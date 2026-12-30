import assert from 'node:assert/strict';
import test from 'node:test';
import { fromMinor, parseUsdLimit, toMinor } from '../src/utils/money.js';

test('converts decimal strings to minor units and back', () => {
  assert.equal(toMinor('10.20'), 1020n);
  assert.equal(toMinor('10.2'), 1020n);
  assert.equal(toMinor('0.01'), 1n);
  assert.equal(fromMinor(1020n), '10.20');
  assert.equal(fromMinor(1n), '0.01');
});

test('rejects amounts that are not positive 2-decimal values', () => {
  assert.throws(() => toMinor('0'));
  assert.throws(() => toMinor('1.234'));
  assert.throws(() => toMinor('-5.00'));
  assert.throws(() => parseUsdLimit('ten'));
});

test('parses the default daily limit as USD cents', () => {
  assert.equal(parseUsdLimit('10000'), 1000000n);
});
