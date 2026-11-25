import { colorOf } from './model.js';
import { theme } from './canvas.js';
import { faces, tracePolygon, roundRect } from './projection.js';

const CELL = 4;
const PILL_HEIGHT = 18;
const MAX_LABELS = 40;
const remembered = new WeakMap();
let scratch = null;

function occupancy(order, cam, T, width, height, notes) {
  const gw = Math.max(1, Math.ceil(width / CELL)), gh = Math.max(1, Math.ceil(height / CELL));
  scratch ??= document.createElement('canvas');
  if (scratch.width !== gw) scratch.width = gw;
  if (scratch.height !== gh) scratch.height = gh;
  const g = scratch.getContext('2d', { willReadFrequently: true });
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, gw, gh);
  g.setTransform(1 / CELL, 0, 0, 1 / CELL, 0, 0);
  g.fillStyle = '#000';
  for (const box of order) {
    for (const face of faces(box.c, cam.d, false)) {
      tracePolygon(g, face.p.map(T));
      g.fill();
    }
  }
  for (const r of notes) g.fillRect(r.x, r.y, r.w, r.h);
  const pixels = g.getImageData(0, 0, gw, gh).data;
  const cell = new Float64Array(gw * gh);
  for (let i = 0; i < cell.length; i++) cell[i] = (4 * pixels[i * 4 + 3]) / 255;
  return { gw, gh, cell, sat: new Float64Array((gw + 1) * (gh + 1)) };
}

function buildSums(grid) {
  const { gw, gh, cell, sat } = grid, k = gw + 1;
  for (let y = 0; y < gh; y++) {
    let row = 0;
    for (let x = 0; x < gw; x++) {
      row += cell[y * gw + x];
      sat[(y + 1) * k + x + 1] = sat[y * k + x + 1] + row;
    }
  }
}

function cellRange(grid, x, y, w, h) {
  return [
    Math.max(0, Math.floor(x / CELL)), Math.max(0, Math.floor(y / CELL)),
    Math.min(grid.gw, Math.ceil((x + w) / CELL)), Math.min(grid.gh, Math.ceil((y + h) / CELL)),
  ];
}

function areaCost(grid, x, y, w, h) {
  const [x0, y0, x1, y1] = cellRange(grid, x, y, w, h), k = grid.gw + 1, s = grid.sat;
  if (x1 <= x0 || y1 <= y0) return 0;
  return (s[y1 * k + x1] - s[y0 * k + x1] - s[y1 * k + x0] + s[y0 * k + x0]) * CELL * CELL;
}

function markTaken(grid, r, weight) {
  const [x0, y0, x1, y1] = cellRange(grid, r.x - 3, r.y - 3, r.w + 6, r.h + 6);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) grid.cell[y * grid.gw + x] += weight;
  buildSums(grid);
}

function segmentHitsRect(x0, y0, x1, y1, r) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - r.x], [dx, r.x + r.w - x0], [-dy, y0 - r.y], [dy, r.y + r.h - y0]]) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return t1 - t0 > 1e-6;
}

function segmentsCross(a, b, c, d) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
}

function groupByLayer(list) {
  const groups = new Map();
  for (const label of list) {
    const key = `${label.it.key}|${label.layer}`;
    const group = groups.get(key);
    if (group) {
      group.units += label.it.stack;
      group.volume += label.volume;
    } else {
      groups.set(key, { ...label, units: label.it.stack });
    }
  }
  return [...groups.values()].map(g => ({ ...g, text: g.units > 1 ? `${g.it.name} ×${g.units}` : g.it.name }));
}

function collect(plan, setup, view, T, gap) {
  let list = [];
  plan.layers.forEach((layer, li) => {
    for (const it of layer.items) {
      if (view.labels === 'items' && it.kind !== 'item') continue;
      const anchor = T([it.x + it.l / 2, it.y + it.w / 2, layer.z + li * gap + (it.stack * it.h) / 2]);
      list.push({
        it, anchor, layer: li,
        text: it.name + (it.stack > 1 ? ` ×${it.stack}` : ''),
        color: colorOf(setup, it.key),
        dim: view.highlight >= 0 && li !== view.highlight,
        volume: it.l * it.w * it.h * it.stack,
      });
    }
  });
  if (list.length > MAX_LABELS) list = groupByLayer(list);
  list.sort((p, q) => (p.dim - q.dim) || (p.it.kind === q.it.kind ? q.volume - p.volume : p.it.kind === 'item' ? -1 : 1));
  return list.slice(0, MAX_LABELS);
}

function place(labels, g, grid, width, height) {
  const placed = [];
  const spacing = labels.length > 20 ? 8 : 6;
  for (const label of labels) {
    const w = g.measureText(label.text).width + 24, [ax, ay] = label.anchor, prev = remembered.get(label.it);
    const maxX = Math.max(2, width - w - 2), maxY = Math.max(2, height - PILL_HEIGHT - 2);
    const candidates = [];
    if (prev) candidates.push(ax + prev[0], ay + prev[1]);
    candidates.push(ax - w / 2, ay - PILL_HEIGHT / 2);
    for (let y = 2; y <= maxY; y += spacing) for (let x = 2; x <= maxX; x += spacing) candidates.push(x, y);
    const n = candidates.length / 2, cheap = new Float64Array(n);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const x = (candidates[2 * i] = Math.min(Math.max(2, candidates[2 * i]), maxX));
      const y = (candidates[2 * i + 1] = Math.min(Math.max(2, candidates[2 * i + 1]), maxY));
      const nx = Math.min(Math.max(ax, x), x + w), ny = Math.min(Math.max(ay, y), y + PILL_HEIGHT);
      cheap[i] = 2 * Math.hypot(nx - ax, ny - ay)
        + (prev ? Math.hypot(x - ax - prev[0], y - ay - prev[1]) : 0)
        + areaCost(grid, x - 3, y - 3, w + 6, PILL_HEIGHT + 6);
      if (cheap[i] < cheap[low]) low = i;
    }
    let best = null;
    const evaluate = i => {
      const x = candidates[2 * i], y = candidates[2 * i + 1], rect = { x, y, w, h: PILL_HEIGHT };
      const nx = Math.min(Math.max(ax, x), x + w), ny = Math.min(Math.max(ay, y), y + PILL_HEIGHT);
      let cost = cheap[i];
      for (const p of placed) {
        if (best && cost >= best.cost) return;
        if (segmentHitsRect(ax, ay, nx, ny, p)) cost += 3000;
        if (segmentHitsRect(p.label.anchor[0], p.label.anchor[1], p.nx, p.ny, rect)) cost += 3000;
        if (segmentsCross([ax, ay], [nx, ny], p.label.anchor, [p.nx, p.ny])) cost += 600;
      }
      if (!best || cost < best.cost) best = { x, y, nx, ny, cost };
    };
    evaluate(low);
    let budget = 600, from = cheap[low];
    for (const band of [300, 1500, 6000, Infinity]) {
      const to = cheap[low] + band;
      for (let i = 0; i < n && budget > 0; i++) {
        if (i !== low && cheap[i] >= from && cheap[i] < to && cheap[i] < best.cost) {
          budget--;
          evaluate(i);
        }
      }
      from = to;
      if (budget <= 0 || best.cost < to) break;
    }
    const rect = { x: best.x, y: best.y, w, h: PILL_HEIGHT, nx: best.nx, ny: best.ny, label };
    remembered.set(label.it, [rect.x - ax, rect.y - ay]);
    placed.push(rect);
    markTaken(grid, rect, 60);
  }
  return placed;
}

export function drawLabels(g, { plan, setup, view, T, width, height, order, cam, notes, gap }) {
  if (view.labels === 'none') return;
  const t = theme();
  const labels = collect(plan, setup, view, T, gap);
  if (!labels.length) return;
  g.font = `600 11px ${t.font}`;
  const grid = occupancy(order, cam, T, width, height, notes);
  buildSums(grid);
  const placed = place(labels, g, grid, width, height);

  g.lineWidth = 1;
  for (const p of placed) {
    const [ax, ay] = p.label.anchor;
    if (Math.hypot(p.nx - ax, p.ny - ay) < 3) continue;
    g.globalAlpha = p.label.dim ? 0.3 : 1;
    g.strokeStyle = t.lead;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(p.nx, p.ny); g.stroke();
    g.fillStyle = t.ink;
    g.beginPath(); g.arc(ax, ay, 2.6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = t.panel;
    g.stroke();
  }
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  for (const p of placed) {
    const { color, text, it, dim } = p.label;
    g.globalAlpha = dim ? 0.35 : 1;
    roundRect(g, p.x, p.y, p.w, p.h, 9);
    g.fillStyle = t.bubble;
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = it.kind === 'item' ? 2 : 1.2;
    g.stroke();
    g.fillStyle = color;
    g.beginPath(); g.arc(p.x + 9, p.y + p.h / 2, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = t.ink;
    g.fillText(text, p.x + 17, p.y + p.h / 2 + 0.5);
  }
  g.globalAlpha = 1;
}
