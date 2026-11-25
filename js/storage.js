import { normalizeSetup, defaultSetup } from './model.js';

const KEYS = {
  setup: 'pallet-planner:setup',
  legacySetup: 'pallet-planner:local',
  view: 'pallet-planner:view:v3',
  theme: 'pallet-planner:theme',
};

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export function loadSetup() {
  const saved = read(KEYS.setup) ?? read(KEYS.legacySetup);
  return saved ? normalizeSetup(saved) : defaultSetup();
}

export const saveSetup = setup => write(KEYS.setup, setup);

export function loadView(defaults) {
  const saved = read(KEYS.view) ?? {};
  const view = structuredClone(defaults);
  for (const key of Object.keys(defaults)) {
    if (typeof saved[key] === typeof defaults[key] && saved[key] !== null) view[key] = saved[key];
  }
  return view;
}

export function saveView(view, keys) {
  write(KEYS.view, Object.fromEntries(keys.map(key => [key, view[key]])));
}

export function loadTheme() {
  try {
    return localStorage.getItem(KEYS.theme);
  } catch {
    return null;
  }
}

export function saveTheme(theme) {
  try {
    localStorage.setItem(KEYS.theme, theme);
  } catch {
    return;
  }
}
