import { round } from './units.js';

const PALETTE = ['#f4a259', '#e9c46a', '#8ab17d', '#7fb7be', '#c08497', '#4c6ef5', '#7048e8', '#1098ad', '#e8590c', '#d6336c', '#2f9e44', '#f08c00', '#5c7cfa', '#a9e34b'];
const PRIORITY_IDS = ['boxes', 'waste', 'types', 'padding'];
const EFFORTS = ['fast', 'normal', 'thorough'];
const GOAL_KINDS = ['volume', 'count', 'box', 'fill'];
const ALIGNS = ['any', 'along', 'across'];
const DEFAULT_SUPPORT = 0.8;
const LONG_SPACE_RATIO = 2.2;

export const MAX_LENGTH = 100000;
export const MAX_QUANTITY = 5000;

const DEFAULT_WEIGHTS = { boxes: 8, waste: 4, types: 2, padding: 1 };
const LEGACY_DEFAULT_ORDER = 'waste,boxes,types,padding';

export const SPACE_PRESETS = [
  { id: 'eur', group: 'Pallets', name: 'EUR pallet', l: 120, w: 80, h: 180, base: 14.4 },
  { id: 'half', group: 'Pallets', name: 'Half pallet', l: 80, w: 60, h: 180, base: 14.4 },
  { id: 'industrial', group: 'Pallets', name: 'Industrial pallet', l: 120, w: 100, h: 180, base: 14.4 },
  { id: 'us', group: 'Pallets', name: 'US pallet', l: 121.92, w: 101.6, h: 152.4, base: 13.97 },
  { id: 'c20', group: 'Containers', name: '20 ft container', l: 589, w: 235, h: 239, base: 0 },
  { id: 'c40', group: 'Containers', name: '40 ft container', l: 1203, w: 235, h: 239, base: 0 },
  { id: 'c40hc', group: 'Containers', name: '40 ft high cube', l: 1203, w: 235, h: 269, base: 0 },
  { id: 'van', group: 'Vehicles', name: 'Large van', l: 430, w: 178, h: 194, base: 0 },
];

const same = (a, b) => Math.abs(a - b) < 0.01;

export function matchPreset(space) {
  const footprint = SPACE_PRESETS.filter(p => same(p.l, space.l) && same(p.w, space.w) && same(p.base, space.base));
  return footprint.find(p => same(p.h, space.h)) || footprint[0] || null;
}

export function presetSpace(id) {
  const { l, w, h, base } = SPACE_PRESETS.find(p => p.id === id) || SPACE_PRESETS[0];
  return { l, w, h, base };
}

export const itemKey = id => 'i:' + id;
export const boxKey = id => 'b:' + id;
export const volumeLiters = ({ l, w, h }) => (l * w * h) / 1000;
export const hasSize = o => [o.l, o.w, o.h].every(v => Number.isFinite(+v) && +v > 0);
export const isLongSpace = space => space.l / space.w > LONG_SPACE_RATIO;

export function newId() {
  return Math.random().toString(36).slice(2, 8);
}

function item(id, name, l, w, h, color, extra = {}) {
  return { id, name, l, w, h, qty: 1, on: true, upright: false, align: 'any', noStack: false, color, ...extra };
}

function box(id, name, l, w, h, color, extra = {}) {
  return { id, name, l, w, h, on: true, upright: false, align: 'any', min: null, max: null, color, ...extra };
}

function defaultPriorities() {
  return { mode: 'strict', order: PRIORITY_IDS.map(id => ({ id, on: true, weight: DEFAULT_WEIGHTS[id] })) };
}

function blankSetup(patch) {
  return {
    version: 2,
    units: 'cm',
    space: presetSpace('eur'),
    items: [],
    boxes: [],
    goal: { kind: 'volume', amount: 0, box: null },
    rules: { stable: true, support: DEFAULT_SUPPORT, flatTop: false, biggerBelow: true },
    pins: [],
    priorities: defaultPriorities(),
    effort: 'normal',
    ...patch,
  };
}

export const EXAMPLES = [
  {
    id: 'moving',
    name: 'Moving pallet',
    build: () => blankSetup({
      items: [
        item('screen', 'Screen', 100, 50, 21, '#4c6ef5'),
        item('luggage', 'Luggage', 60, 40, 25, '#7048e8'),
        item('bike', 'Bike', 120, 80, 25, '#1098ad'),
        item('vacuum', 'Vacuum cleaner', 75, 20, 15, '#e8590c'),
      ],
      boxes: [
        box('std', 'Standard', 60, 35, 35, '#f4a259'),
        box('compact', 'Compact', 60, 30, 30, '#e9c46a'),
        box('obiL', 'OBI Large', 80, 60, 50, '#8ab17d'),
        box('obiM', 'OBI Medium', 60, 40, 40, '#7fb7be'),
        box('small', 'Small', 23, 22, 13, '#c08497'),
      ],
      goal: { kind: 'box', amount: 6, box: 'std' },
      pins: [{ id: 'p1', item: itemKey('bike'), layer: 'bottom', x: null, y: null, rotate: false }],
    }),
  },
  {
    id: 'cartons',
    name: 'Fill a pallet with cartons',
    build: () => blankSetup({
      boxes: [box('carton', 'Carton', 40, 30, 25, '#f4a259')],
      goal: { kind: 'fill', amount: 0, box: null },
    }),
  },
  {
    id: 'container',
    name: 'Household move in a container',
    build: () => blankSetup({
      space: presetSpace('c20'),
      items: [
        item('sofa', 'Sofa', 210, 90, 85, '#4c6ef5'),
        item('fridge', 'Fridge', 70, 70, 180, '#1098ad', { upright: true }),
        item('washer', 'Washing machine', 60, 60, 85, '#7048e8', { upright: true }),
        item('mattress', 'Mattress', 200, 160, 25, '#d6336c'),
        item('wardrobe', 'Wardrobe', 100, 60, 200, '#e8590c', { upright: true }),
        item('table', 'Table', 160, 90, 75, '#2f9e44'),
        item('chair', 'Chair', 45, 50, 90, '#f08c00', { qty: 4 }),
      ],
      boxes: [
        box('moving', 'Moving box', 60, 40, 40, '#f4a259'),
        box('books', 'Book box', 40, 30, 30, '#e9c46a'),
      ],
      goal: { kind: 'volume', amount: 1500, box: null },
    }),
  },
];

export const defaultSetup = () => EXAMPLES[0].build();

export function exampleSetup(id) {
  return (EXAMPLES.find(e => e.id === id) || EXAMPLES[0]).build();
}

export function nextColor(setup) {
  const used = new Set([...setup.items, ...setup.boxes].map(x => x.color));
  return PALETTE.find(c => !used.has(c)) || PALETTE[(setup.items.length + setup.boxes.length) % PALETTE.length];
}

export function newItem(setup) {
  return item(newId(), `Item ${setup.items.length + 1}`, 50, 40, 30, nextColor(setup));
}

export function newBox(setup) {
  return box(newId(), `Box ${setup.boxes.length + 1}`, 40, 30, 30, nextColor(setup));
}

export function findByKey(setup, key) {
  if (typeof key !== 'string') return null;
  if (key.startsWith('i:')) return setup.items.find(x => itemKey(x.id) === key) || null;
  if (key.startsWith('b:')) return setup.boxes.find(x => boxKey(x.id) === key) || null;
  return null;
}

export function colorOf(setup, key) {
  return findByKey(setup, key)?.color || '#adb5bd';
}

export function retargetGoal(setup, target, current = null) {
  const { goal } = setup;
  const goalBox = setup.boxes.find(b => b.id === goal.box);
  const liters = goal.kind === 'volume' ? goal.amount
    : goal.kind === 'box' && goalBox ? goal.amount * volumeLiters(goalBox) : current?.liters ?? 0;
  const count = goal.kind === 'count' ? goal.amount : current?.boxes ?? 0;
  if (target === 'fill') return { kind: 'fill', amount: 0, box: null };
  if (target === 'count') return { kind: 'count', amount: Math.max(1, count), box: null };
  if (target === 'volume') return { kind: 'volume', amount: round(liters, 1), box: null };
  const box = setup.boxes.find(b => `box:${b.id}` === target);
  if (!box) return { ...goal };
  const amount = goal.kind === 'count' || liters <= 0 ? count : Math.ceil(liters / volumeLiters(box) - 1e-9);
  return { kind: 'box', amount: Math.max(1, amount), box: box.id };
}

const number = (value, fallback, min = 0, max = Infinity) => (value !== null && value !== '' && Number.isFinite(+value) && +value >= min && +value <= max ? +value : fallback);
const optional = value => (value === null || value === undefined || value === '' || !Number.isFinite(+value) ? null : +value);
const optionalCount = value => (optional(value) === null || +value < 0 ? null : Math.min(MAX_QUANTITY, Math.round(+value)));
const length = (value, fallback) => number(value, fallback, 0.1, MAX_LENGTH);
const colorOr = (value, index) => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : PALETTE[index % PALETTE.length]);
const listOr = (value, fallback) => (Array.isArray(value) ? value : fallback);
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

function uniqueIds(list, prefix) {
  const seen = new Set();
  return list.map((x, i) => {
    let id = String(x.id || prefix + i);
    while (seen.has(id)) id = `${id}_${i}`;
    seen.add(id);
    return { ...x, id };
  });
}

function pinLayer(value) {
  if (value === 'top' || value === 'bottom') return value;
  const n = Math.max(1, Math.round(+value || 1));
  return n === 1 ? 'bottom' : n;
}

const isLegacy = raw => ['pallet', 'objects', 'capacity', 'objectives'].some(k => k in raw);

function migrateLegacy(v1) {
  const pins = listOr(v1.pins, []);
  const capacity = v1.capacity || {};
  const unit = String(capacity.unit || '');
  const order = listOr(v1.objectives?.order, []);
  const untouchedOrder = v1.objectives?.mode !== 'weighted'
    && order.map(o => o.id).join(',') === LEGACY_DEFAULT_ORDER && order.every(o => o.on !== false);
  return {
    version: 2,
    space: v1.pallet && { l: v1.pallet.l, w: v1.pallet.w, h: v1.pallet.maxH, base: v1.pallet.deck },
    items: Array.isArray(v1.objects) ? v1.objects.map(o => ({ ...o, upright: o.orient === 'upright' })) : undefined,
    boxes: Array.isArray(v1.boxes) ? v1.boxes.map(b => ({ ...b, upright: b.orient === 'upright' })) : undefined,
    goal: v1.capacity && (unit === 'count'
      ? { kind: 'count', amount: capacity.value }
      : unit.startsWith('type:') ? { kind: 'box', amount: capacity.value, box: unit.slice(5) } : { kind: 'volume', amount: capacity.value }),
    rules: { stable: v1.stable !== false, support: DEFAULT_SUPPORT, flatTop: pins.some(p => p.type === 'stackable') },
    pins: pins.filter(p => p.type !== 'stackable').map(p => ({ ...p, item: String(p.item || '').replace(/^o:/, 'i:'), rotate: !!p.rot })),
    priorities: v1.objectives && !untouchedOrder
      ? { mode: v1.objectives.mode === 'weighted' ? 'weighted' : 'strict', order: order.map(o => ({ id: o.id, on: o.on, weight: o.w })) }
      : undefined,
    effort: v1.searchMs === undefined ? undefined : v1.searchMs <= 1000 ? 'fast' : v1.searchMs >= 4000 ? 'thorough' : 'normal',
  };
}

export function normalizeSetup(raw) {
  const fallback = defaultSetup();
  if (!raw || typeof raw !== 'object') return fallback;
  const source = isLegacy(raw) ? migrateLegacy(raw) : raw;
  const space = source.space || {};
  const items = uniqueIds(listOr(source.items, fallback.items).map((o, i) => ({
    id: o.id,
    name: String(o.name ?? 'Item'),
    l: length(o.l, 50), w: length(o.w, 40), h: length(o.h, 30),
    qty: Math.round(number(o.qty, 1, 0, MAX_QUANTITY)),
    on: o.on !== false,
    upright: !!o.upright,
    align: ALIGNS.includes(o.align) ? o.align : 'any',
    noStack: !!o.noStack,
    color: colorOr(o.color, i + 5),
  })), 'i');
  const boxes = uniqueIds(listOr(source.boxes, fallback.boxes).map((b, i) => ({
    id: b.id,
    name: String(b.name ?? 'Box'),
    l: length(b.l, 40), w: length(b.w, 30), h: length(b.h, 30),
    on: b.on !== false,
    upright: !!b.upright,
    align: ALIGNS.includes(b.align) ? b.align : 'any',
    min: optionalCount(b.min),
    max: optionalCount(b.max),
    color: colorOr(b.color, i),
  })), 'b');
  const goal = source.goal || fallback.goal;
  let kind = GOAL_KINDS.includes(goal.kind) ? goal.kind : 'volume';
  const goalBox = kind === 'box' && boxes.some(b => b.id === goal.box) ? goal.box : null;
  if (kind === 'box' && !goalBox) kind = 'count';
  const rules = source.rules || {};
  const given = listOr(source.priorities?.order, []);
  const order = [];
  for (const o of given) {
    if (o && PRIORITY_IDS.includes(o.id) && !order.some(x => x.id === o.id)) order.push({ id: o.id, on: o.on !== false, weight: number(o.weight, 1, 0) });
  }
  for (const o of fallback.priorities.order) if (!order.some(x => x.id === o.id)) order.push({ ...o });
  return {
    version: 2,
    units: source.units === 'in' ? 'in' : 'cm',
    space: {
      l: number(space.l, fallback.space.l, 1, MAX_LENGTH),
      w: number(space.w, fallback.space.w, 1, MAX_LENGTH),
      h: number(space.h, fallback.space.h, 1, MAX_LENGTH),
      base: number(space.base, fallback.space.base, 0, MAX_LENGTH),
    },
    items,
    boxes,
    goal: { kind, amount: number(goal.amount, 0, 0), box: goalBox },
    rules: {
      stable: rules.stable !== false,
      support: clamp(number(rules.support, DEFAULT_SUPPORT, 0), 0.5, 1),
      flatTop: !!rules.flatTop,
      biggerBelow: rules.biggerBelow !== false,
    },
    pins: uniqueIds(listOr(source.pins, []).map(p => ({
      id: p.id,
      item: String(p.item || ''),
      layer: pinLayer(p.layer),
      x: optional(p.x),
      y: optional(p.y),
      rotate: !!p.rotate,
    })), 'p'),
    priorities: { mode: source.priorities?.mode === 'weighted' ? 'weighted' : 'strict', order },
    effort: EFFORTS.includes(source.effort) ? source.effort : 'normal',
  };
}
