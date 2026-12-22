export const PAGE_SIZE = 100;

/** The newest whole days that hold at least `limit` sessions between them. A day
 *  is never cut in two: its header carries the day's total. */
export function firstDays(grouped, limit) {
  const shown = [];
  let count = 0;
  for (const day of grouped) {
    if (count >= limit) break;
    shown.push(day);
    count += day[1].length;
  }
  return shown;
}
