import { test, expect, movies, open, inList, inWatched, press, watchedCount } from './site.js';

// Best rated first, the order the list shows them in.
const [first, second, third, extra] = movies;

test('unwatching hands focus to the next film, the last film, then the tab', async ({ page }) => {
  await open(page, { saved: { [first.id]: 1e12, [second.id]: 2e12, [third.id]: 3e12 } });
  await page.locator('#tab-history').click();

  await inWatched(page, second).focus();
  await page.keyboard.press('Enter');
  await expect(inWatched(page, third)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(inWatched(page, first)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#tab-history')).toBeFocused();
});

test('focus stays on its film when another tab changes the list', async ({ page, context }) => {
  await open(page, { saved: { [first.id]: 3e12, [second.id]: 2e12 } });
  await page.locator('#tab-history').click();
  await inWatched(page, second).focus();

  const other = await open(await context.newPage());
  await press(inList(other, extra));
  await expect(watchedCount(page)).toHaveText('3');
  await expect(inWatched(page, second)).toBeFocused();
});

test('Clear filters hands focus to the first filter', async ({ page }) => {
  await open(page);
  await press(page.locator('#genre-filters button').first());
  await page.locator('#clear-filters').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#clear-filters')).toBeHidden();
  await expect(page.locator('#genre-open')).toBeFocused();
});
