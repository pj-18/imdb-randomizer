/**
 * What every browser test shares: the film list, a stand-in for Letterboxd's images, and a check
 * that the page logged no errors.
 *
 * The list changes daily, so tests read films from it and never name one.
 */

import { test as base, expect } from '@playwright/test';
import { movies } from './site-data.js';

/** Where watched marks are saved. Renaming it in the site would wipe everyone's progress. */
export const KEY = 'imdbRandomizer.watched.v1';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

export const test = base.extend({
  /** Nothing outside the site is contacted, and an error on any page fails the test. */
  context: async ({ context, baseURL }, use) => {
    const errors = [];
    context.on('weberror', (e) => errors.push(e.error().message));
    context.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

    const { host } = new URL(baseURL);
    await context.route(
      (url) => url.host !== host,
      (route) =>
        route.request().resourceType() === 'image'
          ? route.fulfill({ body: PIXEL, contentType: 'image/png' })
          : route.abort()
    );

    await use(context);
    expect(errors, 'errors logged by the page').toEqual([]);
  },
});

export { expect, movies };

/** Opens the site once its films are up. `saved` is what an earlier visit left in storage. */
export async function open(page, { saved } = {}) {
  if (saved !== undefined) {
    const value = typeof saved === 'string' ? saved : JSON.stringify(saved);
    // Only on the first load, so that a reload finds what the page itself saved.
    await page.addInitScript(
      ([key, text]) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', 'yes');
        localStorage.setItem(key, text);
      },
      [KEY, value]
    );
  }
  await page.goto('');
  await ready(page);
  return page;
}

export const ready = (page) => expect(page.locator('.film').first()).toBeAttached();

/** Saved marks for every film but these, which makes them the only ones a spin can land on. */
export const allWatchedExcept = (...films) =>
  Object.fromEntries(movies.filter((m) => !films.includes(m)).map((m, i) => [m.id, 1.7e12 + i]));

export const stage = (page) => page.locator('#tonight');
export const spin = (page) => page.locator('#spin');
export const status = (page) => page.locator('#status');
export const watchedCount = (page) => page.locator('#bar-watched');

/** A film's button in the list. Its name starts with the title and year. */
export const inList = (page, film) =>
  page.locator('#grid').getByRole('button', {
    name: `${film.title} ${film.year}. PJ rated`,
    includeHidden: true,
  });

/** A film's button under the Watched tab. It is only there to be found while the film is watched. */
export const inWatched = (page, film) =>
  page.locator('#history').getByRole('button', {
    name: `${film.title} ${film.year}. PJ rated`,
    includeHidden: true,
  });

/** The films the Watched tab is showing. */
export const watchedShown = (page) => page.locator('#history li:not([hidden])');

/** Presses a button wherever it is, even in a group of the list that isn't showing yet. */
export const press = (locator) => locator.evaluate((button) => button.click());

export async function spinAndLand(page) {
  await spin(page).click();
  await expect(stage(page)).toHaveAttribute('data-stage', 'landed', { timeout: 10_000 });
}

/**
 * Opens the site with these two films left, and makes `winner` the one a spin stops on. With two, the
 * reel turns for seconds, so there is time to change things before it stops.
 *
 * `winner` has to come first in the list: when every draw is a 0, the reel keeps the list's order and
 * stops on its first film.
 */
export async function openRigged(page, winner, other) {
  expect(movies.indexOf(winner)).toBeLessThan(movies.indexOf(other));
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  return open(page, { saved: allWatchedExcept(winner, other) });
}

export async function startSpin(page) {
  await spin(page).click();
  await expect(stage(page)).toHaveAttribute('data-stage', 'spinning');
}

/** The reel has stopped on a film that no longer counts: no pick, and the status says why. */
export async function expectRuledOut(page, film) {
  await expect(status(page)).toHaveText(`${film.title} was ruled out during the spin. Spin again.`, {
    timeout: 10_000,
  });
  await expect(stage(page)).toHaveAttribute('data-stage', 'idle');
}

export const saved = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}'), KEY);
