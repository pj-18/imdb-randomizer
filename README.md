# PJ's Letterboxd Top 250 Randomizer

Spin a wheel to pick a film from the 250 I rate highest on
[Letterboxd](https://letterboxd.com/pj_18/). Mark it watched and it never comes round again. Works on phones and laptops, and runs entirely in the browser — no server, no build step,
no API key.

## Enabling GitHub Pages

The site is plain static files at the repository root, so Pages serves it as-is:

**Settings → Pages → Source: Deploy from a branch → `main` / `/ (root)` → Save.**

The live site is `https://nextwatch.urstrulypj.in/`. That address comes from **Settings → Pages →
Custom domain**, plus a DNS `CNAME` record pointing `nextwatch` to `pj-18.github.io`. All paths are
relative, so the site also works under a project subpath without configuration. To preview before
merging, point Pages at the feature branch instead.

`.nojekyll` is committed so GitHub serves the files verbatim instead of running them through
Jekyll.

## How it works

| File | Role |
| --- | --- |
| `index.html` | Markup and layout |
| `styles.css` | Responsive styling, in the look of [urstrulypj.in](https://urstrulypj.in)'s home page |
| `js/app.js` | State, rendering, event wiring (entry point) |
| `js/wheel.js` | SVG wheel geometry and spin animation |
| `js/scene.js` | Film stills behind the page |
| `js/chart.js` | Progress numbers and ruler |
| `js/stars.js` | Ratings as stars |
| `js/data.js` | Loads the dataset |
| `js/storage.js` | `localStorage` persistence |
| `js/filters.js` | Genre and decade filtering |
| `movies.json` | The top 250 dataset (committed) |
| `scripts/fetch-top250.mjs` | Regenerates `movies.json` |
| `fonts/` | Archivo, self-hosted (SIL Open Font License) |

Everything is native ES modules — there is nothing to install, bundle, or compile.

### The look

It is styled to match the home page of [urstrulypj](https://github.com/pj-18/urstrulypj), without
the WebGL: the same colours, typeface, logo and small pieces, copied from that repo's
`src/styles/global.css` and `take.css`. If the main site's look changes, change it here too. It is
dark only, like the main site.

### The background

Behind the page are wide stills from the 8 films on the wheel, changing every ten seconds. When the
wheel stops, the still is the picked film's. It dims while the wheel turns and further down the page.
With `prefers-reduced-motion: reduce` it doesn't drift or change by itself, and with the browser's
data saver on it isn't loaded at all.

### Watched state

Stored in `localStorage` under `imdbRandomizer.watched.v1` as a map of film id → timestamp. The key's
name is from when the list was IMDb's; renaming it would wipe saved progress. A film's id is its IMDb
id, or `lb:<slug>` if it has none. Keying on that (not a list position) means regenerating `movies.json` can't scramble saved
progress. Clearing browser data removes the key and resets the counts to zero.

If a browser blocks site storage entirely (Safari private mode, cookies disabled), the page falls
back to in-memory state and shows a notice — it still works, it just won't persist.

### The wheel

250 segments would be unreadable slivers, so each spin samples 8 films from the *unwatched*
pool onto readable wedges. Because the sample is redrawn every spin, every unwatched film stays
reachable, and a watched one can never be drawn.

The winner is chosen first and the animation is then aimed at it, rather than reading a result off
a rendered angle — so the wheel and the result card can't disagree.

The wheel is kept plain, as the still behind it is the picture: titles on dark glass, and one light
that marks the pick. The winner's poster shows in the light for a moment before the page moves to the
ticket. Titles on the lower half are turned over so that none is upside down, and that is worked out
again for each stop while the wheel is at its fastest. They are trimmed by measured width, not
character count, so none runs into the next, and measured again once the web font has loaded.

`prefers-reduced-motion: reduce` skips the spin animation and the pause, and reveals the result
immediately.

## Refreshing the data

```bash
node scripts/fetch-top250.mjs
```

Writes `movies.json`, and fails without touching it if the result isn't 250 complete entries.
Options: `--source <url>`, `--out <path>`, `--refresh` (look every film up again instead of reusing
saved details).

The **Refresh Movies Dataset** workflow runs it daily at 00:00 UTC and commits only if the list
changed. It needs no secrets.

### Where the data comes from

1. **Ratings and reviews**: the full Letterboxd diary that the
   [urstrulypj](https://github.com/pj-18/urstrulypj) repo keeps on its `data` branch. That repo
   refreshes it daily at 23:00 UTC, an hour before this one reads it.
2. **Genres, directors, cast, plot, still and IMDb id**: each film's public Letterboxd page, as the diary
   doesn't have them. Only films new to the list are looked up.

### How the 250 are chosen

Every film counts once, with the rating from its latest viewing that has one. Films are ordered by
rating; ties go to liked films, then the most often logged, then the most recently watched.

### Why the data is baked in rather than fetched live

The page could read the diary directly, but not the film pages, so there would be no genres to
filter by. Doing both ahead of time also means one small file to load, and nothing breaks for
visitors if Letterboxd is down or changes its pages.

### Known caveats

- Film details are read from Letterboxd's HTML. If its layout changes, the script fails and the site
  keeps the last good list.
- Posters and stills are hotlinked from Letterboxd's CDN (`a.ltrbxd.com`). Every image has a fallback,
  so a poster that fails to load degrades to a title card rather than leaving a hole.
