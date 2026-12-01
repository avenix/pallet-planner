import test from 'node:test';
import assert from 'node:assert/strict';
import { optimize, requirement } from '../js/optimizer.js';
import { defaultSetup, exampleSetup, EXAMPLES, volumeLiters } from '../js/model.js';
import { setupWith, onlyItems, checkGeometry, checkSupport, checkBiggerBelow } from './helpers.js';

const loose = { stable: false, support: 0.8, flatTop: false };
const order = ids => ({ mode: 'strict', order: ids.map(id => ({ id, on: true, weight: 1 })) });

test('the default plan is feasible, stable and small', () => {
  const setup = defaultSetup();
  const { best } = optimize(setup, { budgetMs: 1500 });
  assert.ok(best.metrics.feasible, JSON.stringify(best.metrics));
  assert.ok(best.metrics.liters >= requirement(setup).liters - 1e-6);
  assert.ok(best.metrics.boxes <= 6, `${best.metrics.boxes} boxes`);
  checkGeometry(best.plan);
  checkSupport(best.plan, setup.rules.support);
  checkBiggerBelow(best.plan);
  assert.ok(best.plan.layers[0].items.some(i => i.key === 'i:bike' && i.pinned));
});

test('fewest boxes first reaches the smallest possible count', () => {
  const setup = setupWith({ rules: loose });
  const { best } = optimize(setup, { budgetMs: 1000 });
  const largest = Math.max(...setup.boxes.map(volumeLiters));
  assert.equal(best.metrics.boxes, Math.ceil(requirement(setup).liters / largest - 1e-9));
});

test('fewest sizes first uses a single size', () => {
  const setup = setupWith({ rules: loose, priorities: order(['types', 'boxes', 'waste', 'padding']) });
  const { best } = optimize(setup, { budgetMs: 1000 });
  assert.ok(best.metrics.feasible);
  assert.equal(best.metrics.types, 1);
});

test('fewest sizes first stays small with stable stacking', () => {
  const setup = setupWith({ priorities: order(['types', 'boxes', 'waste', 'padding']) });
  const { best } = optimize(setup, { budgetMs: 1000 });
  const largest = Math.max(...setup.boxes.map(volumeLiters));
  assert.ok(best.metrics.feasible, JSON.stringify(best.metrics));
  assert.equal(best.metrics.types, 1);
  assert.equal(best.metrics.boxes, Math.ceil(requirement(setup).liters / largest - 1e-9));
  checkGeometry(best.plan);
  checkSupport(best.plan, setup.rules.support);
});

test('items keep their place when the boxes cannot all fit', () => {
  const setup = setupWith({
    space: { l: 120, w: 80, h: 60, base: 14.4 },
    items: onlyItems(['bike']),
    pins: [],
    boxes: defaultSetup().boxes.map(b => ({ ...b, on: b.id === 'obiL' })),
    goal: { kind: 'box', amount: 2, box: 'obiL' },
  });
  const { best } = optimize(setup, { budgetMs: 300 });
  assert.equal(best.metrics.itemsUnplaced, 0);
  assert.ok(best.metrics.deficit > 0);
  assert.equal(best.metrics.feasible, false);
});

test('no option falls further short of the goal than the best plan', () => {
  const base = exampleSetup('moving');
  for (const amount of [16, 20]) {
    const setup = setupWith({ ...base, goal: { kind: 'box', amount, box: 'std' }, rules: { ...base.rules, stable: false } });
    const { best, alternatives } = optimize(setup, { budgetMs: 800 });
    for (const alt of alternatives) {
      assert.ok(alt.metrics.deficit <= best.metrics.deficit + 1e-9, `goal ${amount} × Standard, ${alt.key}: ${JSON.stringify(alt.metrics)}`);
    }
  }
});

const nestedMixes = (a, b) => {
  const sizes = Object.keys(a.placedCounts);
  return sizes.every(s => a.placedCounts[s] <= b.placedCounts[s]) || sizes.every(s => a.placedCounts[s] >= b.placedCounts[s]);
};

test('no option only adds boxes to another option or takes some away', () => {
  for (const example of EXAMPLES) {
    const { alternatives } = optimize(exampleSetup(example.id), { budgetMs: 800 });
    for (let i = 0; i < alternatives.length; i++) {
      for (let j = i + 1; j < alternatives.length; j++) {
        assert.ok(!nestedMixes(alternatives[i], alternatives[j]), `${example.id}: ${alternatives[i].key} and ${alternatives[j].key}`);
      }
    }
  }
  assert.ok(optimize(defaultSetup(), { budgetMs: 800 }).alternatives.length > 1);
});

const MIN_MIX_CHANGE = 0.25;
const mixChange = (setup, a, b) => {
  const liters = alt => setup.boxes.map(box => (alt.placedCounts[box.id] || 0) * volumeLiters(box));
  const x = liters(a), y = liters(b);
  const tx = x.reduce((s, v) => s + v, 0) || 1, ty = y.reduce((s, v) => s + v, 0) || 1;
  return x.reduce((s, v, i) => s + Math.abs(v / tx - y[i] / ty), 0) / 2;
};

test('options move at least a quarter of the box volume to other sizes', () => {
  for (const example of EXAMPLES) {
    const setup = exampleSetup(example.id);
    const { alternatives } = optimize(setup, { budgetMs: 800 });
    for (let i = 0; i < alternatives.length; i++) {
      for (let j = i + 1; j < alternatives.length; j++) {
        const change = mixChange(setup, alternatives[i], alternatives[j]);
        assert.ok(change >= MIN_MIX_CHANGE - 1e-9, `${example.id}: ${alternatives[i].key} and ${alternatives[j].key} differ by ${(change * 100).toFixed(1)} %`);
      }
    }
  }
});

test('with one box size, a single option is offered', () => {
  const { alternatives } = optimize(exampleSetup('cartons'), { budgetMs: 300 });
  assert.equal(alternatives.length, 1);
});

test('switched-off box sizes are never used', () => {
  const setup = setupWith({ boxes: defaultSetup().boxes.map(b => ({ ...b, on: b.id === 'compact' })) });
  const { best } = optimize(setup, { budgetMs: 600 });
  for (const key of Object.keys(best.plan.placed)) assert.ok(!key.startsWith('b:') || key === 'b:compact', key);
});

test('a box count goal is met', () => {
  const setup = setupWith({ goal: { kind: 'count', amount: 10, box: null }, pins: [] });
  const { best } = optimize(setup, { budgetMs: 800 });
  assert.ok(best.metrics.boxes >= 10);
  assert.ok(best.metrics.feasible);
});

test('weighted mode stays feasible', () => {
  const setup = setupWith({ priorities: { ...defaultSetup().priorities, mode: 'weighted' } });
  const { best } = optimize(setup, { budgetMs: 800 });
  assert.ok(best.metrics.feasible);
  checkGeometry(best.plan);
});

test('box volume counts boxes only, never items', () => {
  for (const on of [true, false]) {
    const setup = setupWith({ goal: { kind: 'volume', amount: 200, box: null }, pins: [], items: defaultSetup().items.map(o => ({ ...o, on })) });
    const { best } = optimize(setup, { budgetMs: 600 });
    const boxLiters = setup.boxes.reduce((s, b) => s + (best.plan.placed['b:' + b.id] || 0) * volumeLiters(b), 0);
    assert.ok(Math.abs(best.metrics.liters - boxLiters) < 1e-6);
    assert.ok(best.metrics.liters >= 200 - 1e-6);
    assert.equal(best.metrics.itemsUnplaced, 0);
  }
});

test('flat top holds on the default setup', () => {
  const setup = setupWith({ rules: { stable: true, support: 0.8, flatTop: true } });
  const { best } = optimize(setup, { budgetMs: 1500 });
  assert.ok(best.metrics.feasible, JSON.stringify(best.metrics));
  assert.equal(best.metrics.flatTopShortfall, 0);
  checkGeometry(best.plan);
});

const luggageOnBike = boxMax => setupWith({
  rules: { stable: true, support: 0.8, flatTop: true },
  goal: { kind: 'volume', amount: 0, box: null },
  items: onlyItems(['bike', 'luggage']),
  pins: [{ id: 'a', item: 'i:luggage', layer: 2, x: null, y: null, rotate: false }],
  boxes: defaultSetup().boxes.map(b => ({ ...b, max: boxMax })),
});

test('a flat top miss is reported', () => {
  const { best } = optimize(luggageOnBike(0), { budgetMs: 400 });
  assert.ok(best.metrics.flatTopShortfall > 0);
  assert.ok(best.plan.issues.some(i => i.type === 'flatTop'));
  assert.equal(best.metrics.feasible, false);
});

test('boxes are added to make the top flat', () => {
  const { best } = optimize(luggageOnBike(null), { budgetMs: 1500 });
  assert.ok(best.metrics.feasible, JSON.stringify(best.metrics));
  assert.ok(best.metrics.boxes > 0);
  checkSupport(best.plan, 0.8);
});

test('"as many as fit" fills a pallet with cartons', () => {
  const setup = exampleSetup('cartons');
  const { best } = optimize(setup, { budgetMs: 1000 });
  assert.ok(best.metrics.boxes >= 54, `${best.metrics.boxes} cartons`);
  assert.ok(Math.abs(best.metrics.liters - best.metrics.boxes * 30) < 1e-6);
  checkGeometry(best.plan);
  checkSupport(best.plan, setup.rules.support);
});

test('an item that cannot fit is reported, not dropped silently', () => {
  const setup = setupWith({ pins: [], items: [...onlyItems(['screen']), { id: 'pole', name: 'Pole', l: 300, w: 10, h: 10, qty: 1, upright: true, on: true, color: '#000000' }] });
  const { best } = optimize(setup, { budgetMs: 400 });
  assert.equal(best.metrics.itemsUnplaced, 1);
  assert.equal(best.metrics.feasible, false);
});

for (const example of EXAMPLES) {
  test(`example "${example.name}" is feasible`, () => {
    const setup = example.build();
    const { best } = optimize(setup, { budgetMs: 1500 });
    assert.ok(best.metrics.feasible, JSON.stringify(best.metrics));
    checkGeometry(best.plan);
    checkBiggerBelow(best.plan);
  });
}

test('large goals are not capped at a few hundred boxes', () => {
  const setup = setupWith({
    space: { l: 589, w: 235, h: 239, base: 0 },
    items: [],
    pins: [],
    boxes: [{ id: 'b', name: 'Book box', l: 40, w: 30, h: 30, on: true, upright: false, min: null, max: null, color: '#e9c46a' }],
    goal: { kind: 'volume', amount: 20000, box: null },
  });
  const { best } = optimize(setup, { budgetMs: 1500 });
  assert.ok(best.metrics.boxes >= 556, `${best.metrics.boxes} boxes`);
  assert.ok(best.metrics.feasible, JSON.stringify(best.metrics));
});
