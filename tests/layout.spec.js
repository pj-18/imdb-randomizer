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
