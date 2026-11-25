import { $, $$, esc, toast, initTooltips, initMenu } from './dom.js';
import { loadSetup, saveSetup, loadView, saveView, loadTheme, saveTheme } from './storage.js';
import { EXAMPLES, exampleSetup } from './model.js';
import { formatNumber } from './units.js';
import { initSetupPanel, renderSetupPanel } from './setup-panel.js';
import { initResults, renderSummary, renderLayers, setStatus, setProgress } from './results.js';
import { createView3D, CAMERA_HOME } from './view3d.js';
import { drawSideView } from './drawings.js';
import { refreshTheme } from './canvas.js';
import { exportCsv, exportPng, saveSetupFile, readSetupFile } from './exporters.js';

const VIEW_DEFAULTS = {
  ...CAMERA_HOME,
  labels: 'items',
  opacity: 0.75,
  explode: 0,
  padding: true,
  pane: 'setup',
  open: { space: true, items: true, boxes: true, rules: false, priorities: false },
};
const SAVED_VIEW = Object.keys(VIEW_DEFAULTS);
const REPLAN_DELAY_MS = 300;

const app = {
  setup: loadSetup(),
  view: { ...loadView(VIEW_DEFAULTS), highlight: -1 },
  result: null,
  current: null,
};

let worker = null;
let busy = false;
let runId = 0;
let replanTimer = 0;

const persistView = () => saveView(app.view, SAVED_VIEW);

const view3d = createView3D($('#view3d'), app, {
  onViewChange: persistView,
  onReset: () => {
    $('#explode').value = app.view.explode;
    persistView();
    if (app.current) drawViews();
  },
});

function drawSide() {
  const plan = app.current?.plan;
  const canvas = $('#sideView');
  if (plan) drawSideView(canvas, { setup: app.setup, plan, width: canvas.parentElement.clientWidth - 32, highlight: app.view.highlight });
}

function drawViews() {
  view3d.draw();
  drawSide();
  renderLayers(app);
}

function renderResults() {
  renderSummary(app);
  drawViews();
}

function startWorker() {
  const next = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  next.addEventListener('error', event => {
    next.terminate();
    if (worker === next) worker = null;
    busy = false;
    setStatus({ text: 'The optimizer stopped. Change any value to try again.', error: true });
    console.error(event.message);
  });
  return next;
}

function optimize() {
  clearTimeout(replanTimer);
  if (busy) {
    worker.terminate();
    worker = null;
  }
  worker ??= startWorker();
  const id = ++runId;
  busy = true;
  setStatus({ busy: true, text: 'Optimizing…' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'done') busy = false;
    if (id !== runId) return;
    if (data.type === 'progress') {
      setProgress(`${formatNumber(data.evaluated)} mixes`);
      return;
    }
    app.result = data.result;
    app.current = data.result.best;
    app.view.highlight = -1;
    renderResults();
    setStatus({ text: `${formatNumber(data.result.evaluated)} mixes tried` });
  };
  worker.postMessage({ setup: app.setup });
}

function scheduleOptimize() {
  clearTimeout(replanTimer);
  runId++;
  setStatus({ busy: true, text: 'Optimizing…' });
  replanTimer = setTimeout(optimize, REPLAN_DELAY_MS);
}

function onEdit(scope) {
  saveSetup(app.setup);
  if (scope === 'plan') scheduleOptimize();
  else if (!app.current) return;
  else if (scope === 'colors') drawViews();
  else renderResults();
}

function useSetup(setup) {
  app.setup = setup;
  saveSetup(setup);
  renderSetupPanel();
  optimize();
}

function replaceSetup(next, message) {
  const previous = app.setup;
  useSetup(next);
  toast(message, { label: 'Undo', run: () => useSetup(previous) });
}

function initExamples() {
  const menu = $('#examplesMenu');
  menu.innerHTML = EXAMPLES.map(e => `<button type="button" data-example="${e.id}">${esc(e.name)}</button>`).join('');
  initMenu($('#examplesBtn'), menu);
  menu.addEventListener('click', event => {
    const example = EXAMPLES.find(e => e.id === event.target.closest('[data-example]')?.dataset.example);
    if (!example) return;
    menu.hidePopover();
    replaceSetup({ ...exampleSetup(example.id), units: app.setup.units }, `Loaded “${example.name}”`);
  });
}

function initExport() {
  const menu = $('#exportMenu');
  const actions = {
    png: () => exportPng(app),
    csv: () => exportCsv(app),
    print: () => window.print(),
    save: () => saveSetupFile(app.setup),
    open: () => $('#openFile').click(),
  };
  initMenu($('#exportBtn'), menu);
  menu.addEventListener('click', event => {
    const action = actions[event.target.closest('[data-export]')?.dataset.export];
    if (!action) return;
    menu.hidePopover();
    action();
  });
  $('#openFile').addEventListener('change', async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      replaceSetup(await readSetupFile(file), `Opened ${file.name}`);
    } catch {
      toast('That file is not a Pallet Planner setup.');
    }
  });
}

function applyTheme(name) {
  document.documentElement.dataset.theme = name;
  $('#themeBtn use').setAttribute('href', name === 'dark' ? '#i-sun' : '#i-moon');
  refreshTheme();
  if (app.current) drawViews();
}

function initTheme() {
  const root = document.documentElement;
  applyTheme(root.dataset.theme === 'dark' ? 'dark' : 'light');
  $('#themeBtn').addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    saveTheme(next);
    applyTheme(next);
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', event => {
    if (!loadTheme()) applyTheme(event.matches ? 'dark' : 'light');
  });
  let themeBeforePrint = null;
  addEventListener('beforeprint', () => {
    themeBeforePrint = root.dataset.theme;
    document.body.dataset.pane = 'plan';
    if (themeBeforePrint === 'dark') applyTheme('light');
    else if (app.current) drawViews();
  });
  addEventListener('afterprint', () => {
    document.body.dataset.pane = app.view.pane;
    if (themeBeforePrint === 'dark') applyTheme('dark');
    else if (app.current) drawViews();
    themeBeforePrint = null;
  });
}

function setPane(pane) {
  app.view.pane = pane;
  document.body.dataset.pane = pane;
  for (const tab of $$('.panes [data-pane]')) tab.setAttribute('aria-selected', String(tab.dataset.pane === pane));
  if (pane === 'plan' && app.current) requestAnimationFrame(drawViews);
}

function initViewControls() {
  const { view } = app;
  const labels = $('#labelMode'), opacity = $('#opacity'), explode = $('#explode'), padding = $('#paddingBtn');
  labels.value = view.labels;
  opacity.value = view.opacity;
  explode.value = view.explode;
  padding.setAttribute('aria-pressed', String(view.padding));
  const update = change => {
    change();
    view3d.requestDraw();
    persistView();
  };
  labels.addEventListener('change', () => update(() => { view.labels = labels.value; }));
  opacity.addEventListener('input', () => update(() => { view.opacity = Number(opacity.value); }));
  explode.addEventListener('input', () => update(() => { view.explode = Number(explode.value); }));
  padding.addEventListener('click', () => update(() => {
    view.padding = !view.padding;
    padding.setAttribute('aria-pressed', String(view.padding));
  }));
  $('#resetViewBtn').addEventListener('click', view3d.reset);
  for (const tab of $$('.panes [data-pane]')) {
    tab.addEventListener('click', () => {
      setPane(tab.dataset.pane);
      persistView();
    });
  }
  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (!width || width === lastWidth) return;
    lastWidth = width;
    if (app.current) requestAnimationFrame(drawViews);
  }).observe($('#plan'));
}

initTooltips();
initTheme();
initExamples();
initExport();
initViewControls();
initSetupPanel(app, { onEdit, onViewChange: persistView });
initResults(app, {
  onOptionChange: index => {
    app.current = app.result.alternatives[index];
    app.view.highlight = -1;
    renderResults();
  },
  onHighlight: index => {
    app.view.highlight = index;
    drawViews();
  },
});
setPane(app.view.pane);
saveSetup(app.setup);
renderSummary(app);
optimize();
