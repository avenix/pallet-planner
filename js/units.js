const CM_PER_INCH = 2.54;
const LITERS_PER_CUBIC_FOOT = 28.316846592;

const SYSTEMS = {
  cm: { length: 'cm', volume: 'L', cmPerUnit: 1, litersPerUnit: 1, volumeDigits: 0 },
  in: { length: 'in', volume: 'ft³', cmPerUnit: CM_PER_INCH, litersPerUnit: LITERS_PER_CUBIC_FOOT, volumeDigits: 1 },
};

const system = units => SYSTEMS[units] || SYSTEMS.cm;

export const lengthUnit = units => system(units).length;
export const volumeUnit = units => system(units).volume;
export const lengthToUnit = (cm, units) => cm / system(units).cmPerUnit;
export const lengthFromUnit = (value, units) => value * system(units).cmPerUnit;
export const volumeToUnit = (liters, units) => liters / system(units).litersPerUnit;
export const volumeFromUnit = (value, units) => value * system(units).litersPerUnit;

export function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export const inputLength = (cm, units) => round(lengthToUnit(cm, units), units === 'in' ? 2 : 1);
export const inputVolume = (liters, units) => round(volumeToUnit(liters, units), 1);

const formatters = new Map();
export function formatNumber(value, digits = 0) {
  if (!formatters.has(digits)) formatters.set(digits, new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }));
  return formatters.get(digits).format(value);
}

export const formatLength = (cm, units, digits = 1) => `${formatNumber(lengthToUnit(cm, units), digits)} ${lengthUnit(units)}`;

function formatLengths(values, units, digits) {
  return `${values.map(v => formatNumber(lengthToUnit(v, units), digits)).join(' × ')} ${lengthUnit(units)}`;
}

export const formatDims = ({ l, w, h }, units, digits = 1) => formatLengths([l, w, h], units, digits);
export const formatFootprint = ({ l, w }, units, digits = 1) => formatLengths([l, w], units, digits);
const formatVolumeValue = (liters, units, digits = system(units).volumeDigits) => formatNumber(volumeToUnit(liters, units), digits);

export function formatVolume(liters, units, digits = system(units).volumeDigits) {
  return `${formatVolumeValue(liters, units, digits)} ${volumeUnit(units)}`;
}
