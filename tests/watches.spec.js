/** How often PJ has watched the film that is open. */

import { test, expect, movies, open, allWatchedExcept, spinAndLand } from './site.js';

const [first] = movies;

for (const [when, watches, watchedBefore, says] of [
  ['the list has no count yet', undefined, undefined, null],
  ['it was watched once', 1, false, null],
  ['it was watched twice', 2, false, 'PJ watched it twice'],
  ['it was watched five times', 5, false, 'PJ watched it 5 times'],
  ['the only viewing logged was a rewatch', 1, true, 'PJ watched it at least twice'],
  ['every viewing logged was a rewatch', 5, true, 'PJ watched it at least 6 times'],
]) {
  test(when, async ({ page }) => {
    // The real counts change with the diary, so the first film is given the one under test.
    await page.route('**/movies.json', async (route) => {
      const list = await (await route.fetch()).json();
      Object.assign(list.movies[0], { watches, watchedBefore });
      await route.fulfill({ json: list });
    });
    await open(page, { saved: allWatchedExcept(first) });
    await spinAndLand(page);

    const line = page.locator('#result-watches');
    if (says) await expect(line).toHaveText(says);
    else await expect(line).toBeHidden();
  });
}
