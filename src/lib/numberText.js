// StudyDesk#515 — numbers typed as text. `<input type="number">` drops a comma
// on a device whose language writes decimals with a dot, so "0,5" was saved as
// 5. Dot and comma both work here, whatever the app or device language.

// Arabic-Indic, Eastern Arabic, Devanagari and full-width digits.
const DIGIT_ZEROS = [0x660, 0x6f0, 0x966, 0xff10];
const ascii = (s) => String(s)
  .replace(/[٠-٩۰-۹०-९０-９]/g, (d) => {
    const c = d.charCodeAt(0);
    return String(c - DIGIT_ZEROS.find((z) => c >= z && c <= z + 9));
  })
  .replace(/[٫，]/g, ',')
  .replace(/．/g, '.')
  .replace(/−/g, '-');

/** What a number field may hold while being typed, or null to refuse it. */
export function cleanNumberText(raw, signed) {
  const s = ascii(raw).trim();
  return (signed ? /^-?\d*([.,]\d*)?$/ : /^\d*([.,]\d*)?$/).test(s) ? s : null;
}

/** The number in `text`, or NaN. Never a different number than the one shown. */
export function parseDecimal(text) {
  if (typeof text === 'number') return text;
  const s = ascii(text ?? '').trim().replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

/** For whole-number fields: "8,5" is not one, and never 85 or 8. */
export function parseWhole(text) {
  const n = parseDecimal(text);
  return Number.isInteger(n) ? n : NaN;
}

/** The arrow keys, as a number input steps: to the next step, within limits. */
export function stepText(text, dir, { min, max, step = 1 } = {}) {
  const by = Number(step) || 1;
  const lo = min === undefined ? -Infinity : Number(min);
  const hi = max === undefined ? Infinity : Number(max);
  const base = Number.isFinite(lo) ? lo : 0;
  const current = parseDecimal(text);
  const n = Number.isFinite(current) ? current : 0;
  const k = (n - base) / by;
  const onStep = Math.abs(k - Math.round(k)) < 1e-6;
  let next = base + by * (onStep ? Math.round(k) + dir : dir > 0 ? Math.ceil(k) : Math.floor(k));
  if (next < lo) next = lo;
  if (next > hi) next = base + by * Math.floor((hi - base) / by + 1e-6);
  // An arrow never moves the other way.
  if (Number.isFinite(current) && (next - current) * dir < 0) return String(text);
  const out = String(Math.round(next * 1e6) / 1e6);
  return String(text).includes(',') ? out.replace('.', ',') : out;
}
