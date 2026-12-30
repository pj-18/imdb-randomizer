import { test, expect, movies, open, inList, press, watchedCount } from './site.js';

const [newest, middle, oldest, extra] = movies;
const unwatch = (page, film) => page.locator(`#history [aria-label=${JSON.stringify(`Unwatch ${film.title}`)}]`);

test('Unwatch hands focus to the next row, the last row, then the tab', async ({ page }) => {
  await open(page, { saved: { [newest.id]: 3e12, [middle.id]: 2e12, [oldest.id]: 1e12 } });
  await page.locator('#tab-history').click();

  await unwatch(page, middle).focus();
  await page.keyboard.press('Enter');
  await expect(unwatch(page, oldest)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(unwatch(page, newest)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#tab-history')).toBeFocused();
});

test('focus stays on its row when another tab changes the list', async ({ page, context }) => {
  await open(page, { saved: { [newest.id]: 3e12, [middle.id]: 2e12 } });
  await page.locator('#tab-history').click();
  await unwatch(page, middle).focus();

  const other = await open(await context.newPage());
  await press(inList(other, extra));
  await expect(watchedCount(page)).toHaveText('3');
  expect(await page.evaluate(() => document.activeElement.getAttribute('aria-label'))).toBe(
    `Unwatch ${middle.title}`
  );
});

test('Clear filters hands focus to the first filter', async ({ page }) => {
  await open(page);
  await press(page.locator('#genre-filters button').first());
  await page.locator('#clear-filters').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#clear-filters')).toBeHidden();
  await expect(page.locator('#genre-open')).toBeFocused();
});
