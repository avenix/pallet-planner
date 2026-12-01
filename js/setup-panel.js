import { $, $$, esc, icon, info, toast, anchorPopover } from './dom.js';
import { SPACE_PRESETS, matchPreset, presetSpace, newItem, newBox, newId, nextColor, itemKey, boxKey, volumeLiters, retargetGoal } from './model.js';
import { formatDims, formatFootprint, formatVolume, formatNumber, lengthUnit, volumeUnit } from './units.js';
import { INVALID, readField, showField, getPath, setPath, fieldHtml, canStep, stepValue } from './fields.js';

const PRIORITY_TEXT = {
  boxes: { label: 'Fewest boxes', tip: 'Fewer boxes to buy, pack and carry.' },
  waste: { label: 'Least empty space', tip: 'Fill the load as densely as possible, up to its height.' },
  types: { label: 'Fewest box sizes', tip: 'Use as few different box sizes as possible.' },
  padding: { label: 'Least padding', tip: 'Padding fills the gap above a short item so the next layer rests flat.' },
};

const SECTION_OF = [
  [/^space\./, ['space']],
  [/^items\./, ['items', 'rules']],
  [/^boxes\./, ['boxes', 'rules']],
  [/^goal\./, ['boxes']],
  [/^(rules|pins)\./, ['rules']],
  [/^priorities\./, ['priorities']],
];

const ADD_ACTION = { items: 'add-item', boxes: 'add-box', pins: 'add-pin' };
const RAW_KINDS = new Set(['text', 'color', 'range']);

let app;
let notify;
let menuClosedAt = 0;

const body = name => $(`[data-body="${name}"]`);
const rowMenu = () => $('#rowMenu');
const field = (path, kind, options) => fieldHtml(app.setup, path, kind, options);
const sectionsFor = path => SECTION_OF.find(([pattern]) => pattern.test(path))?.[1] ?? [];
const menuButton = (list, index) => $(`[data-action="menu"][data-list="${list}"][data-index="${index}"]`);

function segmented(action, options, current, label) {
  const buttons = options.map(([value, text]) => `<button type="button" data-action="${action}" data-value="${value}" aria-pressed="${value === current}">${text}</button>`);
  return `<div class="segmented" role="group" aria-label="${esc(label)}">${buttons.join('')}</div>`;
}

function labeled(label, control, tip) {
  return `<div class="field"><span>${label}${tip ? info(tip) : ''}</span>${control}</div>`;
}

const hasOptions = (list, row) => row.upright || row.align !== 'any' || (list === 'items' ? row.noStack : row.min !== null || row.max !== null);

function menuOpenFor(list, index) {
  return rowMenu().matches(':popover-open') && rowMenu().dataset.for === `${list}.${index}`;
}

function markExpanded(button) {
  for (const other of $$('[data-action="menu"][aria-expanded="true"]')) if (other !== button) other.setAttribute('aria-expanded', 'false');
  button?.setAttribute('aria-expanded', 'true');
}

function moreButton(list, index, row) {
  return `<button type="button" class="btn icon small more" data-action="menu" data-list="${list}" data-index="${index}"`
    + ` aria-label="More options for ${esc(row.name)}" aria-haspopup="true" aria-expanded="${menuOpenFor(list, index)}"`
    + `${hasOptions(list, row) ? ' data-dot' : ''}>${icon('more')}</button>`;
}

function presetOptions(preset, units) {
  const groups = [...new Set(SPACE_PRESETS.map(p => p.group))];
  const options = groups.map(group => {
    const presets = SPACE_PRESETS.filter(p => p.group === group)
      .map(p => `<option value="${p.id}" ${preset?.id === p.id ? 'selected' : ''}>${esc(p.name)} · ${formatFootprint(p, units, 0)}</option>`);
    return `<optgroup label="${group}">${presets.join('')}</optgroup>`;
  });
  return preset ? options.join('') : `<option value="custom" selected>Custom size</option>${options.join('')}`;
}

function renderSpace() {
  const { space, units } = app.setup;
  body('space').innerHTML = `
    <div class="line">
      <select class="cell grow" data-path="space.preset" aria-label="Type of space">${presetOptions(matchPreset(space), units)}</select>
      ${segmented('units', [['cm', 'cm'], ['in', 'in']], units, 'Units')}
    </div>
    <div class="grid4">
      ${labeled('Length', field('space.l', 'length', { label: 'Length' }))}
      ${labeled('Width', field('space.w', 'length', { label: 'Width' }))}
      ${labeled('Height', field('space.h', 'length', { label: 'Max load height' }), 'Max load height, measured from the top of the base.')}
      ${labeled('Base', field('space.base', 'length0', { label: 'Base height' }), 'Height of the pallet itself. Use 0 for containers, vans and shelves.')}
    </div>`;
}

function dimensionCells(list, index, row) {
  const names = { l: 'Length', w: 'Width', h: 'Height' };
  return ['l', 'w', 'h'].map(key => field(`${list}.${index}.${key}`, 'length', { label: `${names[key]} of ${row.name}` })).join('');
}

function rowStart(list, index, row, verb) {
  return `<input type="checkbox" data-path="${list}.${index}.on" ${row.on ? 'checked' : ''} aria-label="${verb} ${esc(row.name)}">
    <input type="color" class="swatch" data-path="${list}.${index}.color" data-kind="color" value="${row.color}" aria-label="Colour of ${esc(row.name)}">
    ${field(`${list}.${index}.name`, 'text', { label: 'Name' })}`;
}

function tableHead(name, last, units) {
  return `<div class="row head" aria-hidden="true"><span></span><span></span><span>${name}</span>`
    + `<span class="dims">L × W × H · ${lengthUnit(units)}</span><span class="right">${last}</span><span></span></div>`;
}

function renderItems() {
  const { items, units } = app.setup;
  const rows = items.map((it, i) => `<div class="row ${it.on ? '' : 'off'}">
      ${rowStart('items', i, it, 'Load')}
      ${dimensionCells('items', i, it)}
      ${field(`items.${i}.qty`, 'count', { label: `How many ${it.name}` })}
      ${moreButton('items', i, it)}
    </div>`);
  body('items').innerHTML = `
    ${items.length ? `<div class="rows">${tableHead('Name', 'Qty', units)}${rows.join('')}</div>`
      : '<p class="muted">Things you must load, like furniture or a bike.</p>'}
    <button type="button" class="btn add" data-action="add-item">${icon('plus')}Add item</button>`;
}

function goalOptions() {
  const { goal, boxes, units } = app.setup;
  const target = goal.kind === 'box' ? `box:${goal.box}` : goal.kind;
  const options = [
    ['volume', `${volumeUnit(units)} of boxes`],
    ['count', 'boxes'],
    ...boxes.map(b => [`box:${b.id}`, `× ${b.name} (${formatVolume(volumeLiters(b), units, 1)})`]),
    ['fill', 'as many as fit'],
  ];
  return options.map(([value, text]) => `<option value="${esc(value)}" ${value === target ? 'selected' : ''}>${esc(text)}</option>`).join('');
}

function renderBoxes() {
  const { boxes, goal, units } = app.setup;
  const rows = boxes.map((b, i) => `<div class="row ${b.on ? '' : 'off'}">
      ${rowStart('boxes', i, b, 'Use')}
      ${dimensionCells('boxes', i, b)}
      <span class="readout" data-volume="${i}">${formatVolume(volumeLiters(b), units, 1)}</span>
      ${moreButton('boxes', i, b)}
    </div>`);
  body('boxes').innerHTML = `
    <div class="goal">
      <span class="muted">Add</span>
      ${goal.kind === 'fill' ? '' : field('goal.amount', 'amount', { label: 'How much box capacity', cls: 'amount' })}
      <select class="cell grow" data-path="goal.target" aria-label="Box goal">${goalOptions()}</select>
      ${info('The optimizer picks how many of each box size. Boxes come on top of the items.')}
    </div>
    ${boxes.length ? `<div class="rows">${tableHead('Box size', 'Volume', units)}${rows.join('')}</div>` : ''}
    <button type="button" class="btn add" data-action="add-box">${icon('plus')}Add box size</button>`;
}

function itemOptions(selected) {
  const group = (label, list, keyOf) => {
    if (!list.length) return '';
    const options = list.map(x => {
      const key = keyOf(x.id);
      return `<option value="${esc(key)}" ${key === selected ? 'selected' : ''}>${esc(x.name)}${x.on ? '' : ' (off)'}</option>`;
    });
    return `<optgroup label="${label}">${options.join('')}</optgroup>`;
  };
  return group('Items', app.setup.items, itemKey) + group('Boxes', app.setup.boxes, boxKey);
}

function layerOptions(selected) {
  const options = [['bottom', 'Bottom'], ...Array.from({ length: 9 }, (_, i) => [String(i + 2), `Layer ${i + 2}`]), ['top', 'Top']];
  return options.map(([value, text]) => `<option value="${value}" ${String(selected) === value ? 'selected' : ''}>${text}</option>`).join('');
}

function pinRow(pin, i) {
  return `<div class="pin">
    <select class="cell" data-path="pins.${i}.item" aria-label="Item to fix">${itemOptions(pin.item)}</select>
    <select class="cell" data-path="pins.${i}.layer" aria-label="Layer">${layerOptions(pin.layer)}</select>
    ${field(`pins.${i}.x`, 'optLength', { label: 'x, from the left edge', placeholder: 'x' })}
    ${field(`pins.${i}.y`, 'optLength', { label: 'y, from the front edge', placeholder: 'y' })}
    <label class="icon-toggle" data-tip="Turn 90°">
      <input type="checkbox" data-path="pins.${i}.rotate" ${pin.rotate ? 'checked' : ''} aria-label="Turn 90°">${icon('rotate')}
    </label>
    <button type="button" class="btn icon small" data-action="delete" data-list="pins" data-index="${i}" aria-label="Remove this fixed position">${icon('x')}</button>
  </div>`;
}

function switchLine(path, checked, label, tip) {
  return `<div class="line"><label class="switch"><input type="checkbox" data-path="${path}" ${checked ? 'checked' : ''}>${label}</label>${info(tip)}</div>`;
}

function renderRules() {
  const { rules, pins, units } = app.setup;
  body('rules').innerHTML = `
    ${switchLine('rules.stable', rules.stable, 'Stable stacking', 'Items on upper layers must rest on the items below them.')}
    <div class="inline-field indent">Min support ${field('rules.support', 'percent', { label: 'Min support in percent', disabled: !rules.stable })} %
      ${info('Share of each item’s base that must rest on the layer below, from 50 to 100 %.')}</div>
    ${switchLine('rules.biggerBelow', rules.biggerBelow, 'Bigger items below', 'Nothing rests on an item or box smaller than itself. Size is volume.')}
    ${switchLine('rules.flatTop', rules.flatTop, 'Flat top', 'The top layer covers at least 90 % of the bottom layer, so another load can go on top.')}
    <div class="subhead">Fixed positions
      ${info(`Put an item on a given layer. x and y are in ${lengthUnit(units)}, measured from the front-left corner. Leave them blank to let the optimizer choose.`)}</div>
    ${pins.length ? `<div class="pins">${pins.map(pinRow).join('')}</div>` : ''}
    <button type="button" class="btn add" data-action="add-pin">${icon('plus')}Fix an item</button>`;
}

function priorityRow(o, i, last, weighted) {
  const { label, tip } = PRIORITY_TEXT[o.id];
  const toggle = `<input type="checkbox" data-path="priorities.order.${i}.on" ${o.on ? 'checked' : ''} aria-label="Use ${label}">`;
  const name = `<span class="name">${label}${info(tip)}</span>`;
  if (weighted) {
    return `<li class="${o.on ? '' : 'off'}">${toggle}${name}
      <input type="range" class="weight" min="0" max="10" step="0.5" data-path="priorities.order.${i}.weight" data-kind="range" value="${o.weight}" aria-label="Weight of ${label}">
      <output class="weight-value">${o.weight}</output></li>`;
  }
  return `<li class="${o.on ? '' : 'off'}">${toggle}<span class="rank">${i + 1}</span>${name}
    <span class="move">
      <button type="button" class="btn icon small" data-action="move" data-index="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up')}</button>
      <button type="button" class="btn icon small" data-action="move" data-index="${i}" data-dir="1" ${i === last ? 'disabled' : ''} aria-label="Move down">${icon('down')}</button>
    </span></li>`;
}

function renderPriorities() {
  const { priorities, effort } = app.setup;
  const weighted = priorities.mode === 'weighted';
  const rows = priorities.order.map((o, i) => priorityRow(o, i, priorities.order.length - 1, weighted));
  body('priorities').innerHTML = `
    <div class="line">${segmented('mode', [['strict', 'Strict order'], ['weighted', 'Weighted']], priorities.mode, 'How to rank plans')}
      ${info('Strict order: the first goal decides and the next ones break ties. Weighted: a mix of all goals, set by the sliders.')}</div>
    <ol class="priorities ${weighted ? 'weighted' : ''}">${rows.join('')}</ol>
    <div class="line"><span class="muted">Effort</span>${segmented('effort', [['fast', 'Fast'], ['normal', 'Normal'], ['thorough', 'Thorough']], effort, 'Search effort')}
      ${info('How long the optimizer searches: about 1, 2 or 6 seconds.')}</div>`;
}

const RENDER = { space: renderSpace, items: renderItems, boxes: renderBoxes, rules: renderRules, priorities: renderPriorities };

function focusSelector(el) {
  const data = el?.dataset;
  if (data?.path) return `[data-path="${data.path}"]`;
  if (!data?.action) return null;
  return ['action', 'list', 'index', 'value', 'dir'].filter(key => data[key] !== undefined).map(key => `[data-${key}="${data[key]}"]`).join('');
}

function rerender(sections) {
  const active = document.activeElement;
  const selector = focusSelector(active);
  for (const name of new Set(sections)) RENDER[name]();
  refreshMeta();
  if (selector && active && !active.isConnected) $(selector, $('#setup'))?.focus();
}

export function renderSetupPanel() {
  rerender(Object.keys(RENDER));
}

function goalText(setup) {
  const { kind, amount, box } = setup.goal;
  if (!setup.boxes.some(b => b.on)) return 'none';
  if (kind === 'fill') return 'as many as fit';
  if (!amount) return 'none needed';
  if (kind === 'volume') return `≥ ${formatVolume(amount, setup.units)}`;
  if (kind === 'count') return `≥ ${formatNumber(amount, 2)} boxes`;
  return `≥ ${formatNumber(amount, 2)} × ${setup.boxes.find(b => b.id === box)?.name ?? 'box'}`;
}

function refreshMeta() {
  const { setup } = app;
  const loaded = setup.items.filter(it => it.on && it.qty > 0);
  const count = loaded.reduce((s, it) => s + it.qty, 0);
  const liters = loaded.reduce((s, it) => s + it.qty * volumeLiters(it), 0);
  const first = setup.priorities.order.find(o => o.on);
  const texts = {
    space: `${matchPreset(setup.space)?.name ?? 'Custom'} · ${formatDims(setup.space, setup.units, 0)}`,
    items: count ? `${count} · ${formatVolume(liters, setup.units)}` : 'none',
    boxes: goalText(setup),
    rules: [
      setup.rules.stable ? `stable ${formatNumber(setup.rules.support * 100, 1)} %` : 'free stacking',
      setup.rules.biggerBelow && 'bigger below',
      setup.rules.flatTop && 'flat top',
      setup.pins.length && `${setup.pins.length} fixed`,
    ].filter(Boolean).join(' · '),
    priorities: setup.priorities.mode === 'weighted' ? 'weighted mix' : first ? `${PRIORITY_TEXT[first.id].label.toLowerCase()} first` : 'none',
  };
  for (const [key, text] of Object.entries(texts)) $(`[data-meta="${key}"]`).textContent = text;
}

function refreshAfterValue(path) {
  if (/^(items|boxes)\.\d+\.name$/.test(path)) {
    for (const select of $$('[data-path^="pins."][data-path$=".item"]')) select.innerHTML = itemOptions(getPath(app.setup, select.dataset.path));
  }
  if (/^boxes\.\d+\.(name|l|w|h)$/.test(path)) {
    $('[data-path="goal.target"]').innerHTML = goalOptions();
    const index = path.split('.')[1];
    const readout = $(`[data-volume="${index}"]`);
    if (readout) readout.textContent = formatVolume(volumeLiters(app.setup.boxes[index]), app.setup.units, 1);
  }
  const option = path.match(/^boxes\.(\d+)\.(min|max)$/);
  if (option) menuButton('boxes', option[1])?.toggleAttribute('data-dot', hasOptions('boxes', app.setup.boxes[option[1]]));
  if (path.startsWith('space.')) renderSpaceSelect();
  refreshMeta();
}

function renderSpaceSelect() {
  $('[data-path="space.preset"]').innerHTML = presetOptions(matchPreset(app.setup.space), app.setup.units);
}

function applySelect(path, value) {
  if (path === 'space.preset') {
    if (value !== 'custom') Object.assign(app.setup.space, presetSpace(value));
  } else if (path === 'goal.target') {
    app.setup.goal = retargetGoal(app.setup, value, app.current?.metrics);
  } else if (/^pins\.\d+\.layer$/.test(path)) {
    setPath(app.setup, path, value === 'bottom' || value === 'top' ? value : Number(value));
  } else {
    setPath(app.setup, path, value);
  }
}

function onInput(event) {
  const input = event.target;
  const { path, kind } = input.dataset ?? {};
  if (!path || !kind || input.type === 'checkbox' || input.tagName === 'SELECT') return;
  if (!RAW_KINDS.has(kind) && input.value.trim() === showField(kind, getPath(app.setup, path), app.setup)) {
    input.removeAttribute('aria-invalid');
    return;
  }
  const value = readField(input, app.setup);
  if (value === INVALID) {
    input.setAttribute('aria-invalid', 'true');
    return;
  }
  input.removeAttribute('aria-invalid');
  setPath(app.setup, path, value);
  if (kind === 'color') {
    for (const other of $$(`input[type=color][data-path="${path}"]`)) if (other !== input) other.value = value;
    notify('colors');
    return;
  }
  if (kind === 'range' && input.nextElementSibling?.matches('output')) input.nextElementSibling.textContent = value;
  refreshAfterValue(path);
  notify('plan');
}

function onChange(event) {
  const input = event.target;
  const path = input.dataset?.path;
  if (!path) return;
  if (input.type === 'checkbox' || input.tagName === 'SELECT') {
    if (input.type === 'checkbox') setPath(app.setup, path, input.checked);
    else applySelect(path, input.value);
    rerender(sectionsFor(path));
    notify('plan');
    return;
  }
  const { kind } = input.dataset;
  if (RAW_KINDS.has(kind)) return;
  const value = readField(input, app.setup);
  input.value = showField(kind, value === INVALID ? getPath(app.setup, path) : value, app.setup);
  input.removeAttribute('aria-invalid');
}

function onKeydown(event) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  const input = event.target;
  const { path, kind } = input.dataset ?? {};
  if (!path || !canStep(kind) || input.disabled) return;
  event.preventDefault();
  const value = stepValue(kind, getPath(app.setup, path), app.setup, event.key === 'ArrowUp' ? 1 : -1, event.shiftKey);
  setPath(app.setup, path, value);
  input.value = showField(kind, value, app.setup);
  input.removeAttribute('aria-invalid');
  refreshAfterValue(path);
  notify('plan');
}

function restore(snapshot) {
  app.setup = snapshot;
  renderSetupPanel();
  notify('plan');
}

function focusName(list, index) {
  const name = $(`[data-path="${list}.${index}.name"]`);
  name?.focus();
  name?.select();
}

function addRow(list, row) {
  app.setup[list].push(row);
  rerender([list, 'rules']);
  notify('plan');
  focusName(list, app.setup[list].length - 1);
}

function closeRowMenu() {
  if (rowMenu().matches(':popover-open')) rowMenu().hidePopover();
}

function duplicateRow(list, index) {
  const source = app.setup[list][index];
  const copy = { ...structuredClone(source), id: newId(), name: `${source.name} copy`, color: nextColor(app.setup) };
  app.setup[list].splice(index + 1, 0, copy);
  closeRowMenu();
  rerender([list, 'rules']);
  notify('plan');
  focusName(list, index + 1);
}

function deleteRow(list, index) {
  closeRowMenu();
  const snapshot = structuredClone(app.setup);
  const { setup } = app;
  const row = setup[list][index];
  if (list === 'boxes' && setup.goal.kind === 'box' && setup.goal.box === row.id) setup.goal = retargetGoal(setup, 'volume');
  setup[list].splice(index, 1);
  if (list !== 'pins') {
    const key = list === 'items' ? itemKey(row.id) : boxKey(row.id);
    setup.pins = setup.pins.filter(p => p.item !== key);
  }
  renderSetupPanel();
  notify('plan');
  const left = setup[list].length;
  const next = left ? $(`[data-action="${list === 'pins' ? 'delete' : 'menu'}"][data-list="${list}"][data-index="${Math.min(index, left - 1)}"]`) : null;
  (next ?? $(`[data-action="${ADD_ACTION[list]}"]`))?.focus();
  toast(list === 'pins' ? 'Fixed position removed' : `${row.name || 'Row'} removed`, { label: 'Undo', run: () => restore(snapshot) });
}

function addPin() {
  const { items, boxes, pins } = app.setup;
  const item = items.find(i => i.on);
  const box = boxes.find(b => b.on);
  pins.push({ id: newId(), item: item ? itemKey(item.id) : box ? boxKey(box.id) : '', layer: 'bottom', x: null, y: null, rotate: false });
  rerender(['rules']);
  notify('plan');
}

function movePriority(index, direction) {
  const { order } = app.setup.priorities;
  const target = index + direction;
  if (target < 0 || target >= order.length) return;
  [order[index], order[target]] = [order[target], order[index]];
  rerender(['priorities']);
  const next = $(`[data-action="move"][data-index="${target}"][data-dir="${direction}"]`);
  (next && !next.disabled ? next : $(`[data-action="move"][data-index="${target}"][data-dir="${-direction}"]`))?.focus();
  notify('plan');
}

function renderRowMenu(list, index) {
  const row = app.setup[list][index];
  const path = `${list}.${index}`;
  const check = (key, iconName, text) => `<label class="check">${icon(iconName)}<span>${text}</span>`
    + `<input type="checkbox" data-path="${path}.${key}" ${row[key] ? 'checked' : ''}></label>`;
  const limits = `<div class="minmax">`
    + labeled('Min', field(`${path}.min`, 'optCount', { label: 'Use at least', placeholder: '0' }))
    + labeled('Max', field(`${path}.max`, 'optCount', { label: 'Use at most', placeholder: '∞' }))
    + '</div>';
  const aligns = [['any', 'Any way'], ['along', 'Along the space'], ['across', 'Across the space']];
  const align = `<label class="check">${icon('rotate')}<span>L side runs</span>`
    + `<select class="cell" data-path="${path}.align">${aligns.map(([value, text]) => `<option value="${value}" ${row.align === value ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
  rowMenu().innerHTML = `
    ${check('upright', 'upright', 'Keep upright')}
    ${align}
    ${list === 'items' ? check('noStack', 'nostack', 'Nothing on top') : limits}
    <hr>
    <button type="button" data-action="duplicate" data-list="${list}" data-index="${index}">${icon('copy')}Duplicate</button>
    <button type="button" class="danger" data-action="delete" data-list="${list}" data-index="${index}">${icon('trash')}Delete</button>`;
}

function toggleRowMenu(button, list, index) {
  const menu = rowMenu();
  const target = `${list}.${index}`;
  if (menu.dataset.for === target && performance.now() - menuClosedAt < 300) return;
  closeRowMenu();
  renderRowMenu(list, index);
  menu.dataset.for = target;
  menu.showPopover();
  anchorPopover(menu, button);
  markExpanded(button);
  $('input, button', menu)?.focus();
}

function followAnchor() {
  const menu = rowMenu();
  if (!menu.matches(':popover-open')) return;
  const anchor = menuButton(...menu.dataset.for.split('.'));
  const box = anchor?.getBoundingClientRect();
  if (!box || box.bottom < 0 || box.top > innerHeight) closeRowMenu();
  else anchorPopover(menu, anchor);
}

const ACTIONS = {
  'add-item': () => addRow('items', newItem(app.setup)),
  'add-box': () => addRow('boxes', newBox(app.setup)),
  'add-pin': addPin,
  menu: ({ button, list, index }) => toggleRowMenu(button, list, index),
  duplicate: ({ list, index }) => duplicateRow(list, index),
  delete: ({ list, index }) => deleteRow(list, index),
  move: ({ button, index }) => movePriority(index, Number(button.dataset.dir)),
  units: ({ value }) => {
    app.setup.units = value;
    renderSetupPanel();
    notify('display');
  },
  mode: ({ value }) => {
    app.setup.priorities.mode = value;
    rerender(['priorities']);
    notify('plan');
  },
  effort: ({ value }) => {
    app.setup.effort = value;
    rerender(['priorities']);
    notify('plan');
  },
};

function onClick(event) {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const { action, list, value } = button.dataset;
  ACTIONS[action]?.({ button, list, value, index: Number(button.dataset.index) });
}

export function initSetupPanel(state, { onEdit, onViewChange }) {
  app = state;
  notify = onEdit;
  const root = $('#setup');
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('scroll', followAnchor, { capture: true, passive: true });
  root.addEventListener('keydown', onKeydown);
  root.addEventListener('click', onClick);
  rowMenu().addEventListener('toggle', event => {
    if (event.newState !== 'closed') return;
    menuClosedAt = performance.now();
    if (rowMenu().matches(':popover-open')) return;
    markExpanded(null);
    const anchor = menuButton(...(rowMenu().dataset.for ?? '').split('.'));
    if (!document.activeElement || document.activeElement === document.body) anchor?.focus();
  });
  for (const details of $$('details.section', root)) {
    const name = details.dataset.section;
    if (name in app.view.open) details.open = app.view.open[name];
    details.addEventListener('toggle', () => {
      app.view.open[name] = details.open;
      onViewChange();
    });
  }
  renderSetupPanel();
}
