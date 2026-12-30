import {
  test,
  expect,
  movies,
  open,
  openRigged,
  allWatchedExcept,
  stage,
  spin,
  status,
  inList,
  press,
  startSpin,
  expectRuledOut,
  spinAndLand,
} from './site.js';

const decadeOf = (film) => `${Math.floor(film.year / 10) * 10}s`;
const [first] = movies;
const other = movies.find((m) => decadeOf(m) !== decadeOf(first));

test('a spin lands on a film that is not watched', async ({ page }) => {
  await open(page, { saved: allWatchedExcept(first) });
  await expect(status(page)).toHaveText('1 film left to pick from.');
  await spinAndLand(page);
  await expect(page.locator('#result-title')).toHaveText(first.title);
  await expect(page.locator('#result-watched')).toHaveText('Mark as watched');
  await expect(status(page)).toHaveText(`Landed on ${first.title}.`);
});

test('nothing left to spin for', async ({ page }) => {
  await open(page, { saved: allWatchedExcept() });
  await expect(spin(page)).toBeDisabled();
  await expect(status(page)).toContainText("You've watched all");
});

test('filters limit what a spin can land on, and clear', async ({ page }) => {
  await open(page);
  await page.locator('#decade-open').click();
  await page.locator(`#decade-filters [data-filter-value="${decadeOf(other)}"]`).click();
  await page.locator('#decade-panel .panel__done').click();
  await spinAndLand(page);
  const year = await page.locator('#result-year').textContent();
  expect(decadeOf({ year: Number(year) })).toBe(decadeOf(other));

  await page.locator('#clear-filters').click();
  await expect(stage(page)).toHaveAttribute('data-stage', 'idle');
  await expect(status(page)).toHaveText(`${movies.length} films left to pick from.`);
});

test.describe('changes during a spin', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('nothing changed: it lands on the winner', async ({ page }) => {
    await openRigged(page, first, other);
    await startSpin(page);
    await expect(status(page)).toHaveText(`Landed on ${first.title}.`, { timeout: 10_000 });
  });

  test('the winner is marked watched', async ({ page }) => {
    await openRigged(page, first, other);
    await startSpin(page);
    await press(inList(page, first));
    await expectRuledOut(page, first);

    await spinAndLand(page);
    await expect(page.locator('#result-title')).toHaveText(other.title);
  });

  test('the winner is filtered out', async ({ page }) => {
    await openRigged(page, first, other);
    await startSpin(page);
    await press(page.locator(`#decade-filters [data-filter-value="${decadeOf(other)}"]`));
    await expectRuledOut(page, first);
  });

  test('every film left is marked watched', async ({ page }) => {
    await openRigged(page, first, other);
    await startSpin(page);
    await press(inList(page, first));
    await press(inList(page, other));
    await expect(status(page)).toContainText("You've watched all", { timeout: 10_000 });
    await expect(stage(page)).toHaveAttribute('data-stage', 'idle');
    await expect(spin(page)).toBeDisabled();
  });

  test('a filter panel left open closes when the spin starts', async ({ page }) => {
    await open(page);
    const panel = page.locator('#decade-panel');
    await page.locator('#decade-open').click();
    await expect(panel).toBeVisible();
    await spin(page).focus();
    await page.keyboard.press('Enter');
    await expect(stage(page)).toHaveAttribute('data-stage', 'spinning');
    await expect(panel).toBeHidden();
  });
});

test.describe('the reel and the result agree', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  /** Three films of one decade, so that filtering by it keeps all three on the reel. */
  const trio = movies
    .map((film) => movies.filter((m) => decadeOf(m) === decadeOf(film)))
    .find((films) => films.length >= 3)
    .slice(0, 3);

  /** Every draw is a half: the reel samples in list order, and a spin takes the middle of three. */
  const openThree = async (page) => {
    await page.addInitScript(() => {
      Math.random = () => 0.5;
    });
    await open(page, { saved: allWatchedExcept(...trio) });
  };

  /** The poster in the middle of the reel is the one stacked above all the others. */
  const expectSameFilm = async (page) => {
    const url = await page.locator('#result-link').getAttribute('href');
    const film = movies.find((m) => m.url === url);
    const poster = page.locator('#reel .card[style*="z-index: 100;"] img');
    const src = await poster.getAttribute('src');
    expect([film.thumb, film.poster], `poster for ${film.title}`).toContain(src);
  };

  test('after spinning again', async ({ page }) => {
    await openThree(page);
    await spinAndLand(page);
    await expectSameFilm(page);
    await spinAndLand(page);
    await expectSameFilm(page);
  });

  test('after a filter change', async ({ page }) => {
    await openThree(page);
    await spinAndLand(page);
    await page.locator('#decade-open').click();
    await page.locator(`#decade-filters [data-filter-value="${decadeOf(trio[0])}"]`).click();
    await page.locator('#decade-panel .panel__done').click();
    await expect(stage(page)).toHaveAttribute('data-stage', 'idle');
    await spinAndLand(page);
    await expectSameFilm(page);
  });
});

test.describe('the picture behind the pick', () => {
  const film = movies.find((m) => m.still);
  /** The wide still, in either of the sizes the page picks from. */
  const STILL = /-(1920-1920-1080-1080|1200-1200-675-675)-crop/;
  const scene = (page) => page.locator('#scene');

  /** Holds the wide still back until it is let go. */
  const holdStill = async (page) => {
    let letGo;
    const held = new Promise((done) => (letGo = done));
    await page.route(STILL, async (route) => {
      await held;
      await route.fallback();
    });
    return letGo;
  };

  test('shows once it has loaded', async ({ page }) => {
    const letGo = await holdStill(page);
    await open(page, { saved: allWatchedExcept(film) });
    await spinAndLand(page);
    await expect(scene(page)).not.toHaveClass(/has-still/);
    letGo();
    await expect(scene(page)).toHaveClass(/has-still/);
    await expect(page.locator('.scene__stills img')).toHaveCount(1);
  });

  test('stays away if it arrives after the pick is gone', async ({ page }) => {
    const letGo = await holdStill(page);
    await open(page, { saved: allWatchedExcept(film) });
    await spinAndLand(page);
    await press(page.locator('#genre-filters button').first());
    await expect(stage(page)).toHaveAttribute('data-stage', 'idle');

    const arrived = page.waitForResponse(STILL);
    letGo();
    await arrived;
    // Nothing should happen, so there is nothing to wait for but time.
    await page.waitForTimeout(500);
    await expect(scene(page)).not.toHaveClass(/has-still/);
  });
});

// The plot is labelled whether or not PJ reviewed the film.
for (const [kind, reviewed] of [
  ['with', true],
  ['without', false],
]) {
  test(`a film ${kind} a review has "About the film" over its plot`, async ({ page }) => {
    const film = movies.find((m) => m.review.length > 0 === reviewed);
    test.skip(!film, `no film ${kind} a review today`);
    await open(page, { saved: allWatchedExcept(film) });
    await spinAndLand(page);

    await expect(page.locator('#result-plot')).toHaveText(film.plot);
    await expect(page.getByRole('heading', { name: 'About the film' })).toBeVisible();
    await expect(page.locator('#result-review')).toBeVisible({ visible: reviewed });
  });
}
