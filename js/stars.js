/**
 * Ratings drawn as stars. Ported from src/lib/stars.ts in the urstrulypj repo: a row is one element,
 * a star shape repeated by a CSS mask (.star-row in styles.css, which uses the same numbers) and cut
 * to length, so a half star is the left half of the last one.
 */

/** Star size, and the distance from one star to the next, in em. */
const STAR = 0.9;
const STEP = 0.98;

/** @param {number} rating 0.5 to 5. Decoration only: say the rating in words beside it. */
export function starRow(rating) {
  const full = Math.floor(rating);
  const width = rating % 1 ? full * STEP + STAR / 2 : full * STEP - (STEP - STAR);
  const row = document.createElement('i');
  row.className = 'star-row';
  row.style.width = `${Number(width.toFixed(3))}em`;
  row.setAttribute('aria-hidden', 'true');
  return row;
}
