import { EPS, FreeSpace, orientations, supportRatio, coverage, overlapArea, alignedPositions } from './geometry.js';
import { itemKey, boxKey, hasSize } from './model.js';

const FLAT_TOP_COVERAGE = 0.9;
const MULTI_STACK_BELOW = 30;
const MAX_LAYERS = 500;
const PENALTY = { pinFailure: 1e12, unsupportedTop: 1e10, strandedUnit: 1e9 };
const FILL_VARIANTS = ['fit', 'keep'];
const SIZE_TOLERANCE = 1e-6;
const SMALLER = 'it would rest on something smaller';

const footprint = it => ({ x: it.x, y: it.y, l: it.l, w: it.w });
const volumeOf = it => it.l * it.w * it.h;
const smallerThan = (a, b) => a < b * (1 - SIZE_TOLERANCE);
const pinIssue = (pin, reason) => ({ type: 'pin', pinId: pin.id, key: pin.item, reason });

function makeGroup(key, kind, source, count) {
  const l = +source.l, w = +source.w, h = +source.h;
  const options = orientations({ l, w, h, upright: source.upright, align: source.align });
  return {
    key, kind, id: source.id, name: source.name, l, w, h,
    volume: l * w * h,
    count,
    total: count,
    noStack: kind === 'item' && !!source.noStack,
    options,
    minHeight: Math.min(...options.map(o => o.h)),
  };
}

function collectGroups(setup, boxCounts) {
  const groups = [];
  for (const it of setup.items) {
    const count = Math.max(0, Math.round(+it.qty || 0));
    if (it.on && count && hasSize(it)) groups.push(makeGroup(itemKey(it.id), 'item', it, count));
  }
  for (const b of setup.boxes) {
    if (b.on && hasSize(b)) groups.push(makeGroup(boxKey(b.id), 'box', b, Math.max(0, Math.round(boxCounts?.[b.id] || 0))));
  }
  return groups;
}

function takenReason(group) {
  if (!group.total) return `no ${group.name} left to fix`;
  return group.total === 1 ? 'a later fixed position already uses it' : `later fixed positions already use all ${group.total}`;
}

function carryCheck(setup, groups, skipped, trusted) {
  const { space, rules } = setup;
  if (!rules.stable || !rules.biggerBelow) return () => true;
  const byKey = new Map(groups.map(g => [g.key, g]));
  const claims = new Map();
  let reserve = 0;
  for (const pin of setup.pins) {
    const group = byKey.get(pin.item);
    if (!group?.total || group.h > +space.h + EPS || skipped.has(pin.id)) continue;
    claims.set(group, (claims.get(group) || 0) + 1);
    if (pin.layer === 'top') reserve = Math.max(reserve, group.h);
  }
  const room = +space.h - reserve;
  const loose = groups.filter(g => g.total > (claims.get(g) || 0));
  const underTop = loose.some(g => g.options.some(o => o.h <= room + EPS && o.l <= +space.l + EPS && o.w <= +space.w + EPS));
  const carried = group => groups.some(g => !g.noStack && !smallerThan(g.volume, group.volume) && g.total > (g === group ? 1 : 0));
  return (pin, group, layer) => trusted.has(pin.id) || carried(group) || !(layer === 'top' ? underTop : loose.length > 0);
}

function pinProblem(pin, group, maxHeight, skipped) {
  if (skipped.has(pin.id)) return skipped.get(pin.id);
  if (!group) return 'the item is off or missing';
  if (group.count <= 0) return takenReason(group);
  if (group.h > maxHeight + EPS) return 'it is taller than the space';
  return null;
}

function collectPins(setup, groups, maxHeight, skipped, canCarry) {
  const byKey = new Map(groups.map(g => [g.key, g]));
  const pins = [], issues = [], contested = new Set(), refused = new Map();
  for (const pin of setup.pins.toReversed()) {
    const group = byKey.get(pin.item);
    const layer = pin.layer === 'top' ? 'top' : pin.layer === 'bottom' ? 1 : Math.max(1, Math.round(+pin.layer || 1));
    let problem = pinProblem(pin, group, maxHeight, skipped);
    if (!problem && layer !== 1 && !canCarry(pin, group, layer)) {
      problem = SMALLER;
      refused.set(pin.id, group.key);
    }
    if (problem) {
      if (group && !skipped.has(pin.id) && group.count <= 0) contested.add(group.key);
      issues.unshift(pinIssue(pin, problem));
      continue;
    }
    group.count -= 1;
    const dims = pin.rotate ? { l: group.w, w: group.l, h: group.h } : { l: group.l, w: group.w, h: group.h };
    pins.unshift({ pin, group, dims, layer, reason: null });
  }
  return { pins, issues, contested, refused };
}

function surface(length, width, blocked, below, rules) {
  const space = new FreeSpace(length, width);
  for (const rect of blocked) space.place(rect);
  const solid = below ? below.filter(it => !it.noStack) : [];
  const footprints = solid.map(footprint);
  const supports = rules.stable && below ? footprints : null;
  const supported = supports && (rect => supportRatio(rect, supports) >= rules.support - EPS);
  const plain = { accept: supported, clear: null, anchors: footprints };
  const tests = new Map();
  const testsFor = volume => {
    if (!rules.biggerBelow) return plain;
    let test = tests.get(volume);
    if (!test) {
      const avoid = [], anchors = [];
      for (let i = 0; i < solid.length; i++) (smallerThan(volumeOf(solid[i]), volume) ? avoid : anchors).push(footprints[i]);
      const clear = avoid.length ? rect => avoid.every(s => overlapArea(rect, s) <= EPS) : null;
      const accept = supported && clear ? rect => supported(rect) && clear(rect) : supported || clear;
      test = avoid.length ? { accept, clear, anchors } : plain;
      tests.set(volume, test);
    }
    return test;
  };
  const locate = (l, w, volume) => {
    const { accept, anchors } = testsFor(volume);
    return space.find(l, w, accept) || (accept ? space.findAnchored(l, w, alignedPositions(anchors, l, w), accept) : null);
  };
  return { space, supported, testsFor, locate };
}

function placePin(target, entry, height) {
  const { space, supported, testsFor, locate } = target;
  const { l, w, h } = entry.dims;
  const { x, y } = entry.pin;
  const volume = entry.group.volume;
  if (h > height + EPS) return { reason: 'it is taller than the layer' };
  const { accept, clear } = testsFor(volume);
  if (x === null && y === null) {
    const rect = locate(l, w, volume);
    if (rect) return { rect };
    if (!space.find(l, w)) return { reason: 'no room left on that layer' };
    return { reason: clear && (locate(l, w, 0) || !space.find(l, w, clear)) ? SMALLER : 'not enough support below' };
  }
  if (x !== null && y !== null) {
    const rect = { x, y, l, w };
    if (!space.inside(rect)) return { reason: 'that spot is outside the space' };
    if (!space.fits(rect)) return { reason: 'that spot is taken' };
    if (supported && !supported(rect)) return { reason: 'not enough support there' };
    if (clear && !clear(rect)) return { reason: SMALLER };
    return { rect };
  }
  const rect = space.findAt(x, y, l, w, accept || undefined);
  if (rect) return { rect };
  return { reason: clear && space.findAt(x, y, l, w, supported || undefined) ? SMALLER : 'no room along that line' };
}

function fillLayer(context, height, layerPins, variant) {
  const { order, remaining } = context;
  const target = surface(context.length, context.width, context.blocked, context.below, context.rules);
  const { space, locate } = target;
  const items = [], used = new Map(), pinFailures = [], pinPlaced = [];
  let useful = 0;
  const add = (group, rect, dims, stack, pinned) => {
    items.push({
      key: group.key, kind: group.kind, id: group.id, name: group.name,
      x: rect.x, y: rect.y, l: rect.l, w: rect.w, h: dims.h,
      stack, pad: group.noStack ? 0 : height - stack * dims.h, pinned, noStack: group.noStack,
    });
    useful += stack * group.volume;
  };

  for (const entry of layerPins) {
    const result = placePin(target, entry, height);
    if (result.reason) { pinFailures.push({ entry, reason: result.reason }); continue; }
    space.place(result.rect);
    add(entry.group, result.rect, entry.dims, 1, true);
    pinPlaced.push(entry);
  }

  for (const group of order) {
    let left = remaining.get(group.key) || 0;
    const options = group.options.filter(o => o.h <= height + EPS);
    const choose = candidates => {
      let best = null;
      for (const o of candidates) {
        const stack = group.noStack ? 1 : Math.min(left, Math.max(1, Math.floor((height + EPS) / o.h)));
        const padShare = (height - stack * o.h) / height;
        const rank = variant === 'flat' ? o.h : 0;
        const sameRank = best && Math.abs(rank - best.rank) <= EPS;
        const ahead = !best || rank < best.rank - EPS || (sameRank && padShare < best.padShare - 1e-9);
        const tied = !ahead && sameRank && Math.abs(padShare - best.padShare) <= 1e-9;
        if (!ahead && !tied) continue;
        const rect = locate(o.l, o.w, group.volume);
        if (rect && (ahead || rect.fit < best.rect.fit - EPS)) best = { o, stack, padShare, rect, rank };
      }
      return best;
    };
    let took = 0, kept = null;
    while (left > 0 && options.length) {
      const best = (kept && choose([kept])) || choose(options);
      if (!best) break;
      if (variant === 'keep') kept = best.o;
      space.place(best.rect);
      add(group, best.rect, best.o, best.stack, false);
      left -= best.stack;
      took += best.stack;
    }
    if (took) used.set(group.key, took);
  }
  return { items, useful, used, pinFailures, pinPlaced };
}

function settlePadding(layers, flatTop) {
  for (const [index, layer] of layers.entries()) {
    const above = layers[index + 1]?.items;
    layer.pad = 0;
    for (const it of layer.items) {
      const carries = above ? above.some(up => overlapArea(footprint(up), footprint(it)) > EPS) : flatTop;
      if (!carries) it.pad = 0;
      layer.pad += it.pad * it.l * it.w;
    }
  }
}

function pack(setup, boxCounts, strategy, skipped, trusted) {
  const length = +setup.space.l, width = +setup.space.w, maxHeight = +setup.space.h;
  const footArea = length * width;
  const { stable, support: minSupport, flatTop, biggerBelow } = setup.rules;
  const rules = { stable, support: minSupport, biggerBelow };
  const groups = collectGroups(setup, boxCounts);
  const { pins, issues, contested, refused } = collectPins(setup, groups, maxHeight, skipped, carryCheck(setup, groups, skipped, trusted));
  const firstKind = strategy === 'base' ? 'box' : 'item';
  const order = groups.slice().sort((a, b) => (a.kind === b.kind || (biggerBelow && strategy !== 'base') ? b.volume - a.volume : a.kind === firstKind ? -1 : 1));
  const remaining = new Map(groups.map(g => [g.key, g.count]));
  const numbered = pins.filter(p => p.layer !== 'top');
  const topPins = pins.filter(p => p.layer === 'top');
  const topReserve = topPins.reduce((m, p) => Math.max(m, p.dims.h), 0);
  const variants = stable && topPins.length ? [...FILL_VARIANTS, 'flat'] : FILL_VARIANTS;
  const checksTop = (stable || biggerBelow) && topPins.length > 0;
  const layers = [], settled = new Set(), blocked = [], failed = new Map();
  let z = 0;
  const unitsLeft = () => [...remaining.values()].reduce((s, v) => s + v, 0);

  const stranded = (result, roomAfter) => {
    const cap = stable && biggerBelow ? result.items.reduce((m, it) => (it.noStack ? m : Math.max(m, volumeOf(it))), 0) : Infinity;
    let count = 0;
    for (const g of groups) {
      const left = (remaining.get(g.key) || 0) - (result.used.get(g.key) || 0);
      if (left > 0 && (g.minHeight > roomAfter + EPS || smallerThan(cap, g.volume))) count += left;
    }
    return count;
  };

  const carriesTopPins = items => {
    const target = surface(length, width, [...blocked, ...items.filter(it => it.noStack).map(footprint)], items, rules);
    return topPins.every(entry => {
      const result = placePin(target, entry, Infinity);
      if (result.reason) return false;
      target.space.place(result.rect);
      return true;
    });
  };

  const chooseLayer = (layerPins, room, last) => {
    const context = { length, width, order, remaining, below: layers.at(-1)?.items, rules, blocked };
    const minHeight = layerPins.reduce((m, p) => Math.max(m, p.dims.h), 0);
    const heights = new Set(minHeight > 0 ? [minHeight] : []);
    for (const g of groups) {
      if ((remaining.get(g.key) || 0) <= 0) continue;
      for (const o of g.options) {
        heights.add(o.h);
        if (o.h < MULTI_STACK_BELOW && !g.noStack) { heights.add(2 * o.h); heights.add(3 * o.h); }
      }
    }
    let best = null;
    for (const height of heights) {
      if (height < minHeight - EPS || height > room + EPS) continue;
      let carried = false;
      for (const variant of variants) {
        if (variant === 'flat' && carried) continue;
        const result = fillLayer(context, height, layerPins, variant);
        for (const { entry, reason } of result.pinFailures) entry.reason = reason;
        if (!result.items.length) continue;
        let penalty = result.pinFailures.length * PENALTY.pinFailure;
        if (!last) {
          penalty += stranded(result, maxHeight - z - height) * PENALTY.strandedUnit;
          if (checksTop) {
            if (carriesTopPins(result.items)) carried = true;
            else penalty += PENALTY.unsupportedTop;
          }
        }
        const density = result.useful / (footArea * height);
        const cover = strategy === 'cover' || strategy === 'base' ? result.items.reduce((s, it) => s + it.l * it.w, 0) / footArea : 1;
        const score = (strategy === 'bulk' ? result.useful * density : density) * cover * cover - penalty;
        const better = !best || score > best.score * (1 + 1e-12) + 1e-12
          || (Math.abs(score - best.score) <= 1e-12 && result.useful > best.result.useful);
        if (better) best = { height, result, score };
      }
    }
    return best;
  };

  const commit = ({ height, result }) => {
    const index = layers.length;
    for (const it of result.items) { it.z = z; it.layer = index; }
    for (const [key, n] of result.used) remaining.set(key, remaining.get(key) - n);
    for (const entry of result.pinPlaced) settled.add(entry);
    for (const { entry, reason } of result.pinFailures) {
      issues.push(pinIssue(entry.pin, reason));
      failed.set(entry.pin.id, { reason, key: entry.group.key });
      remaining.set(entry.group.key, remaining.get(entry.group.key) + 1);
      settled.add(entry);
    }
    for (const it of result.items) if (it.noStack) blocked.push(footprint(it));
    layers.push({ index, z, h: height, items: result.items, useful: result.useful, pad: 0, fill: result.useful / (footArea * height) });
    z += height;
  };

  if (length > 0 && width > 0 && maxHeight > 0) {
    for (let guard = 0; guard < MAX_LAYERS; guard++) {
      let layerPins = numbered.filter(p => p.layer === layers.length + 1);
      if (!layerPins.length && !unitsLeft()) {
        const future = numbered.filter(p => !settled.has(p) && p.layer > layers.length + 1);
        if (!future.length) break;
        const next = Math.min(...future.map(p => p.layer));
        for (const p of future) if (p.layer === next) p.layer = layers.length + 1;
        layerPins = numbered.filter(p => p.layer === layers.length + 1);
      }
      const best = chooseLayer(layerPins, maxHeight - z - topReserve, false);
      if (!best) break;
      commit(best);
    }
    if (topPins.length) {
      const best = chooseLayer(topPins, maxHeight - z, true);
      if (best) commit(best);
    }
  }

  for (const entry of pins) {
    if (settled.has(entry)) continue;
    const reason = entry.reason || 'not enough height left';
    issues.push(pinIssue(entry.pin, reason));
    failed.set(entry.pin.id, { reason, key: entry.group.key });
    remaining.set(entry.group.key, remaining.get(entry.group.key) + 1);
  }

  settlePadding(layers, flatTop);

  let flatTopShortfall = 0;
  if (flatTop && layers.length > 1) {
    const cover = layers.at(-1).items.filter(it => !it.noStack).map(footprint);
    const covered = coverage(layers[0].items.map(footprint), cover);
    if (covered < FLAT_TOP_COVERAGE - EPS) {
      flatTopShortfall = FLAT_TOP_COVERAGE - covered;
      issues.push({ type: 'flatTop', coverage: covered });
    }
  }

  const placed = {};
  let usedVolume = 0, padVolume = 0;
  for (const layer of layers) {
    usedVolume += layer.useful;
    padVolume += layer.pad;
    for (const it of layer.items) placed[it.key] = (placed[it.key] || 0) + it.stack;
  }
  const unplaced = groups
    .map(g => ({ key: g.key, kind: g.kind, name: g.name, count: g.total - (placed[g.key] || 0) }))
    .filter(u => u.count > 0);
  const left = new Set(unplaced.map(u => u.key));
  const dropped = new Map([...failed].filter(([, f]) => left.has(f.key) || contested.has(f.key)).map(([id, f]) => [id, f.reason]));
  const itemsOut = unplaced.some(u => u.kind === 'item');
  const lifted = [...refused].filter(([, key]) => itemsOut || left.has(key)).map(([id]) => id);
  return {
    plan: {
      space: { l: length, w: width, h: maxHeight },
      strategy, layers, height: z, usedVolume, padVolume, placed, unplaced, issues, flatTopShortfall,
    },
    dropped,
    lifted,
  };
}

function shortfall(plan) {
  let items = 0, units = 0;
  for (const u of plan.unplaced) {
    units += u.count;
    if (u.kind === 'item') items += u.count;
  }
  return [items, plan.issues.length, Math.round(plan.flatTopShortfall * 1e9), units];
}

const fewer = (a, b) => {
  const i = a.findIndex((v, k) => v !== b[k]);
  return i >= 0 && a[i] < b[i];
};

export function packLoad(setup, boxCounts, strategy = 'dense') {
  const skipped = new Map(), trusted = new Set();
  let run = pack(setup, boxCounts, strategy, skipped, trusted);
  let best = run.plan;
  while (run.dropped.size || run.lifted.length) {
    for (const [id, reason] of run.dropped) skipped.set(id, reason);
    for (const id of run.lifted) trusted.add(id);
    run = pack(setup, boxCounts, strategy, skipped, trusted);
    if (fewer(shortfall(run.plan), shortfall(best))) best = run.plan;
  }
  return best;
}
