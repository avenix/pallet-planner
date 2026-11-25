import assert from 'node:assert/strict';
import { normalizeSetup, defaultSetup } from '../js/model.js';
import { supportRatio, overlapArea } from '../js/geometry.js';

export const setupWith = patch => normalizeSetup({ ...defaultSetup(), ...patch });

export const onlyItems = ids => defaultSetup().items.map(o => ({ ...o, on: ids.includes(o.id) }));

const footprint = it => ({ x: it.x, y: it.y, l: it.l, w: it.w });

function solids(plan) {
  return plan.layers.flatMap(layer => layer.items.map(it => ({
    name: it.name,
    x0: it.x, y0: it.y, z0: layer.z,
    x1: it.x + it.l, y1: it.y + it.w, z1: layer.z + it.stack * it.h,
    layerTop: layer.z + layer.h,
  })));
}

export function checkGeometry(plan) {
  const all = solids(plan), e = 1e-6;
  for (const a of all) {
    assert.ok(a.x0 >= -e && a.y0 >= -e && a.x1 <= plan.space.l + e && a.y1 <= plan.space.w + e, `${a.name} is outside the space`);
    assert.ok(a.z1 <= a.layerTop + e, `${a.name} is taller than its layer`);
    assert.ok(a.layerTop <= plan.space.h + e, `${a.name} is above the max height`);
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const overlap = a.x0 < b.x1 - e && b.x0 < a.x1 - e && a.y0 < b.y1 - e && b.y0 < a.y1 - e && a.z0 < b.z1 - e && b.z0 < a.z1 - e;
      assert.ok(!overlap, `${a.name} overlaps ${b.name}`);
    }
  }
}

export function checkSupport(plan, ratio) {
  for (let k = 1; k < plan.layers.length; k++) {
    const supports = plan.layers[k - 1].items.filter(it => !it.noStack).map(footprint);
    for (const it of plan.layers[k].items) {
      const share = supportRatio(footprint(it), supports);
      assert.ok(share >= ratio - 1e-6, `${it.name} on layer ${k + 1} rests on only ${(share * 100).toFixed(1)} %`);
    }
  }
}

export function checkNothingAbove(plan) {
  for (const layer of plan.layers) {
    for (const fragile of layer.items.filter(it => it.noStack)) {
      for (const upper of plan.layers.slice(layer.index + 1)) {
        for (const it of upper.items) {
          const dx = Math.min(it.x + it.l, fragile.x + fragile.l) - Math.max(it.x, fragile.x);
          const dy = Math.min(it.y + it.w, fragile.y + fragile.w) - Math.max(it.y, fragile.y);
          assert.ok(dx <= 1e-6 || dy <= 1e-6, `${it.name} sits on top of ${fragile.name}`);
        }
      }
    }
  }
}

const volumeOf = it => it.l * it.w * it.h;

export function checkBiggerBelow(plan) {
  for (let k = 1; k < plan.layers.length; k++) {
    for (const up of plan.layers[k].items) {
      for (const down of plan.layers[k - 1].items) {
        if (overlapArea(footprint(up), footprint(down)) <= 1e-6) continue;
        assert.ok(volumeOf(up) <= volumeOf(down) * (1 + 1e-6), `${up.name} on layer ${k + 1} rests on the smaller ${down.name}`);
      }
    }
  }
}
