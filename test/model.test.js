import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSetup, defaultSetup, matchPreset, presetSpace, retargetGoal, exampleSetup, EXAMPLES } from '../js/model.js';

const LEGACY_SETUP = {
  version: 1,
  pallet: { l: 120, w: 80, maxH: 160, deck: 15 },
  capacity: { value: 4, unit: 'type:std' },
  boxes: [{ id: 'std', name: 'Standard', l: 60, w: 35, h: 35, color: '#f4a259', on: true, orient: 'upright', min: 1, max: null }],
  objects: [{ id: 'bike', name: 'Bike', l: 120, w: 80, h: 25, color: '#1098ad', on: true, qty: 1, orient: 'any' }],
  objectives: { mode: 'weighted', order: [{ id: 'types', on: true, w: 3 }, { id: 'waste', on: false, w: 8 }] },
  pins: [{ id: 'p1', type: 'place', item: 'o:bike', layer: 'top', x: 5, y: null, rot: true }, { id: 'p2', type: 'stackable' }],
  stable: false,
  overhang: 5,
  searchMs: 6000,
};

test('defaults survive normalisation unchanged', () => {
  assert.deepEqual(normalizeSetup(defaultSetup()), defaultSetup());
});

test('every example is already normalised', () => {
  for (const example of EXAMPLES) assert.deepEqual(normalizeSetup(example.build()), example.build(), example.id);
});

test('a v1 setup migrates field by field', () => {
  const setup = normalizeSetup(LEGACY_SETUP);
  assert.deepEqual(setup.space, { l: 120, w: 80, h: 160, base: 15 });
  assert.deepEqual(setup.goal, { kind: 'box', amount: 4, box: 'std' });
  assert.equal(setup.boxes[0].upright, true);
  assert.equal(setup.boxes[0].min, 1);
  assert.equal(setup.items[0].id, 'bike');
  assert.deepEqual(setup.rules, { stable: false, support: 0.8, flatTop: true, biggerBelow: true });
  assert.deepEqual(setup.pins, [{ id: 'p1', item: 'i:bike', layer: 'top', x: 5, y: null, rotate: true }]);
  assert.equal(setup.priorities.mode, 'weighted');
  assert.deepEqual(setup.priorities.order.map(o => [o.id, o.on, o.weight]).slice(0, 2), [['types', true, 3], ['waste', false, 8]]);
  assert.equal(setup.priorities.order.length, 4);
  assert.equal(setup.effort, 'thorough');
});

test('an untouched v1 priority order takes the new defaults', () => {
  const order = ['waste', 'boxes', 'types', 'padding'].map(id => ({ id, on: true, w: 1 }));
  const setup = normalizeSetup({ ...LEGACY_SETUP, objectives: { mode: 'lex', order } });
  assert.deepEqual(setup.priorities, defaultSetup().priorities);
});

test('bad values fall back and ids stay unique', () => {
  const setup = normalizeSetup({
    ...defaultSetup(),
    space: { l: -5, w: 'abc', h: 0, base: -1 },
    rules: { stable: true, support: 0.1 },
    items: [{ id: 'a', name: 'A', l: 10, w: 10, h: 10 }, { id: 'a', name: 'B', l: 0, w: 10, h: 10, qty: -3 }],
  });
  assert.deepEqual(setup.space, { l: 120, w: 80, h: 180, base: 14.4 });
  assert.equal(setup.rules.support, 0.5);
  assert.notEqual(setup.items[0].id, setup.items[1].id);
  assert.equal(setup.items[1].l, 50);
  assert.equal(setup.items[1].qty, 1);
});

test('a box goal without its box becomes a box count', () => {
  const setup = normalizeSetup({ ...defaultSetup(), goal: { kind: 'box', amount: 3, box: 'gone' } });
  assert.deepEqual(setup.goal, { kind: 'count', amount: 3, box: null });
});

test('presets are recognised from the dimensions', () => {
  assert.equal(matchPreset(presetSpace('eur')).id, 'eur');
  assert.equal(matchPreset({ ...presetSpace('eur'), h: 150 }).id, 'eur');
  assert.equal(matchPreset({ ...presetSpace('eur'), w: 81 }), null);
  assert.equal(matchPreset(presetSpace('c40hc')).id, 'c40hc');
  assert.equal(matchPreset(presetSpace('c40')).id, 'c40');
});

test('a weighted v1 setup keeps its weights even with the default order', () => {
  const order = ['waste', 'boxes', 'types', 'padding'].map((id, i) => ({ id, on: true, w: 4 - i }));
  const setup = normalizeSetup({ ...LEGACY_SETUP, objectives: { mode: 'weighted', order } });
  assert.equal(setup.priorities.mode, 'weighted');
  assert.deepEqual(setup.priorities.order.map(o => o.weight), [4, 3, 2, 1]);
});

test('absurd sizes and quantities fall back to defaults', () => {
  const setup = normalizeSetup({ ...defaultSetup(), items: [{ id: 'a', name: 'A', l: 1e9, w: 10, h: 10, qty: 1e9 }] });
  assert.equal(setup.items[0].l, 50);
  assert.equal(setup.items[0].qty, 1);
});

test('changing the goal unit keeps the same need', () => {
  const setup = defaultSetup();
  assert.deepEqual(retargetGoal(setup, 'volume'), { kind: 'volume', amount: 441, box: null });
  assert.deepEqual(retargetGoal(setup, 'box:obiL'), { kind: 'box', amount: 2, box: 'obiL' });
  const byVolume = { ...setup, goal: { kind: 'volume', amount: 441, box: null } };
  assert.deepEqual(retargetGoal(byVolume, 'box:std'), { kind: 'box', amount: 6, box: 'std' });
  assert.deepEqual(retargetGoal(byVolume, 'count', { boxes: 4, liters: 672 }), { kind: 'count', amount: 4, box: null });
  const byCount = { ...setup, goal: { kind: 'count', amount: 4, box: null } };
  assert.deepEqual(retargetGoal(byCount, 'volume', { boxes: 4, liters: 672 }), { kind: 'volume', amount: 672, box: null });
  assert.deepEqual(retargetGoal(byCount, 'box:std', { boxes: 4, liters: 672 }), { kind: 'box', amount: 4, box: 'std' });
  const filling = { ...setup, goal: { kind: 'fill', amount: 0, box: null } };
  assert.deepEqual(retargetGoal(filling, 'box:std', { boxes: 20, liters: 1620 }), { kind: 'box', amount: 23, box: 'std' });
  assert.deepEqual(retargetGoal(setup, 'fill'), { kind: 'fill', amount: 0, box: null });
});

test('bigger items below is on unless switched off', () => {
  assert.equal(defaultSetup().rules.biggerBelow, true);
  assert.equal(normalizeSetup({ ...defaultSetup(), rules: { stable: true, support: 0.8 } }).rules.biggerBelow, true);
  assert.equal(normalizeSetup({ ...defaultSetup(), rules: { ...defaultSetup().rules, biggerBelow: false } }).rules.biggerBelow, false);
});

test('the moving example fixes the bike at the bottom', () => {
  assert.deepEqual(exampleSetup('moving').pins.map(p => [p.item, p.layer]), [['i:bike', 'bottom']]);
});

test('the L side direction survives normalising and bad values become any', () => {
  const base = defaultSetup();
  const setup = normalizeSetup({ ...base, items: [{ ...base.items[0], align: 'across' }], boxes: [{ ...base.boxes[0], align: 'sideways' }] });
  assert.equal(setup.items[0].align, 'across');
  assert.equal(setup.boxes[0].align, 'any');
});
