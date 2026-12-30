import { test, expect, movies, open, allWatchedExcept, spinAndLand } from './site.js';

const SIZES = [
  [320, 568],
  [390, 844],
  [667, 375],
  [740, 360],
  [844, 390],
  [1024, 768],
  [1440, 900],
];

// The film most likely to run out of room.
const longest = movies.reduce((a, b) => (b.title.length > a.title.length ? b : a));

// At the device's own pixel density, which the other tests skip for speed: a style can apply to high-density
// screens only, and these are the tests that would see it move something.
test.use({
  deviceScaleFactor: async ({}, use, testInfo) => use(testInfo.project.metadata.nativeDensity),
});

for (const [width, height] of SIZES) {
  test(`the picked title is in the clear at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, { saved: allWatchedExcept(longest) });
    await spinAndLand(page);

    // Line by line: the middle of a title in two lines can fall between them.
    const covered = () =>
      page.locator('#result-title').evaluate((title) =>
        [...title.getClientRects()]
          .map((line) =>
            document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2)
          )
          .filter((top) => top !== title)
          .map((top) => top?.id || top?.className || 'off screen')
      );
    await expect.poll(covered, { message: 'what is on top of the title' }).toEqual([]);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow, 'sideways overflow in px').toBeLessThanOrEqual(0);
  });
}

// The director and genres sit under the title on a phone, and follow the plot on a wider screen. Run on the
// film with the most of both to fit.
const credits = (movie) => `${movie.directors.join(', ')}${movie.genres.join(', ')}`.length;
const fullest = movies.reduce((a, b) => (credits(b) > credits(a) ? b : a));

for (const [width, height, phone] of [
  [320, 568, true],
  [390, 844, true],
  [667, 375, true],
  [1440, 900, false],
]) {
  test(`the director and genres are in place at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, { saved: allWatchedExcept(fullest) });
    await spinAndLand(page);

    await expect(page.locator('#result-directors')).toHaveText(
      `Directed by ${fullest.directors.join(', ')}`
    );
    await expect(page.locator('#result-genres')).toHaveText(fullest.genres.join(', '));

    const box = (selector) => page.locator(selector).boundingBox();
    const [name, meta, poster, stars, plot] = await Promise.all(
      ['#result-name', '.pick__meta', '#result-frame', '.pick__rating', '#result-plot'].map(box)
    );

    if (!phone) {
      expect(meta.y, 'below the plot').toBeGreaterThanOrEqual(plot.y + plot.height);
      return;
    }
    expect(meta.y, 'below the title').toBeGreaterThanOrEqual(name.y + name.height);
    expect(meta.x, 'beside the poster').toBeGreaterThanOrEqual(poster.x + poster.width);
    expect(stars.y, 'clear of the stars').toBeGreaterThanOrEqual(meta.y + meta.height);
  });
}
