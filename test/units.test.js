import test from 'node:test';
import assert from 'node:assert/strict';
import { lengthToUnit, lengthFromUnit, volumeToUnit, volumeFromUnit, inputLength, formatDims, formatVolume, formatLength } from '../js/units.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('centimetres pass through unchanged', () => {
  assert.equal(lengthToUnit(120, 'cm'), 120);
  assert.equal(lengthFromUnit(80, 'cm'), 80);
});

test('inches convert both ways', () => {
  close(lengthToUnit(121.92, 'in'), 48);
  close(lengthFromUnit(48, 'in'), 121.92);
  assert.equal(inputLength(13.97, 'in'), 5.5);
});

test('cubic feet convert both ways', () => {
  close(volumeToUnit(28.316846592, 'in'), 1);
  close(volumeFromUnit(2, 'in'), 56.633693184);
});

test('formatting uses the unit system', () => {
  assert.equal(formatDims({ l: 60, w: 35, h: 35 }, 'cm'), '60 × 35 × 35 cm');
  assert.equal(formatVolume(441, 'cm'), '441 L');
  assert.equal(formatLength(121.92, 'in'), '48 in');
  assert.equal(formatVolume(28.316846592, 'in'), '1 ft³');
});
