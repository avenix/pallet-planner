import { colorOf, isLongSpace } from './model.js';
import { formatDims, formatVolume, formatLength } from './units.js';
import { esc, showTip, hideTip } from './dom.js';
import { theme, sizeCanvas, shade, WOOD, WOOD_DARK } from './canvas.js';
import { camera, project, faces, tracePolygon, pointInPolygon, depthOrder } from './projection.js';
import { drawLabels } from './labels.js';

export const CAMERA_HOME = { yaw: -2.05, pitch: 0.55, zoom: 1 };
const PITCH_RANGE = [-0.2, 1.5707];
const ZOOM_RANGE = [0.3, 6];
const PLATE = 1.2;

const clamp = (value, [lo, hi]) => Math.min(hi, Math.max(lo, value));

function palletBoards(L, W, base) {
  const board = Math.min(2.2, base / 4), bw = W * 0.14, bl = L * 0.12, out = [];
  for (let k = 0; k < 5; k++) {
    const y = ((W - bw) * k) / 4;
    out.push({ c: [0, y, -board, L, y + bw, 0], color: WOOD, kind: 'pallet' });
  }
  for (let a = 0; a < 3; a++) {
    for (let b = 0; b < 3; b++) {
      const x = ((L - bl) * a) / 2, y = ((W - bw) * b) / 2;
      out.push({ c: [x, y, -base + board, x + bl, y + bw, -board], color: WOOD_DARK, kind: 'pallet' });
    }
  }
  for (let b = 0; b < 3; b++) {
    const y = ((W - bw) * b) / 2;
    out.push({ c: [0, y, -base, L, y + bw, -base + board], color: WOOD, kind: 'pallet' });
  }
  return out;
}

function sceneBoxes(app, plan, gap) {
  const { setup, view } = app;
  const L = plan.space.l, W = plan.space.w, base = setup.space.base;
  const boxes = base > 0 ? palletBoards(L, W, base) : [{ c: [0, 0, -PLATE, L, W, 0], color: '#c3c9d4', kind: 'pallet' }];
  plan.layers.forEach((layer, li) => {
    const lift = li * gap;
    for (const it of layer.items) {
      for (let s = 0; s < it.stack; s++) {
        const z0 = layer.z + lift + s * it.h;
        boxes.push({ c: [it.x, it.y, z0, it.x + it.l, it.y + it.w, z0 + it.h], color: colorOf(setup, it.key), kind: it.kind, layer: li, it, s });
      }
      if (view.padding && it.pad > 0.05) {
        const z0 = layer.z + lift + it.stack * it.h;
        boxes.push({ c: [it.x, it.y, z0, it.x + it.l, it.y + it.w, z0 + it.pad], kind: 'pad', layer: li });
      }
    }
  });
  return boxes;
}

function drawBox(g, box, cam, T, view) {
  const solid = box.kind === 'pallet';
  let alpha = solid ? 1 : view.opacity;
  if (view.highlight >= 0 && !solid && box.layer !== view.highlight) alpha *= 0.18;
  if (!solid && alpha < 0.999) {
    g.globalAlpha = Math.min(1, alpha * 0.7);
    g.strokeStyle = box.kind === 'pad' ? 'rgba(90, 100, 120, 0.5)' : shade(box.color, 0.55);
    g.lineWidth = 0.7;
    for (const face of faces(box.c, cam.d, true)) {
      tracePolygon(g, face.p.map(T));
      g.stroke();
    }
  }
  for (const face of faces(box.c, cam.d, false)) {
    tracePolygon(g, face.p.map(T));
    g.globalAlpha = alpha;
    if (box.kind === 'pad') {
      g.fillStyle = 'rgba(255, 255, 255, 0.55)';
      g.fill();
      g.setLineDash([3, 3]);
      g.strokeStyle = 'rgba(90, 100, 120, 0.7)';
      g.lineWidth = 0.8;
      g.stroke();
      g.setLineDash([]);
    } else {
      g.fillStyle = shade(box.color, face.f);
      g.fill();
      g.globalAlpha = Math.min(1, alpha + 0.35);
      g.strokeStyle = solid ? 'rgba(90, 60, 20, 0.45)' : 'rgba(25, 30, 40, 0.55)';
      g.lineWidth = 0.9;
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

function drawOutline(g, L, W, H, T, color) {
  const corners = [[0, 0], [L, 0], [L, W], [0, W]];
  g.strokeStyle = color;
  g.lineWidth = 1;
  g.setLineDash([5, 4]);
  g.beginPath();
  corners.forEach(([x, y], i) => {
    const a = T([x, y, H]), b = T([...corners[(i + 1) % 4], H]), floor = T([x, y, 0]);
    g.moveTo(...a); g.lineTo(...b);
    g.moveTo(...floor); g.lineTo(...a);
  });
  g.stroke();
  g.setLineDash([]);
}

function tipFor(box, setup) {
  const { it } = box, units = setup.units;
  const details = [`Layer ${box.layer + 1}`];
  if (it.stack > 1) details.push(`${box.s + 1} of ${it.stack} stacked`);
  if (it.pad > 0.05) details.push(`${formatLength(it.pad, units)} padding on top`);
  if (it.pinned) details.push('fixed');
  if (it.noStack) details.push('nothing on top');
  return [
    `<b>${esc(it.name)}</b> <span class="m">${it.kind === 'item' ? 'item' : 'box'}</span>`,
    formatDims(it, units) + (it.kind === 'box' ? ` <span class="m">· ${formatVolume((it.l * it.w * it.h) / 1000, units, 1)}</span>` : ''),
    `<span class="m">${details.join(' · ')}</span>`,
  ].join('<br>');
}

export function renderScene(canvas, app, width, hover = null) {
  const { setup, view } = app;
  const plan = app.current?.plan;
  const t = theme();
  const height = Math.round(width * (isLongSpace(setup.space) ? 9 / 16 : 1));
  const g = sizeCanvas(canvas, width, height);
  g.clearRect(0, 0, width, height);
  if (!plan) return null;

  const cam = camera(view.yaw, view.pitch);
  const L = plan.space.l, W = plan.space.w, base = setup.space.base;
  const gap = (view.explode / 100) * 0.35 * Math.max(plan.height, 50);
  const loadTop = Math.max(plan.height + Math.max(0, plan.layers.length - 1) * gap, 10);
  const top = base > 0 ? loadTop : Math.max(loadTop, plan.space.h);
  const reach = Math.hypot(L, W) + 30;
  const tall = top + Math.max(base, PLATE);
  const scale = Math.min(width / reach, height / (reach * Math.abs(Math.sin(view.pitch)) + tall * Math.cos(view.pitch))) * 0.92 * view.zoom;
  const center = project(cam, [L / 2, W / 2, (top - Math.max(base, PLATE)) / 2]);
  const T = p => {
    const q = project(cam, p);
    return [width / 2 + (q[0] - center[0]) * scale, height / 2 - (q[1] - center[1]) * scale];
  };

  const order = depthOrder(sceneBoxes(app, plan, gap), cam);
  g.lineJoin = 'round';
  const notes = [];
  const note = (text, [x, y]) => {
    g.lineWidth = 3;
    g.strokeStyle = t.panel;
    g.strokeText(text, x, y);
    g.fillText(text, x, y);
    const w = g.measureText(text).width;
    notes.push({ x: x - w / 2 - 3, y: y - 9, w: w + 6, h: 18 });
  };
  for (const box of order) drawBox(g, box, cam, T, view);
  if (base === 0) drawOutline(g, L, W, plan.space.h, T, t.guide);
  g.font = `11px ${t.font}`;
  g.fillStyle = t.muted;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  note(formatLength(L, setup.units, 0), T([L / 2, W + 12, -base]));
  note(formatLength(W, setup.units, 0), T([L + 14, W / 2, -base]));

  const hovered = hover && order.find(b => b.it === hover.it && b.s === hover.s);
  if (hovered) {
    g.strokeStyle = t.ink;
    g.lineWidth = 2.2;
    for (const face of faces(hovered.c, cam.d, false)) {
      tracePolygon(g, face.p.map(T));
      g.stroke();
    }
  }
  g.font = `600 12px ${t.font}`;
  g.fillStyle = t.muted;
  note('FRONT', T([L / 2, -12, -base]));
  g.font = `11px ${t.font}`;
  const origin = T([0, 0, -base]);
  note('0,0', [origin[0] - 14, origin[1] + 6]);
  drawLabels(g, { plan, setup, view, T, width, height, order, cam, notes, gap });
  return { order, T, cam };
}

export function createView3D(canvas, app, { onViewChange, onReset }) {
  let frame = null, hover = null, drag = null, pending = 0, wheelTimer = 0;

  function draw() {
    canvas.style.width = '100%';
    canvas.style.height = '';
    canvas.style.aspectRatio = isLongSpace(app.setup.space) ? '16 / 9' : '1';
    frame = renderScene(canvas, app, Math.max(200, canvas.clientWidth), hover);
  }

  function requestDraw() {
    if (!pending) pending = requestAnimationFrame(() => { pending = 0; draw(); });
  }

  function hitTest(x, y) {
    if (!frame) return null;
    const { order, T, cam } = frame;
    for (let i = order.length - 1; i >= 0; i--) {
      const box = order[i];
      if (!box.it) continue;
      if (app.view.highlight >= 0 && box.layer !== app.view.highlight) continue;
      if (faces(box.c, cam.d, false).some(face => pointInPolygon(x, y, face.p.map(T)))) return box;
    }
    return null;
  }

  function setHover(box) {
    const same = box && hover && box.it === hover.it && box.s === hover.s;
    if (same || (!box && !hover)) return;
    hover = box ? { it: box.it, s: box.s } : null;
    requestDraw();
  }

  function reset() {
    Object.assign(app.view, CAMERA_HOME, { explode: 0, highlight: -1 });
    onReset();
  }

  canvas.addEventListener('pointerdown', event => {
    drag = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    hideTip();
    setHover(null);
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag) {
      const box = canvas.getBoundingClientRect();
      const hit = hitTest(event.clientX - box.left, event.clientY - box.top);
      setHover(hit);
      canvas.style.cursor = hit ? 'pointer' : '';
      if (hit) showTip(tipFor(hit, app.setup), event.clientX, event.clientY);
      else hideTip();
      return;
    }
    app.view.yaw -= (event.clientX - drag.x) * 0.01;
    app.view.pitch = clamp(app.view.pitch + (event.clientY - drag.y) * 0.01, PITCH_RANGE);
    drag = { x: event.clientX, y: event.clientY };
    requestDraw();
  });
  canvas.addEventListener('pointerup', () => {
    if (!drag) return;
    drag = null;
    onViewChange();
  });
  canvas.addEventListener('pointerleave', () => {
    hideTip();
    setHover(null);
  });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    app.view.zoom = clamp(app.view.zoom * Math.exp(-event.deltaY * 0.0015), ZOOM_RANGE);
    requestDraw();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(onViewChange, 300);
  }, { passive: false });
  canvas.addEventListener('dblclick', reset);
  canvas.addEventListener('keydown', event => {
    const view = app.view;
    const moves = {
      ArrowLeft: () => { view.yaw += 0.12; },
      ArrowRight: () => { view.yaw -= 0.12; },
      ArrowUp: () => { view.pitch = clamp(view.pitch + 0.06, PITCH_RANGE); },
      ArrowDown: () => { view.pitch = clamp(view.pitch - 0.06, PITCH_RANGE); },
      '+': () => { view.zoom = clamp(view.zoom * 1.12, ZOOM_RANGE); },
      '=': () => { view.zoom = clamp(view.zoom * 1.12, ZOOM_RANGE); },
      '-': () => { view.zoom = clamp(view.zoom / 1.12, ZOOM_RANGE); },
    };
    if (event.key === '0') {
      event.preventDefault();
      reset();
      return;
    }
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    move();
    requestDraw();
    onViewChange();
  });

  return { draw, requestDraw, reset };
}
