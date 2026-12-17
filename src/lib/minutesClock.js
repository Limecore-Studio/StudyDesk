/** 495 → "08:15". A wall-clock position on the grid, not a duration.
 *  Deliberately not locale-formatted: this labels a row of a 24-hour grid
 *  whose gutter is already numeric, and a 12-hour "8:15 AM" beside an "08"
 *  gutter reads as two different clocks. */
export function minutesClock(mins) {
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}
