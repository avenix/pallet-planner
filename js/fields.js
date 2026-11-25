import { lengthFromUnit, lengthToUnit, inputLength, volumeFromUnit, volumeToUnit, inputVolume, round } from './units.js';
import { MAX_LENGTH, MAX_QUANTITY } from './model.js';
import { esc } from './dom.js';

export const INVALID = Symbol('invalid');

const NUMBER = /^\d*(?:[.,]\d*)?$/;
const GROUPED = /^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/;

function parseNumber(text) {
  const trimmed = String(text ?? '').trim();
  if (GROUPED.test(trimmed)) return parseFloat(trimmed.replaceAll(',', ''));
  if (!/\d/.test(trimmed) || !NUMBER.test(trimmed)) return null;
  return parseFloat(trimmed.replace(',', '.'));
}

const blank = text => String(text).trim() === '';
const atLeast = (min, value) => (value !== null && value >= min ? value : INVALID);
const positive = value => (value !== null && value > 0 ? value : INVALID);
const showLength = (value, setup) => inputLength(value, setup.units);

function toLength(value, setup) {
  if (value === INVALID) return INVALID;
  const cm = lengthFromUnit(value, setup.units);
  return cm <= MAX_LENGTH ? cm : INVALID;
}

function readCount(text) {
  const value = parseNumber(text);
  return value !== null && Number.isInteger(value) && value <= MAX_QUANTITY ? value : INVALID;
}

const KINDS = {
  text: { read: text => text, show: value => value },
  color: { read: text => text, show: value => value },
  range: { read: text => Number(text), show: value => value },
  length: { read: (text, setup) => toLength(positive(parseNumber(text)), setup), show: showLength },
  length0: { read: (text, setup) => toLength(atLeast(0, parseNumber(text)), setup), show: showLength },
  optLength: {
    read: (text, setup) => (blank(text) ? null : toLength(atLeast(0, parseNumber(text)), setup)),
    show: (value, setup) => (value === null ? '' : showLength(value, setup)),
  },
  count: { read: readCount, show: value => value },
  optCount: { read: text => (blank(text) ? null : readCount(text)), show: value => value ?? '' },
  amount: {
    read: (text, setup) => {
      const value = atLeast(0, parseNumber(text));
      return value === INVALID || setup.goal.kind !== 'volume' ? value : volumeFromUnit(value, setup.units);
    },
    show: (value, setup) => (setup.goal.kind === 'volume' ? inputVolume(value, setup.units) : round(value, 2)),
  },
  percent: {
    read: text => {
      const value = parseNumber(text);
      return value !== null && value >= 50 && value <= 100 ? value / 100 : INVALID;
    },
    show: value => round(value * 100, 1),
  },
};

export const readField = (input, setup) => KINDS[input.dataset.kind].read(input.value, setup);
export const showField = (kind, value, setup) => String(KINDS[kind].show(value, setup));

export function getPath(target, path) {
  return path.split('.').reduce((node, key) => node?.[key], target);
}

export function setPath(target, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const node = keys.reduce((n, key) => n?.[key], target);
  if (node) node[last] = value;
}

export function fieldHtml(setup, path, kind, { label, placeholder = '', cls = '', disabled = false } = {}) {
  const numeric = kind !== 'text';
  const value = showField(kind, getPath(setup, path), setup);
  return `<input class="cell ${numeric ? 'num' : ''} ${cls}" type="text" inputmode="${numeric ? 'decimal' : 'text'}"`
    + ` autocomplete="off" spellcheck="false" data-path="${path}" data-kind="${kind}" value="${esc(value)}"`
    + ` aria-label="${esc(label)}" placeholder="${esc(placeholder)}"${disabled ? ' disabled' : ''}>`;
}

const LENGTH_KINDS = new Set(['length', 'length0', 'optLength']);
const STEPPABLE = new Set([...LENGTH_KINDS, 'count', 'optCount', 'amount', 'percent']);

export const canStep = kind => STEPPABLE.has(kind);

export function stepValue(kind, stored, setup, direction, big) {
  const delta = direction * (big ? 10 : 1);
  if (LENGTH_KINDS.has(kind)) {
    const next = lengthToUnit(stored ?? 0, setup.units) + delta;
    return Math.min(MAX_LENGTH, lengthFromUnit(Math.max(kind === 'length' ? 0.1 : 0, next), setup.units));
  }
  if (kind === 'percent') return Math.min(100, Math.max(50, Math.round(stored * 100) + 5 * delta)) / 100;
  if (kind === 'amount' && setup.goal.kind === 'volume') {
    return volumeFromUnit(Math.max(0, volumeToUnit(stored, setup.units) + delta), setup.units);
  }
  return Math.min(MAX_QUANTITY, Math.max(0, Math.round((stored ?? 0) + delta)));
}
