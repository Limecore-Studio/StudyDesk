// v1.24 polish kit — the decisions the kit's components make, kept free of
// React so they can be tested in Node (vitest runs without a DOM here).
// The API the components expose is in the Limecore notes
// (v124-polish-kit-api.md); NCC and LimeLog build the same pieces.

import { addDays, parseLocalDate, toLocalISO } from '../dates.js';

/** Design pass 2 (B2): a picker with more than ten options gets a search field. */
export const SEARCH_ABOVE = 10;
export const needsSearch = (options) => (options?.length || 0) > SEARCH_ABOVE;

/** Options whose label contains every word of `query`, ignoring case and accents. */
export function filterOptions(options, query) {
  const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return options;
  return options.filter((o) => { const l = fold(o.label); return words.every((w) => l.includes(w)); });
}

/**
 * Keyboard movement through a menu or list: ArrowUp/ArrowDown wrap, Home/End
 * jump, disabled items are skipped. Returns the new index, or `current` when
 * the key is not a movement key or nothing is enabled.
 */
export function moveIndex(items, current, key) {
  const n = items.length;
  const enabled = (i) => i >= 0 && i < n && !items[i]?.disabled;
  if (!n || !items.some((_, i) => enabled(i))) return current;
  const scan = (from, step) => {
    for (let k = 0, i = from; k < n; k++, i = (i + step + n) % n) if (enabled(i)) return i;
    return current;
  };
  if (key === 'ArrowDown') return scan(current < 0 ? 0 : (current + 1) % n, 1);
  if (key === 'ArrowUp') return scan(current < 0 ? n - 1 : (current - 1 + n) % n, -1);
  if (key === 'Home') return scan(0, 1);
  if (key === 'End') return scan(n - 1, -1);
  return current;
}

/** The quick chips above a date grid: today, tomorrow, a week from today. */
export function quickDates(today = toLocalISO(new Date())) {
  return [
    { id: 'today', value: today },
    { id: 'tomorrow', value: addDays(today, 1) },
    { id: 'nextWeek', value: addDays(today, 7) },
  ];
}

/**
 * A date field's value (B2): weekday, day and month, with the year only when
 * it is not this year. "Fri, 18 Dec" / "pe 18. jouluk." / "Fri, 18 Dec 2027".
 */
export function fieldDate(iso, locale, now = new Date()) {
  if (!iso) return '';
  const d = parseLocalDate(iso);
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString(locale, opts);
}

/** True when a form's values differ from what it opened with. */
export function isDirty(initial, current) {
  const norm = (v) => JSON.stringify(v ?? null, (_, x) => (x === undefined ? null : x));
  if (initial === current) return false;
  if (!initial || !current || typeof initial !== 'object') return norm(initial) !== norm(current);
  const keys = new Set([...Object.keys(initial), ...Object.keys(current)]);
  for (const k of keys) if (norm(initial[k]) !== norm(current[k])) return true;
  return false;
}

/** A stepper's next value, clamped; also whether each button is at its bound. */
export function stepValue(value, delta, min = -Infinity, max = Infinity) {
  const v = Math.min(max, Math.max(min, (Number(value) || 0) + delta));
  return { value: v, atMin: v <= min, atMax: v >= max };
}

/** The first key in `order` with an error message, for "focus the first error". */
export function firstError(errors, order = Object.keys(errors || {})) {
  return order.find((k) => errors?.[k]) ?? null;
}

/** The container a Sheet uses: a bottom sheet on the phone, a centred dialog wider up; a side sheet stays a sheet on the phone. */
export function resolveVariant(variant, tier) {
  if (variant === 'popover') return variant;
  if (variant && variant !== 'auto') return tier === 'phone' && (variant === 'dialog' || variant === 'side') ? 'sheet' : variant;
  return tier === 'phone' ? 'sheet' : 'dialog';
}

/**
 * Picking a menu item: close the menu and give focus back to its anchor
 * first, then run the action. The other way round, an action that opens the
 * confirm dialog saved the menu item as its opener, the item then unmounted,
 * and focus was lost when the confirm closed (found in NCC's browser check).
 */
export function pickItem(item, close) {
  if (!item || item.disabled) return false;
  close();
  item.onSelect();
  return true;
}
