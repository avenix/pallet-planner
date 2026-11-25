import test from 'node:test';
import assert from 'node:assert/strict';
import { INVALID, readField, showField, stepValue } from '../js/fields.js';
import { defaultSetup } from '../js/model.js';

const read = (kind, value, setup = defaultSetup()) => readField({ value, dataset: { kind } }, setup);
const inches = { ...defaultSetup(), units: 'in' };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('lengths accept a dot or a comma and reject junk', () => {
  assert.equal(read('length', '14.4'), 14.4);
  assert.equal(read('length', ' 14,4 '), 14.4);
  assert.equal(read('length', '1,500'), 1500);
  for (const bad of ['', 'abc', '0', '-3', '1.2.3', '1e5']) assert.equal(read('length', bad), INVALID, bad);
  assert.equal(read('length', '200000'), INVALID);
  assert.equal(read('length0', '0'), 0);
});

test('inch input is stored in centimetres and shown with two decimals', () => {
  close(read('length', '48', inches), 121.92);
  assert.equal(showField('length', 120, inches), '47.24');
  assert.equal(showField('length', 13.97, inches), '5.5');
});

test('optional fields treat blank as no value', () => {
  assert.equal(read('optLength', ''), null);
  assert.equal(read('optLength', '10'), 10);
  assert.equal(read('optCount', ' '), null);
  assert.equal(read('optCount', '3'), 3);
  assert.equal(read('optCount', '2.5'), INVALID);
  assert.equal(showField('optCount', null, defaultSetup()), '');
});

test('counts must be whole and within the limit', () => {
  assert.equal(read('count', '4'), 4);
  assert.equal(read('count', '4.5'), INVALID);
  assert.equal(read('count', '999999'), INVALID);
});

test('min support is a percentage from 50 to 100', () => {
  assert.equal(read('percent', '80'), 0.8);
  assert.equal(read('percent', '49'), INVALID);
  assert.equal(read('percent', '101'), INVALID);
  assert.equal(showField('percent', 0.8, defaultSetup()), '80');
});

test('a volume goal amount follows the unit system', () => {
  const setup = { ...inches, goal: { kind: 'volume', amount: 0, box: null } };
  close(read('amount', '1', setup), 28.316846592);
  assert.equal(showField('amount', 28.316846592, setup), '1');
  assert.equal(read('amount', '6', defaultSetup()), 6);
});

test('arrow-key steps in inches return to the exact stored value', () => {
  const up = stepValue('length', 120, inches, 1, false);
  close(up, 120 + 2.54);
  close(stepValue('length', up, inches, -1, false), 120);
  assert.equal(stepValue('percent', 0.8, defaultSetup(), 1, false), 0.85);
  assert.equal(stepValue('percent', 1, defaultSetup(), 1, false), 1);
  assert.equal(stepValue('count', 0, defaultSetup(), -1, false), 0);
  assert.equal(stepValue('optCount', null, defaultSetup(), 1, true), 10);
});

test('inch fields keep quarter inches', () => {
  assert.equal(showField('length', 12.25 * 2.54, inches), '12.25');
});
