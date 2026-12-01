import test from 'node:test';
import assert from 'node:assert/strict';
import { FreeSpace, orientations, supportRatio, coverage, alignedPositions } from '../js/geometry.js';

test('orientations: six for distinct sides, two when upright, one for a cube', () => {
  assert.equal(orientations({ l: 1, w: 2, h: 3 }).length, 6);
  assert.deepEqual(orientations({ l: 1, w: 2, h: 3, upright: true }).map(o => o.h), [3, 3]);
  assert.equal(orientations({ l: 5, w: 5, h: 5 }).length, 1);
});

test('free space keeps both maximal strips after a corner placement', () => {
  const space = new FreeSpace(120, 80);
  space.place({ x: 0, y: 0, l: 60, w: 40 });
  assert.deepEqual(pick(space.find(120, 40)), { x: 0, y: 40 });
  assert.deepEqual(pick(space.find(60, 80)), { x: 60, y: 0 });
  assert.equal(space.find(61, 80), null);
  assert.equal(space.find(120, 41), null);
});

test('find with a rule tries the corners of each free rect', () => {
  const space = new FreeSpace(120, 80);
  assert.deepEqual(pick(space.find(20, 20, r => r.x >= 50)), { x: 100, y: 0 });
});

test('findAnchored reaches positions aligned with the supports', () => {
  const space = new FreeSpace(120, 80);
  const supports = [{ x: 30, y: 20, l: 40, w: 40 }];
  const accept = r => supportRatio(r, supports) >= 0.99;
  assert.equal(space.find(40, 40, accept), null);
  assert.deepEqual(pick(space.findAnchored(40, 40, alignedPositions(supports, 40, 40), accept)), { x: 30, y: 20 });
});

test('findAt with one coordinate takes the lowest free spot', () => {
  const space = new FreeSpace(120, 80);
  space.place({ x: 0, y: 0, l: 60, w: 40 });
  assert.deepEqual(pick(space.findAt(10, null, 20, 20)), { x: 10, y: 40 });
  assert.deepEqual(pick(space.findAt(null, 10, 20, 20)), { x: 60, y: 10 });
  assert.equal(space.findAt(10, 10, 20, 20), null);
});

test('support ratio and coverage', () => {
  assert.equal(supportRatio({ x: 0, y: 0, l: 40, w: 40 }, [{ x: 0, y: 0, l: 20, w: 40 }]), 0.5);
  const bottom = [{ x: 0, y: 0, l: 120, w: 80 }];
  assert.equal(coverage(bottom, [{ x: 0, y: 0, l: 120, w: 80 }]), 1);
  assert.equal(coverage(bottom, [{ x: 0, y: 0, l: 60, w: 80 }]), 0.5);
  assert.ok(Math.abs(coverage(bottom, [{ x: 0, y: 0, l: 108, w: 80 }]) - 0.9) < 1e-9);
});

function pick(rect) {
  return rect && { x: rect.x, y: rect.y };
}

test('orientations: the L side keeps its direction when aligned', () => {
  const box = { l: 1, w: 2, h: 3 };
  assert.deepEqual(orientations({ ...box, align: 'along' }), [{ l: 1, w: 2, h: 3 }, { l: 1, w: 3, h: 2 }]);
  assert.deepEqual(orientations({ ...box, align: 'across' }), [{ l: 2, w: 1, h: 3 }, { l: 3, w: 1, h: 2 }]);
  assert.deepEqual(orientations({ ...box, upright: true, align: 'along' }), [{ l: 1, w: 2, h: 3 }]);
  assert.deepEqual(orientations({ ...box, upright: true, align: 'across' }), [{ l: 2, w: 1, h: 3 }]);
});
