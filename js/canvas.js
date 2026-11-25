export const WOOD = '#c8a171';
export const WOOD_DARK = '#a9855a';

let palette = null;

function readTheme() {
  const css = getComputedStyle(document.documentElement);
  const value = name => css.getPropertyValue(name).trim();
  return {
    font: value('--font') || 'sans-serif',
    ink: value('--ink'),
    muted: value('--muted'),
    tick: value('--c-tick'),
    lead: value('--c-lead'),
    guide: value('--c-guide'),
    warn: value('--warn'),
    panel: value('--panel'),
    bubble: value('--c-bubble'),
    floor: value('--c-floor'),
    deck: value('--c-deck'),
  };
}

export const theme = () => (palette ??= readTheme());
export const refreshTheme = () => { palette = null; };

export function sizeCanvas(canvas, width, height) {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  return g;
}

const rgb = hex => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

export function shade(hex, factor) {
  let [r, g, b] = rgb(hex);
  if (factor >= 1) {
    const t = factor - 1;
    r += (255 - r) * t; g += (255 - g) * t; b += (255 - b) * t;
  } else {
    r *= factor; g *= factor; b *= factor;
  }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

export function inkFor(hex) {
  const [r, g, b] = rgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1b2130' : '#ffffff';
}
