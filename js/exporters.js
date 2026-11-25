import { boxKey, itemKey, normalizeSetup, volumeLiters } from './model.js';
import { formatFootprint, formatLength, formatNumber, formatVolume, lengthToUnit, lengthUnit, round, volumeToUnit, volumeUnit } from './units.js';
import { theme } from './canvas.js';
import { drawLayerPlan, drawSideView } from './drawings.js';
import { renderScene } from './view3d.js';
import { boxMix, layerRange, layerTitle } from './results.js';

const EXPORT_WIDTH = { scene: 620, side: 620, layer: 420 };

function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

const csvCell = value => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function exportCsv({ setup, current }) {
  if (!current) return;
  const { plan } = current;
  const { units } = setup;
  const length = cm => round(lengthToUnit(cm, units), 2);
  const L = lengthUnit(units), V = volumeUnit(units);
  const rows = [['Packing list'], ['Name', 'Kind', `L (${L})`, `W (${L})`, `H (${L})`, 'Qty', `Volume (${V})`]];
  for (const [list, keyOf, kind] of [[setup.boxes, boxKey, 'box'], [setup.items, itemKey, 'item']]) {
    for (const x of list) {
      const n = plan.placed[keyOf(x.id)] || 0;
      if (n) rows.push([x.name, kind, length(x.l), length(x.w), length(x.h), n, round(volumeToUnit(n * volumeLiters(x), units), 2)]);
    }
  }
  rows.push([], [`Placements: x from the left, y from the front, z from the base (${L})`]);
  rows.push(['Layer', 'Name', 'x', 'y', 'z', 'L', 'W', 'H', 'Stacked', 'Padding', 'Fixed']);
  for (const layer of plan.layers) {
    for (const it of layer.items) {
      rows.push([layer.index + 1, it.name, length(it.x), length(it.y), length(it.z), length(it.l), length(it.w), length(it.h), it.stack, length(it.pad), it.pinned ? 'yes' : '']);
    }
  }
  download('pallet-plan.csv', rows.map(row => row.map(csvCell).join(',')).join('\n'), 'text/csv');
}

export function exportPng(app) {
  const { setup, current } = app;
  if (!current) return;
  const { plan } = current;
  const t = theme();
  const ratio = window.devicePixelRatio || 1, pad = 20 * ratio;
  const scene = document.createElement('canvas');
  renderScene(scene, { ...app, view: { ...app.view, highlight: -1 } }, EXPORT_WIDTH.scene);
  const side = document.createElement('canvas');
  drawSideView(side, { setup, plan, width: EXPORT_WIDTH.side, highlight: -1 });
  const parts = [{ title: '3D view', canvas: scene }, { title: 'Side view', canvas: side }];
  plan.layers.forEach((layer, i) => {
    const canvas = document.createElement('canvas');
    drawLayerPlan(canvas, { setup, plan, layer, width: EXPORT_WIDTH.layer, highlight: -1 });
    parts.push({ title: `${layerTitle(plan, i)} · ${layerRange(layer, setup.units)} · ${formatNumber(layer.fill * 100)} % full`, canvas });
  });
  const width = Math.max(...parts.map(p => p.canvas.width), 900 * ratio);
  let x = pad, y = 96 * ratio, rowHeight = 0;
  const spots = parts.map(p => {
    if (x + p.canvas.width > width + pad && x > pad) {
      x = pad;
      y += rowHeight + 30 * ratio;
      rowHeight = 0;
    }
    const spot = { x, y };
    x += p.canvas.width + pad;
    rowHeight = Math.max(rowHeight, p.canvas.height);
    return spot;
  });
  const out = document.createElement('canvas');
  out.width = width + 2 * pad;
  out.height = y + rowHeight + pad;
  const g = out.getContext('2d');
  g.fillStyle = t.panel;
  g.fillRect(0, 0, out.width, out.height);
  g.textBaseline = 'top';
  g.fillStyle = t.ink;
  g.font = `700 ${18 * ratio}px ${t.font}`;
  g.fillText(`Load plan · ${formatFootprint(setup.space, setup.units, 0)} · height ${formatLength(current.plan.height, setup.units, 0)}`, pad, 18 * ratio);
  g.fillStyle = t.muted;
  g.font = `${13 * ratio}px ${t.font}`;
  g.fillText(`${boxMix(setup, current.plan)} · ${formatVolume(current.metrics.liters, setup.units)} of boxes · ${formatNumber((1 - current.metrics.waste) * 100)} % full`, pad, 46 * ratio);
  g.font = `600 ${11 * ratio}px ${t.font}`;
  parts.forEach((p, i) => {
    g.fillText(p.title, spots[i].x, spots[i].y - 16 * ratio);
    g.drawImage(p.canvas, spots[i].x, spots[i].y);
  });
  out.toBlob(blob => download('pallet-plan.png', blob));
}

export function saveSetupFile(setup) {
  download('pallet-setup.json', JSON.stringify(setup, null, 2), 'application/json');
}

export async function readSetupFile(file) {
  return normalizeSetup(JSON.parse(await file.text()));
}
