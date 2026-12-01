export const EPS = 1e-6;

const compare = (a, b) => (Math.abs(a - b) <= EPS ? 0 : a - b);

const PERMUTATIONS = [[0, 1, 2], [1, 0, 2], [0, 2, 1], [2, 0, 1], [1, 2, 0], [2, 1, 0]];

export function orientations({ l, w, h, upright, align }) {
  const sides = [l, w, h];
  const seen = new Set();
  const unique = [];
  for (const p of PERMUTATIONS) {
    if (upright && p[2] !== 2) continue;
    if (align === 'along' && p[0] !== 0) continue;
    if (align === 'across' && p[1] !== 0) continue;
    const [a, b, c] = p.map(i => sides[i]);
    const key = `${a}x${b}x${c}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ l: a, w: b, h: c });
  }
  return unique;
}

const area = rect => rect.l * rect.w;

export function overlapArea(a, b) {
  const dx = Math.min(a.x + a.l, b.x + b.l) - Math.max(a.x, b.x);
  const dy = Math.min(a.y + a.w, b.y + b.w) - Math.max(a.y, b.y);
  return dx > 0 && dy > 0 ? dx * dy : 0;
}

export function contains(outer, inner) {
  return inner.x >= outer.x - EPS && inner.y >= outer.y - EPS
    && inner.x + inner.l <= outer.x + outer.l + EPS && inner.y + inner.w <= outer.y + outer.w + EPS;
}

function intersects(a, b) {
  return a.x < b.x + b.l - EPS && b.x < a.x + a.l - EPS && a.y < b.y + b.w - EPS && b.y < a.y + a.w - EPS;
}

export function supportRatio(rect, supports) {
  let covered = 0;
  for (const support of supports) covered += overlapArea(rect, support);
  return covered / area(rect);
}

export function coverage(base, cover) {
  const total = base.reduce((sum, rect) => sum + area(rect), 0);
  if (total <= 0) return 1;
  let covered = 0;
  for (const b of base) for (const c of cover) covered += overlapArea(b, c);
  return Math.min(1, covered / total);
}

export function alignedPositions(rects, l, w) {
  const positions = [];
  for (const r of rects) {
    for (const x of [r.x, r.x + r.l - l]) for (const y of [r.y, r.y + r.w - w]) positions.push([x, y]);
  }
  return positions;
}

function fitIn(free, l, w) {
  if (l > free.l + EPS || w > free.w + EPS) return null;
  const dl = free.l - l, dw = free.w - w;
  return { free, short: Math.min(dl, dw), long: Math.max(dl, dw) };
}

function compareFits(a, b) {
  return compare(a.short, b.short) || compare(a.long, b.long) || compare(a.free.y, b.free.y) || a.free.x - b.free.x;
}

function covered(rects, i) {
  const a = rects[i];
  for (let j = 0; j < rects.length; j++) if (j !== i && contains(rects[j], a) && (!contains(a, rects[j]) || j < i)) return true;
  return false;
}

function corners(free, l, w) {
  const right = free.x + free.l - l, back = free.y + free.w - w;
  const list = [[free.x, free.y]];
  if (right > free.x + EPS) list.push([right, free.y]);
  if (back > free.y + EPS) list.push([free.x, back]);
  if (right > free.x + EPS && back > free.y + EPS) list.push([right, back]);
  return list;
}

function atCorner(fit, l, w, accept) {
  for (const [x, y] of corners(fit.free, l, w)) {
    const rect = { x, y, l, w };
    if (accept(rect)) return { ...rect, fit: fit.short };
  }
  return null;
}

export class FreeSpace {
  constructor(length, width) {
    this.length = length;
    this.width = width;
    this.rects = [{ x: 0, y: 0, l: length, w: width }];
  }

  inside(rect) {
    return rect.x >= -EPS && rect.y >= -EPS && rect.x + rect.l <= this.length + EPS && rect.y + rect.w <= this.width + EPS;
  }

  fits(rect) {
    return this.rects.some(free => contains(free, rect));
  }

  find(l, w, accept) {
    let best = null;
    for (const free of this.rects) {
      const fit = fitIn(free, l, w);
      if (fit && (!best || compareFits(fit, best) < 0)) best = fit;
    }
    if (!best || !accept) return best && { x: best.free.x, y: best.free.y, l, w, fit: best.short };
    const first = atCorner(best, l, w, accept);
    if (first) return first;
    const rest = this.rects.filter(free => free !== best.free).map(free => fitIn(free, l, w)).filter(Boolean).sort(compareFits);
    for (const fit of rest) {
      const rect = atCorner(fit, l, w, accept);
      if (rect) return rect;
    }
    return null;
  }

  findAnchored(l, w, anchors, accept) {
    let best = null;
    for (const [x, y] of anchors) {
      const rect = { x, y, l, w };
      if (!this.inside(rect) || !this.fits(rect) || !accept(rect)) continue;
      if (!best || compare(y, best.y) < 0 || (compare(y, best.y) === 0 && x < best.x)) best = rect;
    }
    return best && { ...best, fit: Infinity };
  }

  findAt(x, y, l, w, accept = () => true) {
    if (x === null && y === null) return this.find(l, w, accept);
    if (x !== null && y !== null) {
      const rect = { x, y, l, w };
      return this.fits(rect) && accept(rect) ? rect : null;
    }
    let best = null;
    for (const free of this.rects) {
      const spans = x !== null
        ? x >= free.x - EPS && x + l <= free.x + free.l + EPS && w <= free.w + EPS
        : y >= free.y - EPS && y + w <= free.y + free.w + EPS && l <= free.l + EPS;
      if (!spans) continue;
      const options = x !== null ? [free.y, free.y + free.w - w] : [free.x, free.x + free.l - l];
      for (const value of options) {
        const rect = x !== null ? { x, y: value, l, w } : { x: value, y, l, w };
        if (accept(rect) && (!best || value < (x !== null ? best.y : best.x))) best = rect;
      }
    }
    return best;
  }

  place(rect) {
    const next = [], split = [];
    for (const free of this.rects) {
      if (!intersects(rect, free)) { next.push(free); continue; }
      const start = next.length;
      if (rect.x > free.x + EPS) next.push({ x: free.x, y: free.y, l: rect.x - free.x, w: free.w });
      if (rect.x + rect.l < free.x + free.l - EPS) next.push({ x: rect.x + rect.l, y: free.y, l: free.x + free.l - rect.x - rect.l, w: free.w });
      if (rect.y > free.y + EPS) next.push({ x: free.x, y: free.y, l: free.l, w: rect.y - free.y });
      if (rect.y + rect.w < free.y + free.w - EPS) next.push({ x: free.x, y: rect.y + rect.w, l: free.l, w: free.y + free.w - rect.y - rect.w });
      for (let i = start; i < next.length; i++) split[i] = true;
    }
    this.rects = next.filter((_, i) => !split[i] || !covered(next, i));
  }
}
