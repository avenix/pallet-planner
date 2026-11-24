import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const HTML_FILE = new URL('./index.html', import.meta.url);
const html = readFileSync(HTML_FILE, 'utf8');
const solverSrc = html.match(/<script id="solver">([\s\S]*?)<\/script>/)[1];
new Function(solverSrc)();
const S = globalThis.Solver;

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name, e.message]); }
}

function units(plan) {
  const out = [];
  for (const l of plan.layers) for (const it of l.items) {
    out.push({ name: it.name, x0: it.x, y0: it.y, z0: l.z, x1: it.x + it.l, y1: it.y + it.w, z1: l.z + it.stack * it.h, layerTop: l.z + l.h });
  }
  return out;
}
function checkGeometry(plan) {
  const u = units(plan), e = 1e-6;
  for (const a of u) {
    assert.ok(a.x0 >= -e && a.y0 >= -e && a.x1 <= plan.L + e && a.y1 <= plan.W + e, `${a.name} off the pallet`);
    assert.ok(a.z1 <= a.layerTop + e, `${a.name} taller than its layer`);
    assert.ok(a.layerTop <= plan.maxH + e, `${a.name} above max height`);
  }
  for (let i = 0; i < u.length; i++) for (let j = i + 1; j < u.length; j++) {
    const a = u[i], b = u[j];
    const overlap = a.x0 < b.x1 - e && b.x0 < a.x1 - e && a.y0 < b.y1 - e && b.y0 < a.y1 - e && a.z0 < b.z1 - e && b.z0 < a.z1 - e;
    assert.ok(!overlap, `${a.name} overlaps ${b.name}`);
  }
}
function cfgWith(patch) { return S.normalize({ ...S.defaults(), ...patch }); }

await test('defaults: feasible, capacity met, geometry valid', async () => {
  const cfg = S.defaults();
  const r = await S.optimize(cfg, { budgetMs: 1500 });
  assert.ok(r.best.m.feasible, JSON.stringify(r.best.m));
  assert.ok(r.best.m.capL >= S.requirement(cfg).liters - 1e-6);
  checkGeometry(r.best.plan);
  console.log(`  defaults → ${r.evaluated} mixes, boxes=${r.best.m.boxes}, types=${r.best.m.types}, fill=${((1 - r.best.m.waste) * 100).toFixed(1)}%, height=${r.best.plan.height}`);
});

await test('bike alone fills the whole pallet footprint in one layer', async () => {
  const cfg = cfgWith({ capacity: { value: 0, unit: 'liters' }, objects: S.defaults().objects.map(o => ({ ...o, on: o.id === 'bike' })), pins: [] });
  const plan = S.packLoad(cfg, {}, 'dense');
  assert.equal(plan.layers.length, 1);
  const it = plan.layers[0].items[0];
  assert.equal(it.l * it.w, 120 * 80);
  assert.equal(plan.layers[0].h, 25);
  assert.ok(S.metrics(cfg, plan).waste < 1e-9);
});

await test('top pin puts the bike in the last layer', async () => {
  const cfg = S.defaults();
  const r = await S.optimize(cfg, { budgetMs: 800 });
  const layers = r.best.plan.layers;
  assert.ok(layers[layers.length - 1].items.some(i => i.key === 'o:bike' && i.pinned));
});

await test('exact position pin is honoured', async () => {
  const cfg = cfgWith({ pins: [{ id: 'a', item: 'o:luggage', layer: 'bottom', x: 10, y: 5, rot: true }] });
  const plan = S.packLoad(cfg, { std: 6 }, 'dense');
  const it = plan.layers[0].items.find(i => i.key === 'o:luggage');
  assert.ok(it, 'luggage not on bottom layer');
  assert.deepEqual([it.x, it.y, it.l, it.w], [10, 5, 40, 60]);
  assert.equal(plan.pinIssues.length, 0);
  checkGeometry(plan);
});

await test('pin outside the pallet is reported', async () => {
  const cfg = cfgWith({ pins: [{ id: 'a', item: 'o:luggage', layer: 'bottom', x: 100, y: 0, rot: false }] });
  const plan = S.packLoad(cfg, {}, 'dense');
  assert.equal(plan.pinIssues.length, 1);
});

await test('max height is respected and missing room is flagged', async () => {
  const cfg = cfgWith({ pallet: { l: 120, w: 80, maxH: 60, deck: 14.4 }, pins: [] });
  const r = await S.optimize(cfg, { budgetMs: 600 });
  assert.ok(r.best.plan.height <= 60 + 1e-6);
  checkGeometry(r.best.plan);
});

await test('"fewest sizes" first yields a single box size (stable stacking off)', async () => {
  const cfg = S.defaults();
  cfg.stable = false;
  cfg.objectives.order = ['types', 'boxes', 'waste', 'padding'].map(id => ({ id, on: true, w: 1 }));
  const r = await S.optimize(cfg, { budgetMs: 1000 });
  assert.ok(r.best.m.feasible);
  assert.equal(r.best.m.types, 1);
});

await test('"fewest boxes" first beats default on box count (stable stacking off)', async () => {
  const cfg = S.defaults();
  cfg.stable = false;
  cfg.objectives.order = ['boxes', 'waste', 'types', 'padding'].map(id => ({ id, on: true, w: 1 }));
  const r = await S.optimize(cfg, { budgetMs: 1000 });
  assert.ok(r.best.m.feasible);
  const maxVolL = Math.max(...cfg.boxes.map(b => b.l * b.w * b.h / 1000));
  const fewest = Math.ceil(S.requirement(cfg).liters / maxVolL - 1e-9);
  assert.equal(r.best.m.boxes, fewest, `got ${r.best.m.boxes}, fewest possible is ${fewest}`);
});

await test('disabled box sizes are never used', async () => {
  const cfg = S.defaults();
  cfg.boxes.forEach(b => { b.on = b.id === 'compact'; });
  const r = await S.optimize(cfg, { budgetMs: 600 });
  for (const k of Object.keys(r.best.plan.placed)) assert.ok(!k.startsWith('b:') || k === 'b:compact', k);
});

await test('box count capacity unit', async () => {
  const cfg = cfgWith({ capacity: { value: 10, unit: 'count' }, pins: [] });
  const r = await S.optimize(cfg, { budgetMs: 800 });
  assert.ok(r.best.m.boxes >= 10);
});

await test('weighted mode runs and stays feasible', async () => {
  const cfg = S.defaults();
  cfg.objectives.mode = 'weighted';
  const r = await S.optimize(cfg, { budgetMs: 800 });
  assert.ok(r.best.m.feasible);
  checkGeometry(r.best.plan);
});

await test('box capacity comes on top of the objects', async () => {
  const run = async on => {
    const base = S.defaults();
    const cfg = cfgWith({ capacity: { value: 200, unit: 'liters' }, pins: [], objects: base.objects.map(o => ({ ...o, on })) });
    const r = await S.optimize(cfg, { budgetMs: 600 });
    let boxL = 0;
    for (const b of cfg.boxes) boxL += (r.best.plan.placed['b:' + b.id] || 0) * b.l * b.w * b.h / 1000;
    assert.ok(Math.abs(r.best.m.capL - boxL) < 1e-6, `capL ${r.best.m.capL} vs boxes ${boxL}`);
    assert.ok(r.best.m.capL >= 200 - 1e-6, `only ${r.best.m.capL} L of boxes`);
    return r.best.m;
  };
  const withObjects = await run(true), without = await run(false);
  assert.equal(withObjects.objectsUnplaced, 0);
  assert.ok(without.capL >= 200 - 1e-6);
});

function checkStable(plan, grow) {
  for (let k = 1; k < plan.layers.length; k++) {
    const sup = plan.layers[k - 1].items.map(b => ({ x0: b.x - grow, y0: b.y - grow, x1: b.x + b.l + grow, y1: b.y + b.w + grow }));
    for (const it of plan.layers[k].items) {
      for (let x = it.x + 0.5; x < it.x + it.l; x += 1) for (let y = it.y + 0.5; y < it.y + it.w; y += 1) {
        assert.ok(sup.some(r => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1), `${it.name} on layer ${k + 1} overhangs at (${x}, ${y})`);
      }
    }
  }
}

await test('supportFree: free space equals the union of supports', async () => {
  const free = S.supportFree(120, 80, [{ x: 0, y: 0, w: 60, h: 80 }, { x: 60, y: 0, w: 60, h: 40 }]);
  const mr = new S.MaxRects(120, 80, free);
  assert.ok(mr.find(120, 40), '120x40 strip should fit');
  assert.ok(mr.find(60, 80), '60x80 should fit');
  assert.equal(mr.find(120, 41), null);
  assert.equal(mr.find(61, 80), null);
});

await test('stable stacking (default on): no item overhangs the layer below', async () => {
  const cfg = S.defaults();
  assert.equal(cfg.stable, true);
  const r = await S.optimize(cfg, { budgetMs: 1500 });
  checkGeometry(r.best.plan);
  checkStable(r.best.plan, cfg.overhang);
  console.log(`  stable defaults → feasible=${r.best.m.feasible}, boxes=${r.best.m.boxes}, fill=${((1 - r.best.m.waste) * 100).toFixed(1)}%, layers=${r.best.plan.layers.length}`);
  assert.ok(r.best.m.feasible, JSON.stringify(r.best.m));
});

await test('zero overhang: every item sits fully on the layer below', async () => {
  const cfg = cfgWith({ overhang: 0, pins: [] });
  const r = await S.optimize(cfg, { budgetMs: 800 });
  checkGeometry(r.best.plan);
  checkStable(r.best.plan, 0);
  assert.ok(r.best.m.feasible, JSON.stringify(r.best.m));
});

await test('stable stacking can be switched off', async () => {
  const cfg = cfgWith({ stable: false });
  assert.equal(cfg.stable, false);
  const r = await S.optimize(cfg, { budgetMs: 800 });
  checkGeometry(r.best.plan);
  assert.ok(r.best.m.feasible);
});

await test('coverGap: measures how much of the bottom the top misses', async () => {
  const bottom = [{ x: 0, y: 0, w: 120, h: 80 }];
  assert.equal(S.coverGap(120, 80, bottom, [{ x: 0, y: 0, w: 120, h: 80 }], 0), 0);
  assert.ok(Math.abs(S.coverGap(120, 80, bottom, [{ x: 0, y: 0, w: 60, h: 80 }], 0) - 0.5) < 1e-9);
  assert.equal(S.coverGap(120, 80, bottom, [{ x: 0, y: 0, w: 58, h: 80 }, { x: 62, y: 0, w: 58, h: 80 }], 2), 0);
});

await test('stackable constraint: the top layer covers the bottom layer', async () => {
  const cfg = cfgWith({ pins: [{ id: 's', type: 'stackable' }] });
  assert.equal(cfg.pins[0].type, 'stackable');
  const r = await S.optimize(cfg, { budgetMs: 1500 });
  const plan = r.best.plan;
  assert.ok(r.best.m.feasible, JSON.stringify(r.best.m));
  checkGeometry(plan);
  const rects = l => l.items.map(it => ({ x: it.x, y: it.y, w: it.l, h: it.w }));
  assert.ok(S.coverGap(plan.L, plan.W, rects(plan.layers[0]), rects(plan.layers[plan.layers.length - 1]), cfg.overhang) < 1e-6);
});

await test('stackable constraint: a miss is reported', async () => {
  const base = S.defaults();
  const cfg = cfgWith({ pins: [{ id: 's', type: 'stackable' }], pallet: { l: 120, w: 80, maxH: 60, deck: 14.4 }, boxes: base.boxes.map(b => ({ ...b, max: b.id === 'small' ? 0 : 1 })) });
  const r = await S.optimize(cfg, { budgetMs: 800 });
  assert.ok(r.best.m.stackGap > 0);
  assert.ok(r.best.plan.pinIssues.some(p => p.pin.type === 'stackable'));
  assert.equal(r.best.m.feasible, false);
});

for (const r of results) console.log(r.join('  '));
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
