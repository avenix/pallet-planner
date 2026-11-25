import { colorOf } from './model.js';
import { lengthToUnit, lengthFromUnit, lengthUnit, formatNumber } from './units.js';
import { WOOD, theme, sizeCanvas, shade, inkFor } from './canvas.js';

function niceStep(pixelsPerUnit, minPixels) {
  const raw = minPixels / pixelsPerUnit;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map(m => m * power).find(step => step >= raw - 1e-9);
}

function fitText(g, font, lines, width, height) {
  for (let count = lines.length; count >= 1; count--) {
    const shown = lines.slice(0, count);
    for (let size = 12; size >= 8; size--) {
      if (shown.length * size * 1.2 > height - 4) continue;
      const fits = shown.every((text, j) => {
        g.font = `${j ? 400 : 600} ${size}px ${font}`;
        return g.measureText(text).width <= width - 6;
      });
      if (fits) return { size, lines: shown };
    }
  }
  return null;
}

function ruler({ to, step, units, labelAt, tickAt, lastLabel }) {
  const end = lengthToUnit(to, units);
  for (let value = 0; value <= end + 1e-6; value += step) {
    const at = lengthFromUnit(value, units);
    tickAt(at);
    if (end - value > step * 0.45) labelAt(String(formatNumber(value, 2)), at);
  }
  labelAt(lastLabel, to);
}

export function drawLayerPlan(canvas, { setup, plan, layer, width, highlight }) {
  const t = theme();
  const { units } = setup;
  const { l: L, w: W } = plan.space;
  const margin = { l: 36, t: 8, r: 16, b: 24 };
  const scale = Math.max(0.05, (width - margin.l - margin.r) / L);
  const g = sizeCanvas(canvas, Math.round(L * scale + margin.l + margin.r), Math.round(W * scale + margin.t + margin.b));
  const X = x => margin.l + x * scale;
  const Y = y => margin.t + (W - y) * scale;
  const pallet = setup.space.base > 0;
  const perUnit = scale * lengthFromUnit(1, units);
  const n = cm => formatNumber(lengthToUnit(cm, units), 1);

  g.fillStyle = pallet ? t.deck : t.floor;
  g.fillRect(X(0), Y(W), L * scale, W * scale);
  const grid = niceStep(perUnit, 16);
  g.strokeStyle = 'rgba(120, 100, 70, 0.16)';
  g.lineWidth = 1;
  for (let v = grid; lengthFromUnit(v, units) < L - 1e-6; v += grid) {
    g.beginPath(); g.moveTo(X(lengthFromUnit(v, units)), Y(0)); g.lineTo(X(lengthFromUnit(v, units)), Y(W)); g.stroke();
  }
  for (let v = grid; lengthFromUnit(v, units) < W - 1e-6; v += grid) {
    g.beginPath(); g.moveTo(X(0), Y(lengthFromUnit(v, units))); g.lineTo(X(L), Y(lengthFromUnit(v, units))); g.stroke();
  }

  const legend = [];
  g.globalAlpha = highlight >= 0 && highlight !== layer.index ? 0.5 : 1;
  for (const it of layer.items) {
    const rx = X(it.x), ry = Y(it.y + it.w), rw = it.l * scale, rh = it.w * scale;
    const color = colorOf(setup, it.key);
    g.fillStyle = color;
    g.fillRect(rx, ry, rw, rh);
    g.strokeStyle = shade(color, 0.55);
    g.lineWidth = 1.2;
    g.strokeRect(rx + 0.6, ry + 0.6, rw - 1.2, rh - 1.2);
    if (it.pinned) {
      g.fillStyle = '#1b2130';
      g.beginPath(); g.arc(rx + 7, ry + 7, 3.2, 0, Math.PI * 2); g.fill();
    }
    const lines = [it.name + (it.stack > 1 ? ` ×${it.stack}` : ''), `${n(it.l)}×${n(it.w)} · h${n(it.h)}`];
    if (it.pad > 0.05) lines.push(`+${n(it.pad)} padding`);
    let fit = fitText(g, t.font, lines, rw, rh);
    let turned = false;
    if (!fit && rh > rw) {
      fit = fitText(g, t.font, lines, rh, rw);
      turned = !!fit;
    }
    g.fillStyle = inkFor(color);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (fit) {
      g.save();
      g.translate(rx + rw / 2, ry + rh / 2);
      if (turned) g.rotate(-Math.PI / 2);
      const lineHeight = fit.size * 1.2, y0 = -(fit.lines.length - 1) * lineHeight / 2;
      fit.lines.forEach((text, j) => {
        g.font = `${j ? 400 : 600} ${fit.size}px ${t.font}`;
        g.fillText(text, 0, y0 + j * lineHeight);
      });
      g.restore();
    } else {
      legend.push(`${legend.length + 1}: ${lines.join(', ')}`);
      g.font = `600 10px ${t.font}`;
      g.fillText(String(legend.length), rx + rw / 2, ry + rh / 2);
    }
  }
  g.globalAlpha = 1;
  g.strokeStyle = pallet ? '#8a6a3c' : t.tick;
  g.lineWidth = 1.5;
  g.strokeRect(X(0), Y(W), L * scale, W * scale);

  const step = niceStep(perUnit, 36);
  g.fillStyle = t.muted;
  g.strokeStyle = t.tick;
  g.lineWidth = 1;
  g.font = `10px ${t.font}`;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  ruler({
    to: L, step, units, lastLabel: `${n(L)} ${lengthUnit(units)}`,
    tickAt: at => { g.beginPath(); g.moveTo(X(at), Y(0)); g.lineTo(X(at), Y(0) + 5); g.stroke(); },
    labelAt: (text, at) => g.fillText(text, Math.min(X(at), X(L) + margin.r - g.measureText(text).width / 2 - 1), Y(0) + 8),
  });
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  ruler({
    to: W, step, units, lastLabel: n(W),
    tickAt: at => { g.beginPath(); g.moveTo(X(0), Y(at)); g.lineTo(X(0) - 5, Y(at)); g.stroke(); },
    labelAt: (text, at) => g.fillText(text, X(0) - 8, Math.max(Y(at), Y(W) + 4)),
  });
  return legend;
}

export function drawSideView(canvas, { setup, plan, width, highlight }) {
  const t = theme();
  const { units } = setup;
  const L = plan.space.l, maxH = plan.space.h, base = setup.space.base;
  const top = Math.max(maxH, plan.height);
  const margin = { l: 42, r: 100, t: 12, b: 26 };
  const scale = Math.max(0.05, Math.min((width - margin.l - margin.r) / L, 420 / (top + base)));
  const g = sizeCanvas(canvas, Math.round(L * scale + margin.l + margin.r), Math.round((top + base) * scale + margin.t + margin.b));
  const X = x => margin.l + x * scale;
  const Z = z => margin.t + (top - z) * scale;
  const n = cm => formatNumber(lengthToUnit(cm, units), 1);

  if (base > 0) {
    g.fillStyle = WOOD;
    g.fillRect(X(0), Z(0), L * scale, base * scale);
    g.strokeStyle = 'rgba(90, 60, 20, 0.5)';
    g.strokeRect(X(0), Z(0), L * scale, base * scale);
  } else {
    g.strokeStyle = t.tick;
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(X(0), Z(0)); g.lineTo(X(L), Z(0)); g.stroke();
  }

  const units3d = [];
  for (const layer of plan.layers) {
    for (const it of layer.items) for (let k = 0; k < it.stack; k++) units3d.push({ it, z: layer.z + k * it.h, layer: layer.index });
  }
  units3d.sort((a, b) => b.it.y - a.it.y);
  for (const u of units3d) {
    const color = colorOf(setup, u.it.key);
    g.globalAlpha = highlight >= 0 && u.layer !== highlight ? 0.35 : 1;
    g.fillStyle = color;
    g.fillRect(X(u.it.x), Z(u.z + u.it.h), u.it.l * scale, u.it.h * scale);
    g.strokeStyle = shade(color, 0.55);
    g.lineWidth = 1;
    g.strokeRect(X(u.it.x) + 0.5, Z(u.z + u.it.h) + 0.5, u.it.l * scale - 1, u.it.h * scale - 1);
  }
  g.globalAlpha = 1;

  g.font = `11px ${t.font}`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  for (const layer of plan.layers) {
    g.strokeStyle = t.guide;
    g.setLineDash([4, 3]);
    g.beginPath(); g.moveTo(X(0), Z(layer.z + layer.h)); g.lineTo(X(L) + 6, Z(layer.z + layer.h)); g.stroke();
    g.setLineDash([]);
    g.fillStyle = highlight === layer.index ? t.ink : t.muted;
    if (layer.h * scale >= 11) g.fillText(`L${layer.index + 1} · ${n(layer.h)} ${lengthUnit(units)}`, X(L) + 10, Z(layer.z + layer.h / 2));
  }
  g.strokeStyle = t.warn;
  g.setLineDash([6, 4]);
  g.beginPath(); g.moveTo(X(0) - 4, Z(maxH)); g.lineTo(X(L) + 6, Z(maxH)); g.stroke();
  g.setLineDash([]);
  g.fillStyle = t.warn;
  g.fillText(`max ${n(maxH)} ${lengthUnit(units)}`, X(L) + 10, Z(maxH) - (plan.height > maxH - 2 ? 8 : 0));

  const step = niceStep(scale * lengthFromUnit(1, units), 28);
  g.fillStyle = t.muted;
  g.strokeStyle = t.tick;
  g.lineWidth = 1;
  g.textAlign = 'right';
  for (let v = 0; lengthFromUnit(v, units) <= top + 1e-6; v += step) {
    const z = lengthFromUnit(v, units);
    g.beginPath(); g.moveTo(X(0) - 5, Z(z)); g.lineTo(X(0), Z(z)); g.stroke();
    g.fillText(formatNumber(v, 2), X(0) - 8, Z(z));
  }
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.fillText(`${n(L)} ${lengthUnit(units)}`, X(L / 2), Z(-base) + 6);
}
