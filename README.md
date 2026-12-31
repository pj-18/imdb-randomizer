# PJ's Letterboxd Top 250 Randomizer

Spin a reel of posters to pick a film from the 250 I rate highest on
[Letterboxd](https://letterboxd.com/pj_18/). Mark it watched and it never comes round again. Works on phones and laptops, and runs entirely in the browser — no server, no build step,
no API key.

## Enabling GitHub Pages

The site is plain static files: the code on `main`, and the film list on the [`data` branch](#the-data-branch).
The **Deploy site to GitHub Pages** workflow puts the two together on every push to `main`, and whenever the
list changes. It needs one setting:

**Settings → Pages → Build and deployment → Source: GitHub Actions.**

If a deploy fails, the live site stays as it is.

The live site is `https://nextwatch.urstrulypj.in/`. That address comes from **Settings → Pages →
Custom domain**, plus a DNS `CNAME` record pointing `nextwatch` to `pj-18.github.io`. All paths are
relative, so the site also works under a project subpath without configuration.

`CNAME` and `.nojekyll` are only read if the source is ever set back to **Deploy from a branch**.

### Running it locally

```bash
npm run data:pull
npm run site
```

The first gets `movies.json` from the `data` branch. The second collects the published files into `_site/`,
which any static file server can serve. A new file the site needs has to be added to
`scripts/build-site.mjs`, or it won't be published.

## How it works

| File | Role |
| --- | --- |
| `index.html` | Markup and layout |
| `styles.css` | Responsive styling |
| `js/app.js` | State, rendering, event wiring (entry point) |
| `js/reel.js` | The poster reel: its 3D layout, drift and spin |
| `js/scene.js` | What is behind the page: a poster's colours, then the pick's still |
| `js/chart.js` | Progress count and ruler |
| `js/stars.js` | Ratings as stars |
| `js/data.js` | Loads the dataset |
| `js/storage.js` | `localStorage` persistence |
| `js/filters.js` | Genre, decade, language and rating filtering |
| `movies.json` | The top 250 dataset (on the `data` branch, not here) |
| `scripts/fetch-top250.mjs` | Regenerates `movies.json` |
| `scripts/build-site.mjs` | Collects the files to publish into `_site/` |
| `tests/` | Browser tests, and tests of the daily refresh |
| `fonts/` | Archivo, self-hosted (SIL Open Font License) |

Everything is native ES modules — there is nothing to install, bundle, or compile. `package.json` is only
for the tests and a few commands.

### The look

Posters come first, and the page takes its light from whatever film is on. It belongs to the same
family as [urstrulypj](https://github.com/pj-18/urstrulypj): the logo, dark ground, amber, stars and
typeface are that site's. The heavy, narrow titles are its own, and come from the same Archivo file.
It is dark only, like the main site.

### The background

While the reel is up, the page is washed in the colours of the poster in the middle. Letterboxd's
images can be drawn but not read by a script, so no colour is worked out: `js/scene.js` shrinks the
poster to a few pixels and stretches it over the page.

Once the reel stops, the picked film's wide still takes over. On a tall screen it is a band across the
top. The few films without a still keep the poster's colours, and so does everyone with the browser's
data saver on. The dark behind the words is enough for a pure white still; check that again if you
change `.scene__shade` or the width of the words.

### Watched state

Stored in `localStorage` under `imdbRandomizer.watched.v1` as a map of film id → timestamp. The key's
name is from when the list was IMDb's; renaming it would wipe saved progress. A film's id is its IMDb
id, or `lb:<slug>` if it had none when it joined the list. The refresh never changes it while the film
stays on the list. Keying on that (not a list position) means regenerating `movies.json` can't scramble saved
progress. Clearing browser data removes the key and resets the counts to zero. Tabs open at the same
time follow each other's changes.

If a browser blocks site storage entirely (Safari private mode, cookies disabled), the page falls
back to in-memory state and shows a notice — it still works, it just won't persist. The same happens
if a save fails later on, for example because storage is full.

### The reel

The reel loops every film in the *unwatched* pool, in a shuffled order, so turning it by hand goes
through all of them. Only the 20 cards nearest the middle are in the page. A spin can land on any film
on the reel. Every spin passes the same number of films, so it always turns at the same speed: the
winner is moved to where the reel will stop while the cards are at their fastest.

The winner is chosen first and moved to where the reel will stop, rather than reading a result off
wherever the reel stops, so the reel and the result can't disagree. Its poster is then carried from
the reel to its place beside the title.

Clicking or tapping a poster brings it to the middle and opens it the way a spin's winner is shown,
review and all. **Back to the reel** puts it away again.

The reel can be turned by hand: drag or swipe it, scroll sideways over it with a trackpad (or hold
Shift and turn a mouse wheel), or focus it and use the arrow keys (Enter opens the film). Scrolling up
and down over the reel scrolls the page.

The reel drifts by a poster every few seconds, and holds still while the pointer is on it, it has
keyboard focus, the tab is
hidden or it is off screen. `prefers-reduced-motion: reduce` turns off the drift and the spin, and
goes straight to the result.

### The list

Grouped by rating, with bigger posters for better ratings. The groups are `TIERS` in `js/app.js`.
The **Watched** tab is the same view with only the films marked watched; tapping one takes the mark off.
The filters apply to both tabs.

## Tests

The tests use [Playwright](https://playwright.dev). Install once, then run them:

```bash
npm install
npx playwright install chromium webkit
npm run data:pull
npm test
```

They run on the files that would be published (`_site/`), in Chrome and Safari, at desktop and phone size. "Safari" is Playwright's build of WebKit, the
engine Safari uses, not Safari itself. `npm run test:chrome`, `test:safari` and `test:refresh` run one part.
Add `-- --ui` to step through them.

- Nothing outside the site is contacted: Letterboxd's images are a single pixel. A test also fails if a
  page logs an error.
- The list changes daily, so tests read films from `movies.json` and never name one.
- `tests/refresh.spec.js` runs the refresh script against made-up Letterboxd pages, and the script behind
  the workflow's summary.
- `SITE_URL=https://nextwatch.urstrulypj.in/ npm run test:chrome` tests the live site.

The **Tests** workflow runs all of it on every pull request. A run keeps its report under
**Artifacts** on its page, with a screenshot of each failure and a recording of the second try. To stop a
pull request being merged while tests fail, add its three jobs as required status checks to the ruleset for
`main` (**Settings → Rules → Rulesets**).

## Refreshing the data

```bash
npm run data:pull
node scripts/fetch-top250.mjs
```

This only updates your own copy; the workflow below updates the site's. It writes `movies.json`, and fails without touching it if the result isn't 250 complete entries.
Options: `--source <url>`, `--out <path>`, `--refresh` (look every film up again instead of reusing
saved details).

The **Refresh film list (daily)** workflow runs it daily at 00:00 UTC. If the list changed, it commits it to the
`data` branch and starts a deploy. It needs no secrets.

### The `data` branch

It holds `movies.json` and nothing else, so the daily commits stay out of `main`'s history.

- Don't delete it or merge it into `main`.
- To undo a bad refresh, revert its commit there, then run **Deploy site to GitHub Pages** from the Actions tab.
  The next refresh reads the diary again, so fix the cause too.
- `movies.json` also remembers each film's id, which visitors' watched marks are saved under. Always refresh
  it, never start it afresh.

### Where the data comes from

1. **Ratings and reviews**: the full Letterboxd diary that the
   [urstrulypj](https://github.com/pj-18/urstrulypj) repo keeps on its `data` branch. That repo
   refreshes it daily at 23:00 UTC, an hour before this one reads it.
2. **Genres, language, directors, cast, plot, still and IMDb id**: each film's public Letterboxd page, as the diary
   doesn't have them. Only films new to the list are looked up.

### How the 250 are chosen

Every film counts once, with the rating from its latest viewing that has one. Films are ordered by
rating; ties go to liked films, then the most often logged, then the most recently watched.

An opened film says how often PJ has watched it, if more than once. That is the number of diary
entries, plus one when all of them are marked as rewatches, as there was then an earlier viewing. The
page says "at least" for those, since there may have been more than one.

### Why the data is baked in rather than fetched live

The page could read the diary directly, but not the film pages, so there would be no genres or
languages to filter by. A film is filed under its primary language only. Doing both ahead of time also means one small file to load, and nothing breaks for
visitors if Letterboxd is down or changes its pages.

### Known caveats

- Film details are read from Letterboxd's HTML. If its layout changes, the script fails and the site
  keeps the last good list.
- Posters and stills are hotlinked from Letterboxd's CDN (`a.ltrbxd.com`). Every image has a fallback,
  so a poster that fails to load degrades to a title card rather than leaving a hole.
