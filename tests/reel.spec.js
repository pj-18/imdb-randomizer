import { test, expect, movies, open, allWatchedExcept, stage, spin, spinAndLand, press, inList } from './site.js';

const reel = (page) => page.locator('#reel');
/** The card stacked above all the others. */
const middle = (page) => page.locator('#reel .card[style*="z-index: 100;"]');
const middleSrc = async (page) => {
  const src = await middle(page).locator('img').getAttribute('src');
  return movies.find((m) => m.thumb === src || m.poster === src)?.id;
};
const title = (page) => page.locator('#result-title');

const expectOpen = async (page, id) => {
  await expect(stage(page)).toHaveAttribute('data-stage', 'landed');
  await expect(title(page)).toHaveText(movies.find((m) => m.id === id).title);
};

/** A point on the middle poster. */
const onPoster = async (page) => {
  const box = await middle(page).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

for (const motion of ['reduce', 'no-preference']) {
  test.describe(`motion: ${motion}`, () => {
    test.use({ contextOptions: { reducedMotion: motion } });

    test('clicking the middle poster opens its review', async ({ page }) => {
      await open(page);
      const id = await middleSrc(page);
      const { x, y } = await onPoster(page);
      await page.mouse.click(x, y);
      await expectOpen(page, id);
    });

    test('clicking a poster at the side opens that film', async ({ page }) => {
      await open(page);
      const before = await middleSrc(page);
      const side = page.locator('#reel .card[style*="z-index: 98;"]').first();
      const src = await side.locator('img').getAttribute('src');
      const id = movies.find((m) => m.thumb === src).id;
      expect(id).not.toBe(before);
      // A point on it that no other poster covers. It may hang off the edge of a phone's screen.
      const point = () =>
        side.evaluate((card) => {
          const { left, right, top, height } = card.getBoundingClientRect();
          const y = top + height / 2;
          for (let x = Math.max(1, left + 4); x < Math.min(window.innerWidth, right); x += 4) {
            if (card.contains(document.elementFromPoint(x, y))) return { x, y };
          }
          return null;
        });
      // Once the posters have finished sliding in.
      await page.waitForTimeout(motion === 'reduce' ? 0 : 1200);
      const { x, y } = await point();
      await page.mouse.click(x, y);
      await expectOpen(page, id);
    });

    test('dragging turns the reel and opens nothing', async ({ page }) => {
      await open(page);
      const before = await middleSrc(page);
      const { x, y } = await onPoster(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 250, y, { steps: 12 });
      await page.mouse.up();
      await expect.poll(() => middleSrc(page)).not.toBe(before);
      await expect(stage(page)).toHaveAttribute('data-stage', 'idle');
    });

    test('back to the reel, then spin', async ({ page }) => {
      await open(page);
      const id = await middleSrc(page);
      await press(middle(page).locator('img'));
      await expectOpen(page, id);
      await page.locator('#result-close').click();
      await expect(stage(page)).toHaveAttribute('data-stage', 'idle');
      await expect(reel(page)).toBeFocused();
      expect(await middleSrc(page)).toBe(id);
      await spinAndLand(page);
    });
  });
}

test('arrow keys turn the reel and Enter opens the film', async ({ page }) => {
  await open(page);
  const before = await middleSrc(page);
  await reel(page).focus();
  await page.keyboard.press('ArrowRight');
  const after = await middleSrc(page);
  expect(after).not.toBe(before);
  await page.keyboard.press('ArrowLeft');
  expect(await middleSrc(page)).toBe(before);
  await page.keyboard.press('Enter');
  await expectOpen(page, before);
  await expect(page.locator('#result-name')).toBeFocused();
});

test('a film marked watched from its review leaves the reel', async ({ page }) => {
  const [a, b] = movies;
  await open(page, { saved: allWatchedExcept(a, b) });
  const id = await middleSrc(page);
  await press(middle(page).locator('img'));
  await expectOpen(page, id);
  await page.locator('#result-watched').click();
  await page.locator('#result-close').click();
  await expect(page.locator('#reel .card')).toHaveCount(1);
  expect(await middleSrc(page)).not.toBe(id);
  await expect(inList(page, movies.find((m) => m.id === id))).toHaveAttribute('aria-pressed', 'true');
});

test.describe('mouse wheel', () => {
  test.skip(({ isMobile }) => isMobile, 'phones have no wheel');

  test('up and down over a poster scrolls the page and leaves the reel', async ({ page }) => {
    await open(page);
    const before = await middleSrc(page);
    const { x, y } = await onPoster(page);
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(await middleSrc(page)).toBe(before);
  });

  test('sideways over a poster turns the reel, without scrolling the page', async ({ page }) => {
    await open(page);
    const before = await middleSrc(page);
    const { x, y } = await onPoster(page);
    await page.mouse.move(x, y);
    await page.mouse.wheel(100, 0);
    await expect.poll(() => middleSrc(page)).not.toBe(before);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('Shift and the wheel turns the reel', async ({ page }) => {
    await open(page);
    const before = await middleSrc(page);
    const { x, y } = await onPoster(page);
    await page.mouse.move(x, y);
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, 100);
    await page.keyboard.up('Shift');
    await expect.poll(() => middleSrc(page)).not.toBe(before);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('scrolls the page anywhere else', async ({ page }) => {
    await open(page);
    await page.locator('#page-title').hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });
});

test('the reel goes round every film left, with only a screenful of cards in the page', async ({ page }) => {
  const few = movies.slice(0, 30);
  await open(page, { saved: allWatchedExcept(...few) });
  await expect(page.locator('#reel .card')).toHaveCount(20);
  await reel(page).focus();
  const seen = new Set();
  for (let i = 0; i < few.length; i += 1) {
    seen.add(await middleSrc(page));
    await page.keyboard.press('ArrowRight');
  }
  expect([...seen].sort()).toEqual(few.map((m) => m.id).sort());
});

test.describe('a spin on the whole list', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  // A draw from the far end of the list, past what a spin travels, and one just where it stops.
  for (const [name, draw] of [['far off', 0.9], ['in view where it stops', 0.11]]) {
    test(`lands on a winner ${name}`, async ({ page }) => {
      await page.addInitScript(() => (Math.random = () => 0.5));
      await open(page);
      await page.evaluate((value) => (Math.random = () => value), draw);
      await spinAndLand(page);
      const winner = movies[Math.floor(draw * movies.length)];
      await expect(title(page)).toHaveText(winner.title);
      expect(await middleSrc(page)).toBe(winner.id);
    });
  }

  // At one speed for one length of time: draws near and far, on the whole list and on a short one.
  for (const left of [movies.length, 40]) {
    test(`every spin passes as many films, with ${left} to pick from`, async ({ page }) => {
      // Frames by the test's clock, so that a busy machine skips none.
      await page.clock.install();
      await page.addInitScript(() => (Math.random = () => 0.5));
      await open(page, { saved: allWatchedExcept(...movies.slice(0, left)) });
      await page.clock.runFor(1500);
      await page.evaluate(() => {
        window.passed = new Set();
        new MutationObserver(() => {
          const img = document.querySelector('#reel .card[style*="z-index: 100;"] img');
          if (img) window.passed.add(img.getAttribute('src'));
        }).observe(document.getElementById('reel'), { subtree: true, attributeFilter: ['style'] });
      });

      for (const draw of [0.11, 0.6, 0.99]) {
        await page.evaluate((value) => {
          Math.random = () => value;
          window.passed.clear();
        }, draw);
        await spin(page).click();
        await page.clock.runFor(8000);
        await expect(stage(page)).toHaveAttribute('data-stage', 'landed');
        const passed = await page.evaluate(() => [...window.passed]);
        const films = new Set(passed.map((src) => movies.find((m) => m.thumb === src || m.poster === src).id));
        expect(films.size, `films passed, drawing ${draw}`).toBeGreaterThan(20);
        expect(films.size, `films passed, drawing ${draw}`).toBeLessThanOrEqual(28);
      }
    });
  }
});
