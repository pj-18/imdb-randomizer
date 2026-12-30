import {
  test,
  expect,
  KEY,
  movies,
  open,
  allWatchedExcept,
  openRigged,
  inList,
  press,
  startSpin,
  expectRuledOut,
  spinAndLand,
  saved,
  watchedCount,
  watchedShown,
} from './site.js';

const [first, second] = movies;

const openTwo = async (context, options) => {
  const a = await open(await context.newPage(), options);
  const b = await open(await context.newPage());
  return [a, b];
};

test('a mark in one tab shows in the other', async ({ context }) => {
  const [a, b] = await openTwo(context);
  await press(inList(b, first));
  await expect(watchedCount(a)).toHaveText('1');
  await expect(inList(a, first)).toHaveAttribute('aria-pressed', 'true');
  await expect(watchedShown(a)).toHaveCount(1);

  await press(inList(a, second));
  await expect(watchedCount(b)).toHaveText('2');
  expect(Object.keys(await saved(a)).sort()).toEqual([first.id, second.id].sort());
  expect(await a.evaluate(() => localStorage.getItem('nextwatch.watchedCount'))).toBe('2');
});

test('the picked film follows a mark made in the other tab', async ({ context }) => {
  const [a, b] = await openTwo(context, { saved: allWatchedExcept(first) });
  await spinAndLand(a);
  await expect(a.locator('#result-watched')).toHaveText('Mark as watched');
  await press(inList(b, first));
  await expect(a.locator('#result-watched')).toHaveText('Watched');
});

test('clearing site data in one tab clears the other', async ({ context }) => {
  const [a, b] = await openTwo(context, { saved: { [first.id]: 1.7e12 } });
  await expect(watchedCount(a)).toHaveText('1');
  await b.evaluate(() => localStorage.clear());
  await expect(watchedCount(a)).toHaveText('0');
});

test('a page the back button restores catches up', async ({ page }) => {
  await open(page);
  // The browser's own back-forward cache is off under test, so only its event is sent.
  await page.evaluate(
    ([key, id]) => {
      localStorage.setItem(key, JSON.stringify({ [id]: 1.7e12 }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    },
    [KEY, first.id]
  );
  await expect(watchedCount(page)).toHaveText('1');
});

test.describe('during a spin', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('the winner is marked watched in the other tab', async ({ context }) => {
    const a = await openRigged(await context.newPage(), first, second);
    const b = await open(await context.newPage());
    await a.bringToFront();
    await startSpin(a);
    await press(inList(b, first));
    await expectRuledOut(a, first);
  });
});
