import { decadeOf } from '../js/data.js';
import { test, expect, movies, open, spin, spinAndLand, stage } from './site.js';

// A phone has the three filters and the spin button in one row.

const PHONES = [
  [320, 568],
  [360, 740],
  [390, 844],
  [430, 932],
  [667, 375],
];

const BUTTONS = ['#genre-open', '#decade-open', '#language-open', '#spin'];

/** Two of the films' values for this, so that the filters chosen still match some film. */
const two = (values) => [...new Set(values)].slice(0, 2);
const film = movies.find((m) => m.genres.length > 1);
const other = movies.find((m) => m.language !== film.language);

async function choose(page, panel, values) {
  await page.locator(`#${panel}-open`).click();
  for (const value of values) {
    await page.locator(`#${panel}-panel [data-filter-value="${value}"]`).click();
  }
  await page.locator(`#${panel}-panel .panel__done`).click();
}

/** Where each button is, and whether its words are cut short. */
const layout = (page) =>
  page.evaluate(
    (selectors) =>
      selectors.map((selector) => {
        const button = document.querySelector(selector);
        const words = button.querySelector('.chip__text') ?? button;
        const { x, y, width, height } = button.getBoundingClientRect();
        return { selector, x, y, width, height, cut: words.scrollWidth > words.clientWidth };
      }),
    BUTTONS
  );

async function expectOneRow(page) {
  const boxes = await layout(page);
  for (const [i, box] of boxes.entries()) {
    expect(box.y, `${box.selector} in the row`).toBeCloseTo(boxes[0].y, 0);
    expect(box.height, `${box.selector} tall enough to tap`).toBeGreaterThanOrEqual(44);
    expect(box.cut, `${box.selector} words cut short`).toBe(false);
    if (i) {
      const before = boxes[i - 1];
      expect(box.x, `${box.selector} clear of ${before.selector}`).toBeGreaterThanOrEqual(
        before.x + before.width
      );
    }
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, 'sideways overflow in px').toBeLessThanOrEqual(0);
  return boxes;
}

for (const [width, height] of PHONES) {
  test(`the filters and the spin button share a row at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const before = await expectOneRow(page);

    await choose(page, 'genre', film.genres.slice(0, 2));
    await choose(page, 'decade', [decadeOf(film.year)]);
    await choose(page, 'language', two([film.language, other.language]));
    await expect(page.locator('#genre-open')).toHaveText('2 genres');
    await expect(page.locator('#language-open')).toHaveText('2 languages');
    const after = await expectOneRow(page);

    // Choosing moves nothing under the thumb, though "Clear filters" has appeared.
    expect(after.at(-1).y).toBeCloseTo(before.at(-1).y, 0);
    expect(after.at(-1).width).toBeCloseTo(before.at(-1).width, 0);
    await page.locator('#clear-filters').click();
    await expect(page.locator('#genre-open')).toHaveText('Any genre');

    await spinAndLand(page);
    await expectOneRow(page);
    await expect(spin(page)).toBeInViewport();
  });
}

test('the filters name their choices again when a phone turns into a wide screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const genres = film.genres.slice(0, 2);
  await choose(page, 'genre', genres);
  await expect(page.locator('#genre-open')).toHaveText('2 genres');

  await page.setViewportSize({ width: 1024, height: 768 });
  for (const genre of genres) await expect(page.locator('#genre-open')).toContainText(genre);
  await expect(stage(page)).toHaveAttribute('data-stage', 'idle');
});
