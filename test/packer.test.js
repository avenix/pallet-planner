import test from 'node:test';
import assert from 'node:assert/strict';
import { packLoad } from '../js/packer.js';
import { defaultSetup } from '../js/model.js';
import { setupWith, onlyItems, checkGeometry, checkSupport, checkNothingAbove, checkBiggerBelow } from './helpers.js';

const bikeOnTop = { id: 'top', item: 'i:bike', layer: 'top', x: null, y: null, rotate: false };
const bikeAtBottom = { id: 'bottom', item: 'i:bike', layer: 'bottom', x: null, y: null, rotate: false };
const withRules = patch => ({ stable: true, support: 0.8, flatTop: false, biggerBelow: true, ...patch });

const noGoal = { kind: 'volume', amount: 0, box: null };

test('the bike alone fills one 25 cm layer with no waste', () => {
  const plan = packLoad(setupWith({ goal: noGoal, items: onlyItems(['bike']), pins: [] }), {});
  assert.equal(plan.layers.length, 1);
  assert.equal(plan.layers[0].h, 25);
  const [bike] = plan.layers[0].items;
  assert.equal(bike.l * bike.w, 120 * 80);
  assert.equal(plan.usedVolume, 120 * 80 * 25);
});

test('an exact fixed position is honoured, turned 90°', () => {
  const pins = [{ id: 'a', item: 'i:luggage', layer: 'bottom', x: 10, y: 5, rotate: true }];
  const plan = packLoad(setupWith({ pins }), { std: 6 });
  const luggage = plan.layers[0].items.find(i => i.key === 'i:luggage');
  assert.deepEqual([luggage.x, luggage.y, luggage.l, luggage.w], [10, 5, 40, 60]);
  assert.equal(plan.issues.length, 0);
  checkGeometry(plan);
});

test('a fixed position outside the space is reported', () => {
  const pins = [{ id: 'a', item: 'i:luggage', layer: 'bottom', x: 100, y: 0, rotate: false }];
  const plan = packLoad(setupWith({ pins }), {});
  assert.equal(plan.issues.length, 1);
  assert.match(plan.issues[0].reason, /outside/);
});

test('a fixed x with a blank y takes the lowest free y', () => {
  const pins = [
    { id: 'a', item: 'i:screen', layer: 'bottom', x: 0, y: 0, rotate: false },
    { id: 'b', item: 'i:vacuum', layer: 'bottom', x: 10, y: null, rotate: false },
  ];
  const plan = packLoad(setupWith({ pins }), {});
  const vacuum = plan.layers[0].items.find(i => i.key === 'i:vacuum');
  assert.deepEqual([vacuum.x, vacuum.y], [10, 50]);
  assert.equal(plan.issues.length, 0);
});

test('the max height is respected', () => {
  const plan = packLoad(setupWith({ space: { l: 120, w: 80, h: 60, base: 14.4 }, pins: [] }), { std: 6 });
  assert.ok(plan.height <= 60 + 1e-6);
  checkGeometry(plan);
});

test('nothing goes on top of a "nothing on top" item', () => {
  const items = defaultSetup().items.map(o => (o.id === 'screen' ? { ...o, noStack: true } : o));
  for (const stable of [true, false]) {
    const plan = packLoad(setupWith({ items, pins: [], rules: { stable, support: 0.8, flatTop: false } }), { std: 6, obiM: 2 });
    const screen = plan.layers.flatMap(l => l.items).find(i => i.key === 'i:screen');
    assert.equal(screen.stack, 1);
    assert.equal(screen.pad, 0);
    checkNothingAbove(plan);
    checkGeometry(plan);
  }
});

test('stable stacking keeps the min support for every strategy', () => {
  for (const support of [0.8, 1]) {
    for (const strategy of ['dense', 'bulk', 'cover']) {
      const plan = packLoad(setupWith({ pins: [], rules: { stable: true, support, flatTop: false } }), { std: 6, obiM: 2, small: 10 }, strategy);
      checkGeometry(plan);
      checkSupport(plan, support);
    }
  }
});

test('with the rule off, two OBI Large boxes carry the bike on top', () => {
  const setup = setupWith({ pins: [bikeOnTop], rules: withRules({ biggerBelow: false }) });
  for (const strategy of ['dense', 'bulk', 'cover', 'base']) {
    const plan = packLoad(setup, { obiL: 2 }, strategy);
    assert.deepEqual(plan.issues, [], strategy);
    assert.ok(plan.layers.at(-1).items.some(i => i.key === 'i:bike' && i.pinned), strategy);
    checkGeometry(plan);
    checkSupport(plan, setup.rules.support);
  }
});

test('boxes with a zero count are never placed', () => {
  const plan = packLoad(setupWith({}), {});
  assert.ok(plan.layers.every(l => l.items.every(i => i.kind === 'item')));
});

test('a small top layer misses the flat top rule', () => {
  const setup = setupWith({
    goal: noGoal,
    items: onlyItems(['bike', 'luggage']),
    pins: [{ id: 'a', item: 'i:luggage', layer: 'top', x: null, y: null, rotate: false }],
    rules: { stable: true, support: 0.8, flatTop: true },
  });
  const plan = packLoad(setup, {});
  assert.equal(plan.layers.length, 2);
  const issue = plan.issues.find(i => i.type === 'flatTop');
  assert.ok(issue);
  assert.ok(Math.abs(issue.coverage - 0.25) < 1e-9);
  assert.ok(Math.abs(plan.flatTopShortfall - 0.65) < 1e-9);
});

test('a top pin taller than the space fails without blocking the rest', () => {
  const setup = setupWith({ pins: [bikeOnTop], space: { l: 120, w: 80, h: 20, base: 14.4 } });
  const plan = packLoad(setup, { small: 12 });
  const issue = plan.issues.find(i => i.key === 'i:bike');
  assert.match(issue.reason, /taller than the space/);
  assert.ok(plan.layers.length > 0);
  assert.ok(plan.placed['i:vacuum'] === 1 && plan.placed['b:small'] > 0);
  checkGeometry(plan);
});

test('a pin on layer 2 lands on the second layer', () => {
  const pins = [{ id: 'a', item: 'i:luggage', layer: 2, x: null, y: null, rotate: false }];
  const plan = packLoad(setupWith({ pins, rules: { stable: false, support: 0.8, flatTop: false } }), { std: 6 });
  assert.equal(plan.issues.length, 0);
  assert.ok(plan.layers[1].items.some(i => i.key === 'i:luggage' && i.pinned));
});

test('"nothing on top" items do not count as a flat top', () => {
  const items = onlyItems(['bike', 'luggage']).map(o => (o.id === 'bike' ? { ...o, noStack: true } : o));
  const setup = setupWith({
    goal: noGoal,
    items,
    pins: [{ id: 'a', item: 'i:bike', layer: 'top', x: null, y: null, rotate: false }],
    rules: { stable: false, support: 0.8, flatTop: true, biggerBelow: false },
  });
  const plan = packLoad(setup, {});
  assert.equal(plan.layers.length, 2);
  assert.ok(plan.layers[1].items.some(i => i.key === 'i:bike'));
  assert.ok(plan.issues.some(i => i.type === 'flatTop'));
});

test('the later of two fixed positions for one bike wins', () => {
  const plan = packLoad(setupWith({ pins: [bikeOnTop, bikeAtBottom] }), { obiL: 2 });
  assert.ok(plan.layers[0].items.some(i => i.key === 'i:bike' && i.pinned));
  assert.deepEqual(plan.issues.map(i => [i.pinId, i.reason]), [['top', 'a later fixed position already uses it']]);
});

test('a fixed position that fails still loads its item', () => {
  const pins = [{ id: 'a', item: 'i:luggage', layer: 'top', x: 100, y: 0, rotate: false }];
  const plan = packLoad(setupWith({ goal: noGoal, items: onlyItems(['bike', 'luggage']), pins }), {});
  assert.equal(plan.issues.length, 1);
  assert.match(plan.issues[0].reason, /outside/);
  assert.equal(plan.placed['i:luggage'], 1);
  checkGeometry(plan);
});

test('two failing fixed positions on one item still load it', () => {
  const pins = ['a', 'b'].map(id => ({ id, item: 'i:luggage', layer: 'top', x: 100, y: 0, rotate: false }));
  const plan = packLoad(setupWith({ goal: noGoal, items: onlyItems(['bike', 'luggage']), pins }), {});
  assert.equal(plan.placed['i:luggage'], 1);
  assert.deepEqual(plan.issues.map(i => i.pinId).sort(), ['a', 'b']);
  assert.ok(plan.issues.every(i => /outside/.test(i.reason)));
  checkGeometry(plan);
});

test('when the later fixed position fails, the earlier one gets the item', () => {
  const pins = [
    { id: 'a', item: 'i:luggage', layer: 'bottom', x: 0, y: 0, rotate: false },
    { id: 'b', item: 'i:luggage', layer: 2, x: 100, y: 0, rotate: false },
  ];
  const plan = packLoad(setupWith({ pins }), { std: 6 });
  const luggage = plan.layers[0].items.find(i => i.key === 'i:luggage');
  assert.ok(luggage?.pinned && luggage.x === 0 && luggage.y === 0);
  assert.deepEqual(plan.issues.map(i => [i.pinId, /outside/.test(i.reason)]), [['b', true]]);
});

test('extra fixed positions for a counted item name how many are taken', () => {
  const items = onlyItems(['luggage']).map(o => (o.id === 'luggage' ? { ...o, qty: 2 } : o));
  const pins = ['a', 'b', 'c'].map(id => ({ id, item: 'i:luggage', layer: 'bottom', x: null, y: null, rotate: false }));
  const plan = packLoad(setupWith({ goal: noGoal, items, pins }), {});
  assert.deepEqual(plan.issues.map(i => [i.pinId, i.reason]), [['a', 'later fixed positions already use all 2']]);
});

test('a bike fixed on top never rests on smaller items', () => {
  const setup = setupWith({ pins: [bikeOnTop] });
  for (const strategy of ['dense', 'bulk', 'cover', 'base']) {
    const plan = packLoad(setup, { obiL: 2 }, strategy);
    checkBiggerBelow(plan);
    assert.equal(plan.placed['i:bike'], 1, strategy);
    assert.match(plan.issues.find(i => i.pinId === 'top').reason, /smaller/, strategy);
    checkGeometry(plan);
    checkSupport(plan, 0.8);
  }
});

test('nothing rests on a smaller item or box', () => {
  for (const counts of [{ obiL: 2 }, { std: 6 }, { std: 2, obiM: 2, small: 8 }, { compact: 3, obiL: 1, small: 4 }]) {
    for (const strategy of ['dense', 'bulk', 'cover', 'base']) {
      for (const stable of [true, false]) {
        const plan = packLoad(setupWith({ pins: [], rules: withRules({ stable }) }), counts, strategy);
        checkGeometry(plan);
        checkBiggerBelow(plan);
        if (stable) checkSupport(plan, 0.8);
      }
    }
  }
});

test('a fixed spot on a smaller item is refused', () => {
  const pins = [
    { id: 'a', item: 'i:vacuum', layer: 'bottom', x: 0, y: 0, rotate: false },
    { id: 'b', item: 'i:screen', layer: 2, x: 0, y: 0, rotate: false },
  ];
  const plan = packLoad(setupWith({ goal: noGoal, items: onlyItems(['screen', 'vacuum']), pins, rules: withRules({ stable: false }) }), {});
  assert.match(plan.issues.find(i => i.pinId === 'b').reason, /smaller/);
  assert.equal(plan.placed['i:screen'], 1);
});

test('a fixed position with nothing big enough below gives way to an earlier one', () => {
  const plan = packLoad(setupWith({ pins: [bikeAtBottom, bikeOnTop] }), { std: 6 });
  assert.ok(plan.layers[0].items.some(i => i.key === 'i:bike' && i.pinned));
  assert.deepEqual(plan.issues.map(i => [i.pinId, i.reason]), [['top', 'it would rest on something smaller']]);
});

test('a failed box pin keeps the flatter plan', () => {
  const setup = setupWith({
    goal: noGoal,
    items: onlyItems([]),
    pins: [{ id: 'a', item: 'b:std', layer: 'top', x: 200, y: 0, rotate: false }],
    rules: withRules({ stable: false, flatTop: true, biggerBelow: false }),
  });
  const plan = packLoad(setup, { std: 2, compact: 2, obiL: 2 });
  assert.ok(plan.flatTopShortfall < 0.5, String(plan.flatTopShortfall));
});

test('a lone fixed item may rest on the floor', () => {
  const plan = packLoad(setupWith({ goal: noGoal, items: onlyItems(['bike']), pins: [bikeOnTop] }), {});
  assert.deepEqual(plan.issues, []);
  assert.ok(plan.layers[0].items.some(i => i.key === 'i:bike' && i.pinned));
});

test('a top pin with nothing that fits under it rests on the floor', () => {
  const space = { l: 200, w: 80, h: 40, base: 0 };
  const plan = packLoad(setupWith({ goal: noGoal, space, items: onlyItems(['bike', 'luggage']), pins: [bikeOnTop] }), {});
  assert.deepEqual(plan.issues, []);
  assert.ok(plan.layers[0].items.some(i => i.key === 'i:bike' && i.pinned));
  assert.equal(plan.placed['i:luggage'], 1);
});

test('a refused fixed position never leaves its item out', () => {
  const boxAtBottom = { id: 'box', item: 'b:obiM', layer: 'bottom', x: null, y: null, rotate: false };
  const space = { l: 120, w: 80, h: 60, base: 0 };
  const setup = setupWith({ goal: noGoal, space, items: onlyItems(['bike']), pins: [boxAtBottom, bikeOnTop] });
  for (const strategy of ['dense', 'bulk', 'cover', 'base']) {
    const plan = packLoad(setup, { obiM: 1, std: 2 }, strategy);
    assert.equal(plan.placed['i:bike'], 1, strategy);
    assert.deepEqual(plan.issues.map(i => i.pinId), ['box'], strategy);
    checkBiggerBelow(plan);
    checkGeometry(plan);
  }
});

test('a refused pin gets another try when other items are left out', () => {
  const qty = { screen: 2, luggage: 2, bike: 0, vacuum: 2 };
  const items = defaultSetup().items.map(o => ({ ...o, qty: qty[o.id], noStack: o.id === 'luggage' }));
  const pins = [{ id: 'top', item: 'b:obiL', layer: 'top', x: null, y: null, rotate: false }];
  const setup = setupWith({ space: { l: 120, w: 80, h: 90, base: 14.4 }, items, pins });
  const plan = packLoad(setup, { std: 1, compact: 3, obiL: 1, obiM: 3, small: 1 }, 'bulk');
  assert.deepEqual(plan.unplaced.filter(u => u.kind === 'item'), []);
  checkBiggerBelow(plan);
  checkGeometry(plan);
});

test('a lone bike fixed on layer 2 rests on the floor', () => {
  const pins = [{ id: 'a', item: 'i:bike', layer: 2, x: null, y: null, rotate: false }];
  const plan = packLoad(setupWith({ goal: noGoal, items: onlyItems(['bike']), pins }), {});
  assert.deepEqual(plan.issues, []);
  assert.ok(plan.layers[0].items.some(i => i.key === 'i:bike' && i.pinned));
});

test('a box fixed on top rests on units at least as big', () => {
  const qty = { screen: 1, luggage: 2, bike: 1, vacuum: 2 };
  const items = defaultSetup().items.map(o => ({ ...o, qty: qty[o.id] }));
  const pins = [{ id: 'top', item: 'b:obiM', layer: 'top', x: null, y: null, rotate: true }];
  const plan = packLoad(setupWith({ items, pins }), { std: 1, compact: 2, obiL: 2, obiM: 2, small: 3 }, 'dense');
  assert.deepEqual(plan.issues, []);
  assert.ok(plan.layers.at(-1).items.some(i => i.key === 'b:obiM' && i.pinned));
  checkBiggerBelow(plan);
});

test('with free stacking the layers under a top pin are chosen to carry it', () => {
  const items = onlyItems(['screen', 'vacuum']).map(o => (o.id === 'vacuum' ? { ...o, qty: 2 } : o));
  const pins = [{ id: 'top', item: 'i:screen', layer: 'top', x: null, y: null, rotate: false }];
  const plan = packLoad(setupWith({ items, pins, rules: withRules({ stable: false }) }), { std: 4, compact: 1, obiM: 2, small: 4 }, 'bulk');
  assert.deepEqual(plan.issues, []);
  assert.ok(plan.layers.at(-1).items.some(i => i.key === 'i:screen' && i.pinned));
  checkBiggerBelow(plan);
});

test('with free stacking a bike fixed on top still never rests on smaller items', () => {
  const plan = packLoad(setupWith({ pins: [bikeOnTop], rules: withRules({ stable: false }) }), { obiL: 2 });
  checkBiggerBelow(plan);
  assert.equal(plan.placed['i:bike'], 1);
  assert.match(plan.issues.find(i => i.pinId === 'top').reason, /smaller/);
});

test('big units are not stranded above smaller boxes', () => {
  const plan = packLoad(setupWith({ pins: [] }), { std: 6 }, 'base');
  assert.deepEqual(plan.unplaced.filter(u => u.kind === 'item'), []);
  checkBiggerBelow(plan);
});

test('with the rule on, big boxes go in before smaller items', () => {
  const plan = packLoad(setupWith({ pins: [] }), { std: 1, obiL: 2 }, 'cover');
  assert.deepEqual(plan.unplaced, []);
  checkBiggerBelow(plan);
});

test('a half-fixed spot over a smaller item is refused', () => {
  const pins = [
    { id: 'a', item: 'i:vacuum', layer: 'bottom', x: 0, y: 0, rotate: true },
    { id: 'b', item: 'i:screen', layer: 2, x: 0, y: null, rotate: false },
  ];
  const plan = packLoad(setupWith({ goal: noGoal, items: onlyItems(['screen', 'vacuum']), pins, rules: withRules({ stable: false }) }), {});
  assert.match(plan.issues.find(i => i.pinId === 'b').reason, /smaller/);
  assert.equal(plan.placed['i:screen'], 1);
});

test('a box keeps its L side along or across the space when asked', () => {
  for (const upright of [true, false]) {
    for (const [align, side] of [['along', 'l'], ['across', 'w']]) {
      const carton = { id: 'carton', name: 'Carton', l: 40, w: 30, h: 25, on: true, upright, align, min: null, max: null, color: '#f4a259' };
      const plan = packLoad(setupWith({ items: [], pins: [], boxes: [carton], goal: noGoal }), { carton: 40 });
      const placed = plan.layers.flatMap(layer => layer.items);
      assert.ok(placed.length > 0);
      for (const it of placed) assert.equal(it[side], 40, `${align}, upright ${upright}: ${it.l} × ${it.w} × ${it.h}`);
      checkGeometry(plan);
    }
  }
});
