import { $, $$, esc, icon } from './dom.js';
import { boxKey, findByKey, hasSize, isLongSpace } from './model.js';
import { formatDims, formatLength, formatNumber, formatVolume, lengthToUnit, lengthUnit } from './units.js';
import { drawLayerPlan } from './drawings.js';

const count = (n, one, many) => `${formatNumber(n)} ${n === 1 ? one : many}`;

let state = null;

function renderLayoutBar() {
  const current = state?.current;
  $('#layoutBar').hidden = !current;
  if (!current) return;
  const { alternatives } = state.result;
  $('#nextLayoutBtn').disabled = alternatives.length < 2 || $('#plan').hasAttribute('data-stale');
  $('#layoutCount').textContent = `Option ${alternatives.indexOf(current) + 1} of ${alternatives.length}`;
}

export function setStatus({ busy = false, text = '', progress = '', error = false }) {
  const el = $('#status');
  el.classList.toggle('error', error);
  el.innerHTML = `${busy ? '<span class="spinner" aria-hidden="true"></span>' : ''}<span>${esc(text)}</span>`
    + `${progress ? `<span class="progress" aria-hidden="true">${esc(progress)}</span>` : ''}`;
  $('#plan').toggleAttribute('data-stale', busy);
  renderLayoutBar();
}

export function setProgress(text) {
  const el = $('#status .progress');
  if (el) el.textContent = text;
  else $('#status').insertAdjacentHTML('beforeend', `<span class="progress" aria-hidden="true">${esc(text)}</span>`);
}

export function boxMix(setup, plan) {
  const parts = setup.boxes
    .map(b => [b.name, plan.placed[boxKey(b.id)] || 0])
    .filter(([, n]) => n)
    .map(([name, n]) => `${n} × ${name}`);
  return parts.length ? parts.join(' + ') : 'no boxes';
}

function optionLabel(alternative, index, setup) {
  const m = alternative.metrics;
  const parts = [`Option ${index + 1}`, boxMix(setup, alternative.plan), `${formatNumber((1 - m.waste) * 100)} % full`];
  return `${m.feasible ? '' : '⚠ '}${parts.join(' · ')}`;
}

function needText(req, setup) {
  if (req.fill) return 'as many as fit';
  if (req.liters > 0) return `need ${formatVolume(req.liters, setup.units)}`;
  if (req.count > 0) return `need ${count(req.count, 'box', 'boxes')}`;
  return 'none needed';
}

function problems(app) {
  const { setup, current, result } = app;
  const { plan, metrics: m } = current;
  const units = setup.units;
  const list = [];
  for (const u of plan.unplaced) if (u.kind === 'item') list.push(`${u.count} × ${u.name} did not fit.`);
  for (const issue of plan.issues) {
    if (issue.type === 'flatTop') list.push(`Flat top missed: the top layer covers ${Math.floor(issue.coverage * 100)} % of the bottom.`);
    else list.push(`${findByKey(setup, issue.key)?.name ?? 'A fixed item'}: ${issue.reason}.`);
  }
  if (result.req.fill && !m.boxes && setup.boxes.some(b => b.on && hasSize(b))) list.push('None of the box sizes fit in this space.');
  if (m.deficit > 1e-9) {
    list.push(result.req.count
      ? `Only ${m.boxes} of ${result.req.count} boxes fit.`
      : `Only ${formatVolume(m.liters, units)} of the ${formatVolume(result.req.liters, units)} of boxes fit.`);
  }
  return list;
}

function verdict(app) {
  const issues = problems(app);
  const { rules } = app.setup;
  if (!issues.length) {
    return `<div class="verdict ok">${icon('check')}<span>Everything fits${rules.stable ? ' and rests on stable support' : ''}.</span></div>`;
  }
  return `<div class="verdict bad">${icon('alert')}<div><ul>${issues.map(text => `<li>${esc(text)}</li>`).join('')}</ul>
    <div class="tip-line">Try more box sizes, a larger space${rules.stable ? ', a lower min support' : ''} or the Thorough effort.</div></div></div>`;
}

function kpi(label, value, sub) {
  return `<div class="kpi"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
}

export function renderSummary(app) {
  const body = $('#summaryBody'), select = $('#optionSelect');
  const { setup, result, current } = app;
  renderLayoutBar();
  if (!current) {
    select.hidden = true;
    body.innerHTML = '<p class="empty">Working out the first plan…</p>';
    return;
  }
  const alternatives = result.alternatives;
  select.hidden = alternatives.length < 2;
  select.innerHTML = alternatives.map((alt, i) => `<option value="${i}" ${alt === current ? 'selected' : ''}>${esc(optionLabel(alt, i, setup))}</option>`).join('');

  const { plan, metrics: m } = current;
  if (!plan.layers.length) {
    body.innerHTML = problems(app).length ? verdict(app) : '<p class="empty">Add items or box sizes to get a plan.</p>';
    return;
  }
  const { units } = setup;
  const base = setup.space.base;
  const boxes = setup.boxes.map((b, i) => ({ b, i, n: plan.placed[boxKey(b.id)] || 0 })).filter(r => r.n);
  const heightNote = `${count(plan.layers.length, 'layer', 'layers')}${base > 0 ? ` · ${formatLength(plan.height + base, units, 0)} with base` : ''}`;
  body.innerHTML = `
    <div class="kpis">
      ${kpi('Boxes', formatNumber(m.boxes), m.boxes ? count(m.types, 'size', 'sizes') : 'none')}
      ${kpi('Box volume', formatVolume(m.liters, units), needText(result.req, setup))}
      ${kpi('Height', formatLength(plan.height, units, 0), heightNote)}
      ${kpi('Fill', `${formatNumber((1 - m.waste) * 100)} %`, plan.padVolume > 0 ? `${formatVolume(plan.padVolume / 1000, units, 1)} padding` : 'no padding')}
    </div>
    ${boxes.length ? `<div class="buy"><h3>Boxes to get</h3>${boxes.map(({ b, i, n }) => `<div class="buy-row">
        <input type="color" class="swatch" data-path="boxes.${i}.color" data-kind="color" value="${b.color}" aria-label="Colour of ${esc(b.name)}">
        <span>${esc(b.name)}</span><span class="dims">${formatDims(b, units)}</span><span class="qty">× ${n}</span>
      </div>`).join('')}</div>` : ''}
    ${verdict(app)}`;
}

export function layerRange(layer, units) {
  const n = cm => formatNumber(lengthToUnit(cm, units), 1);
  return `${n(layer.z)}–${n(layer.z + layer.h)} ${lengthUnit(units)}`;
}

export function layerTitle(plan, index) {
  const last = plan.layers.length - 1;
  return `Layer ${index + 1}${index === 0 && last ? ' · bottom' : index === last && last ? ' · top' : ''}`;
}

export function renderLayers(app) {
  const box = $('#layers');
  const plan = app.current?.plan;
  if (!plan?.layers.length) {
    box.innerHTML = '<p class="muted">No layers yet.</p>';
    return;
  }
  const { setup, view } = app;
  box.classList.toggle('long', isLongSpace(plan.space));
  box.innerHTML = plan.layers.map((layer, i) => `<button type="button" class="layer" data-layer="${i}" aria-pressed="${view.highlight === i}">
      <span class="layer-head"><b>${layerTitle(plan, i)}</b>
      <span class="muted">${layerRange(layer, setup.units)} · ${formatNumber(layer.fill * 100)} % full</span></span>
      <canvas aria-hidden="true"></canvas><span class="legend"></span></button>`).join('');
  for (const el of $$('.layer', box)) {
    const layer = plan.layers[Number(el.dataset.layer)];
    const width = el.clientWidth - 22;
    $('.legend', el).textContent = drawLayerPlan($('canvas', el), { setup, plan, layer, width, highlight: view.highlight }).join(' · ');
  }
}

export function initResults(app, { onOptionChange, onHighlight }) {
  state = app;
  $('#optionSelect').addEventListener('change', event => onOptionChange(Number(event.target.value)));
  $('#nextLayoutBtn').addEventListener('click', () => {
    const { alternatives } = app.result;
    onOptionChange((alternatives.indexOf(app.current) + 1) % alternatives.length);
  });
  $('#layers').addEventListener('click', event => {
    const layer = event.target.closest('.layer');
    if (!layer) return;
    const index = Number(layer.dataset.layer);
    onHighlight(app.view.highlight === index ? -1 : index);
  });
}
