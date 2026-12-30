import {
  test,
  expect,
  KEY,
  movies,
  open,
  ready,
  inList,
  press,
  spinAndLand,
  saved,
  watchedCount,
  inWatched,
  watchedShown,
  allWatchedExcept,
} from './site.js';

const [first, second] = movies;
const warning = (page) => page.locator('#storage-warning');

test('a mark survives a reload, and can be taken back', async ({ page }) => {
  await open(page);
  await spinAndLand(page);
  await page.locator('#result-watched').click();
  await expect(page.locator('#result-watched')).toHaveText('Watched');
  await expect(watchedCount(page)).toHaveText('1');

  await page.reload();
  await ready(page);
  await expect(watchedCount(page)).toHaveText('1');
  await page.locator('#tab-history').click();
  await expect(watchedShown(page)).toHaveCount(1);

  await watchedShown(page).locator('button').click();
  await expect(page.locator('#history-empty')).toBeVisible();
  await expect(watchedCount(page)).toHaveText('0');
  expect(await saved(page)).toEqual({});
});

test('damaged saved data is set aside, and saving goes on', async ({ page }) => {
  await open(page, { saved: '{bad' });
  await expect(warning(page)).toBeHidden();
  await press(inList(page, first));

  await page.reload();
  await ready(page);
  await expect(watchedCount(page)).toHaveText('1');
  const copy = await page.evaluate((key) => localStorage.getItem(`${key}.unreadable`), KEY);
  expect(copy).toBe('{bad');
});

for (const [name, time] of Object.entries({
  'a word': 'yesterday',
  nothing: null,
  'too large': 1e99,
  negative: -1,
  'an object': {},
})) {
  test(`a saved date that is ${name} doesn't break the list`, async ({ page }) => {
    await open(page, { saved: { [first.id]: time, [second.id]: Date.UTC(2023, 10, 14) } });
    await expect(watchedCount(page)).toHaveText('2');
    await expect(inList(page, first)).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#tab-history').click();
    await expect(watchedShown(page)).toHaveCount(2);
  });
}

test('the Watched tab shows only the watched films, grouped like the full list', async ({ page }) => {
  const last = movies.at(-1);
  await open(page, { saved: { [first.id]: 1.7e12, [last.id]: 1.7e12 } });
  await page.locator('#tab-history').click();

  await expect(page.locator('#tab-history')).toHaveText('Watched 2');
  await expect(watchedShown(page)).toHaveCount(2);
  await expect(page.locator('#history .tier:not([hidden])')).toHaveCount(2);
  await expect(page.locator('#history .tier:not([hidden]) .tier__count')).toHaveText(['1 film', '1 film']);
  await expect(inWatched(page, first)).toBeVisible();
  // Nothing to tell apart here, so no poster is greyed out or ticked.
  await expect(inWatched(page, first)).not.toHaveAttribute('aria-pressed');
  await expect(page.locator('#grid-note')).toContainText('unwatch');

  await page.locator('#tab-grid').click();
  await expect(page.locator('#grid-note')).toContainText('already seen');
});

test('the filters narrow the Watched tab too', async ({ page }) => {
  const other = movies.find((m) => m.language && m.language !== first.language && m.language !== 'No spoken language');
  await open(page, { saved: { [first.id]: 1.7e12 } });
  await page.locator('#tab-history').click();

  await press(page.locator(`#language-filters [data-filter-value=${JSON.stringify(other.language)}]`));
  await expect(watchedShown(page)).toHaveCount(0);
  await expect(page.locator('#tab-history')).toHaveText('Watched 0');
  await expect(page.locator('#history-empty')).toHaveText('Nothing you’ve watched matches these filters.');
  await expect(page.locator('#grid-note')).toBeEmpty();
});

test('a long watched list is opened the rest of the way with "Show all"', async ({ page }) => {
  await open(page, { saved: allWatchedExcept() });
  await page.locator('#tab-history').click();
  const more = page.locator('#history-show-all');
  await expect(more).toHaveText(`Show all ${movies.length}`);
  await more.click();
  await expect(more).toBeHidden();
  await expect(page.locator('#history .tier:not([hidden]) li:not([hidden])')).toHaveCount(movies.length);
});

test('blocked storage: the page works, and says it is not saving', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  await open(page);
  await expect(warning(page)).toBeVisible();
  await press(inList(page, first));
  await expect(watchedCount(page)).toHaveText('1');
});

test.describe('storage fills up after the page has loaded', () => {
  const fillStorage = (page) =>
    page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });

  test('marking a film in the list says so where it can be seen', async ({ page }) => {
    await open(page);
    await expect(warning(page)).toBeHidden();
    await fillStorage(page);
    await page.locator('.film').nth(12).click();

    const notice = page.getByRole('alert');
    await expect(notice).toContainText('isn’t saving your watched list');
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(watchedCount(page)).toHaveText('1');
    // Shown on the next load before the list is: it must agree with what was saved.
    expect(await page.evaluate(() => localStorage.getItem('nextwatch.watchedCount'))).toBe('0');
  });

  test('the notice goes, and the warning in the lobby stays', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await fillStorage(page);
    await press(inList(page, first));
    await expect(page.locator('#notice')).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(page.locator('#notice')).toBeHidden();
    await expect(warning(page)).toBeVisible();
  });
});
