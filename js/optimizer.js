import { packLoad } from './packer.js';
import { volumeLiters, boxKey, hasSize } from './model.js';

const EFFORT_MS = { fast: 700, normal: 2000, thorough: 6000 };

const STRATEGIES = ['dense', 'bulk'];
const MAX_BOXES_PER_SIZE = 3000;
const MIN_TARGET_HEADROOM = 400;
const ALTERNATIVES = 8;
const MIN_MIX_CHANGE = 0.25;
const PROGRESS_MS = 150;
const STEP = { waste: 0.01, padding: 0.005, boxes: 1, types: 1 };

const now = () => performance.now();

export function requirement(setup) {
  const { kind, amount, box } = setup.goal;
  const value = Math.max(0, +amount || 0);
  if (kind === 'fill') return { liters: 0, count: 0, fill: true };
  if (kind === 'count') return { liters: 0, count: Math.ceil(value - 1e-9), fill: false };
  if (kind === 'volume') return { liters: value, count: 0, fill: false };
  const target = setup.boxes.find(b => b.id === box);
  return { liters: target ? value * volumeLiters(target) : 0, count: 0, fill: false };
}

export function metrics(setup, plan, req = requirement(setup)) {
  const total = plan.space.l * plan.space.w * plan.height;
  let boxes = 0, types = 0, liters = 0, itemsUnplaced = 0;
  for (const b of setup.boxes) {
    const n = plan.placed[boxKey(b.id)] || 0;
    if (!n) continue;
    boxes += n;
    types++;
    liters += n * volumeLiters(b);
  }
  for (const u of plan.unplaced) if (u.kind === 'item') itemsUnplaced += u.count;
  const deficit = req.liters > 0 ? Math.max(0, req.liters - liters) / req.liters
    : req.count > 0 ? Math.max(0, req.count - boxes) / req.count : 0;
  const issues = plan.issues.length;
  return {
    waste: total > 0 ? Math.max(0, 1 - plan.usedVolume / total) : 0,
    padding: total > 0 ? plan.padVolume / total : 0,
    boxes, types, liters, deficit, itemsUnplaced, issues,
    flatTopShortfall: plan.flatTopShortfall,
    height: plan.height,
    feasible: !itemsUnplaced && deficit < 1e-9 && !issues,
  };
}

function rankingContext(setup, req = requirement(setup)) {
  const types = setup.boxes.filter(b => b.on && hasSize(b));
  const largest = types.reduce((m, b) => Math.max(m, volumeLiters(b)), 0);
  const fewest = req.count || (largest ? Math.ceil(req.liters / largest) : 0);
  return { req, typeCount: types.length, boxesRef: Math.max(4, 2 * fewest) };
}

function objectiveValue(context, m, id) {
  if (id === 'waste') return m.waste;
  if (id === 'padding') return m.padding;
  if (id === 'boxes') return m.boxes / context.boxesRef;
  return m.types / Math.max(1, context.typeCount);
}

function weightedScore(order, context, m) {
  return order.reduce((sum, o) => sum + (o.on ? (+o.weight || 0) * objectiveValue(context, m, o.id) : 0), 0);
}

function compareHardChecks(a, b) {
  if (a.itemsUnplaced !== b.itemsUnplaced) return a.itemsUnplaced - b.itemsUnplaced;
  if (a.issues !== b.issues) return a.issues - b.issues;
  if (Math.abs(a.flatTopShortfall - b.flatTopShortfall) > 1e-9) return a.flatTopShortfall - b.flatTopShortfall;
  if (Math.abs(a.deficit - b.deficit) > 1e-9) return a.deficit - b.deficit;
  return 0;
}

function compareMetrics(setup, context, a, b) {
  const hard = compareHardChecks(a, b);
  if (hard) return hard;
  if (context.req.fill && Math.abs(a.liters - b.liters) > 1e-6) return b.liters - a.liters;
  const { mode, order } = setup.priorities;
  if (mode === 'weighted') {
    const diff = weightedScore(order, context, a) - weightedScore(order, context, b);
    if (Math.abs(diff) > 1e-9) return diff;
  } else {
    for (const o of order) {
      if (!o.on) continue;
      const diff = Math.round(a[o.id] / STEP[o.id]) - Math.round(b[o.id] / STEP[o.id]);
      if (diff) return diff;
    }
  }
  return (a.waste - b.waste) || (a.boxes - b.boxes) || (a.padding - b.padding) || (a.height - b.height);
}

function pinnedBoxCounts(setup) {
  const counts = {};
  for (const pin of setup.pins) {
    if (pin.item.startsWith('b:')) counts[pin.item.slice(2)] = (counts[pin.item.slice(2)] || 0) + 1;
  }
  return counts;
}

export function optimize(setup, { budgetMs, onProgress } = {}) {
  const started = now();
  const budget = Math.max(100, budgetMs ?? EFFORT_MS[setup.effort] ?? EFFORT_MS.normal);
  const req = requirement(setup);
  const context = rankingContext(setup, req);
  const types = setup.boxes.filter(b => b.on && hasSize(b));
  const spaceVolume = setup.space.l * setup.space.w * setup.space.h;
  const pinned = pinnedBoxCounts(setup);
  const needed = t => req.count || Math.ceil(req.liters / volumeLiters(t) - 1e-9);
  const capOf = t => (req.fill ? MAX_BOXES_PER_SIZE : Math.min(MAX_BOXES_PER_SIZE, Math.max(MIN_TARGET_HEADROOM, 2 * needed(t))));
  const lo = {}, hi = {};
  for (const t of types) {
    lo[t.id] = Math.max(Math.round(+t.min || 0), pinned[t.id] || 0);
    const fit = Math.min(capOf(t), Math.floor(spaceVolume / (t.l * t.w * t.h)));
    hi[t.id] = Math.max(lo[t.id], t.max == null ? fit : Math.round(+t.max));
  }
  const strategies = setup.rules.stable || setup.rules.flatTop ? [...STRATEGIES, 'cover', 'base'] : STRATEGIES;
  const rank = (a, b) => compareMetrics(setup, context, a.metrics, b.metrics);
  const keyOf = counts => types.map(t => counts[t.id] || 0).join(',');
  const clamp = counts => Object.fromEntries(types.map(t => [t.id, Math.min(hi[t.id], Math.max(lo[t.id], Math.round(counts[t.id] || 0)))]));
  const litersOf = counts => types.reduce((s, t) => s + (counts[t.id] || 0) * volumeLiters(t), 0);
  const countOf = counts => types.reduce((s, t) => s + (counts[t.id] || 0), 0);
  const cache = new Map(), results = [], frontier = [];
  let lastProgress = started;

  const evaluate = raw => {
    const counts = clamp(raw), key = keyOf(counts);
    if (cache.has(key)) return;
    let best = null;
    for (const strategy of strategies) {
      const plan = packLoad(setup, counts, strategy);
      const candidate = { counts, key, plan, metrics: metrics(setup, plan, req) };
      if (!best || rank(candidate, best) < 0) best = candidate;
    }
    best.placedCounts = Object.fromEntries(types.map(t => [t.id, best.plan.placed[boxKey(t.id)] || 0]));
    cache.set(key, best);
    results.push(best);
    frontier.push(best);
    if (onProgress && now() - lastProgress >= PROGRESS_MS) {
      lastProgress = now();
      onProgress({ evaluated: results.length, elapsed: lastProgress - started });
    }
  };

  function* targetMoves(c) {
    for (const t of types) for (const d of [1, -1, 3, -3]) yield { ...c, [t.id]: c[t.id] + d };
    for (const t of types) {
      if (c[t.id] <= lo[t.id]) continue;
      for (const u of types) {
        if (t === u) continue;
        const ratio = volumeLiters(t) / volumeLiters(u);
        const k = Math.max(1, Math.ceil(ratio - 1e-9));
        yield { ...c, [t.id]: c[t.id] - 1, [u.id]: c[u.id] + k };
        if (k > 1) yield { ...c, [t.id]: c[t.id] - 1, [u.id]: c[u.id] + 1 };
        yield { ...c, [t.id]: lo[t.id], [u.id]: c[u.id] + Math.ceil((c[t.id] - lo[t.id]) * ratio - 1e-9) };
      }
    }
  }

  function* fillMoves(c) {
    for (const t of types) {
      yield { ...c, [t.id]: hi[t.id] };
      for (const d of [-1, -3]) yield { ...c, [t.id]: c[t.id] + d };
      for (const u of types) if (u !== t) yield { ...c, [t.id]: c[t.id] - 1, [u.id]: hi[u.id] };
    }
  }

  const base = clamp({});
  const seeds = [base];
  if (req.fill) {
    for (const t of types) seeds.push({ ...base, [t.id]: hi[t.id] });
    if (types.length > 1) seeds.push(Object.fromEntries(types.map(t => [t.id, hi[t.id]])));
  } else {
    for (const t of types) {
      const seed = { ...base };
      if (req.liters > 0) seed[t.id] += Math.max(0, Math.ceil((req.liters - litersOf(base)) / volumeLiters(t) - 1e-9));
      else if (req.count > 0) seed[t.id] += Math.max(0, req.count - countOf(base));
      seeds.push(seed);
    }
    if (req.liters > 0 && types.length > 1) {
      const seed = { ...base };
      const bySize = types.slice().sort((a, b) => volumeLiters(b) - volumeLiters(a));
      for (const t of bySize) {
        while (litersOf(seed) + volumeLiters(t) <= req.liters + 1e-9 && seed[t.id] < hi[t.id]) seed[t.id]++;
      }
      const smallest = bySize.at(-1);
      while (litersOf(seed) < req.liters - 1e-9 && seed[smallest.id] < hi[smallest.id]) seed[smallest.id]++;
      seeds.push(seed);
    }
  }
  for (const seed of seeds) evaluate(seed);

  const moves = req.fill ? fillMoves : targetMoves;
  const timeUp = () => now() - started >= budget;
  const expand = node => {
    const index = frontier.indexOf(node);
    if (index < 0) return true;
    frontier[index] = frontier.at(-1);
    frontier.pop();
    for (const next of moves(node.placedCounts)) {
      if (timeUp()) return false;
      evaluate(next);
    }
    return true;
  };
  const seeded = results.slice().sort(rank);
  let searching = seeded.every(expand);
  while (searching && frontier.length && !timeUp()) {
    let pick = 0;
    for (let i = 1; i < frontier.length; i++) if (rank(frontier[i], frontier[pick]) < 0) pick = i;
    searching = expand(frontier[pick]);
  }

  results.sort(rank);
  const nested = (a, b) => types.every(t => a[t.id] <= b[t.id]) || types.every(t => a[t.id] >= b[t.id]);
  const sharesOf = counts => {
    const total = litersOf(counts);
    return types.map(t => (total > 0 ? (counts[t.id] * volumeLiters(t)) / total : 0));
  };
  const mixChange = (a, b) => {
    const x = sharesOf(a), y = sharesOf(b);
    return x.reduce((sum, share, i) => sum + Math.abs(share - y[i]), 0) / 2;
  };
  const alike = (a, b) => nested(a, b) || mixChange(a, b) < MIN_MIX_CHANGE - 1e-9;
  const alternatives = [];
  for (const r of results) {
    if (alternatives.length && compareHardChecks(r.metrics, alternatives[0].metrics)) continue;
    if (alternatives.some(a => alike(r.placedCounts, a.placedCounts))) continue;
    alternatives.push(r);
    if (alternatives.length >= ALTERNATIVES) break;
  }
  return { best: alternatives[0] || null, alternatives, evaluated: results.length, ms: now() - started, req };
}
