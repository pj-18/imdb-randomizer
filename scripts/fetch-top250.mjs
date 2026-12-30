#!/usr/bin/env node
/**
 * Regenerates movies.json — the 250 films PJ rates highest on Letterboxd.
 *
 * The ratings come from the full film diary that the urstrulypj repo keeps on its `data` branch
 * and refreshes daily. The diary has no genres, language, directors, plot, still or IMDb id, so those are read
 * from each film's public Letterboxd page. Details already in movies.json are reused: a daily run only
 * looks up films that are new to the list.
 *
 * Usage: node scripts/fetch-top250.mjs [--source <url>] [--out <path>] [--refresh]
 *   --refresh  look every film up again instead of reusing saved details
 */

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_SOURCE =
  'https://raw.githubusercontent.com/pj-18/urstrulypj/data/letterboxd.json';

const EXPECTED_COUNT = 250;

// Kept gentle: these are someone else's pages, and only the first run needs many of them.
const LOOKUPS_AT_ONCE = 4;
const PAUSE_MS = 150;
const ATTEMPTS = 4;
const TIMEOUT_MS = 20_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; nextwatch-build/1.0)';

function parseArgs(argv) {
  const args = { source: DEFAULT_SOURCE, out: resolve(ROOT, 'movies.json'), refresh: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--source' && argv[i + 1]) args.source = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = resolve(argv[++i]);
    else if (argv[i] === '--refresh') args.refresh = true;
  }
  return args;
}

const ENTITIES = {
  '&apos;': "'",
  '&quot;': '"',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
};

/** The page renders with textContent, so anything left escaped would show up as "it&apos;s". */
function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&[a-zA-Z]+;/g, (m) => ENTITIES[m] ?? m);
}

/* ---------- choosing the films ---------- */

/** letterboxd.com/pj_18/film/dune-2021/1/ → "dune-2021". The same for every viewing of a film. */
const slugOf = (url) => url?.match(/\/film\/([^/?#]+)/)?.[1] ?? null;

/** Letterboxd serves a few fixed poster sizes (230 and 460 are two); other widths are refused. */
const posterAt = (url, width) =>
  (url ?? '').replace(/-0-\d+-0-\d+-crop/, `-0-${width}-0-${width * 1.5}-crop`);

/** All diary entries of one film, folded into one. */
function foldFilm(slug, entries) {
  const newestFirst = [...entries].sort(
    (a, b) =>
      (b.watched ?? '').localeCompare(a.watched ?? '') ||
      (b.published ?? '').localeCompare(a.published ?? '')
  );
  const newest = newestFirst[0];
  const reviewed = newestFirst.find((e) => e.review?.length);
  const poster = newestFirst.find((e) => e.poster)?.poster;

  return {
    slug,
    title: newest.title,
    year: newest.year,
    // The latest opinion counts, even if an older rating was higher.
    rating: newestFirst.find((e) => e.rating != null)?.rating ?? null,
    liked: entries.some((e) => e.liked),
    review: reviewed?.review ?? [],
    spoilers: reviewed?.spoilers ?? false,
    // Link to the entry the review is on, so the card and the page behind it match.
    url: (reviewed ?? newest).url,
    thumb: posterAt(poster, 230),
    poster: posterAt(poster, 460),
    // Viewings in the diary. When every one is marked as a rewatch, there was one before it was kept.
    watches: entries.length,
    watchedBefore: entries.every((e) => e.rewatch),
    lastWatched: newest.watched ?? '',
  };
}

/** Half-star ratings tie a lot, so ties go to liked films, then rewatched ones, then recent ones. */
function pickTop(entries) {
  const bySlug = new Map();
  for (const entry of entries) {
    const slug = slugOf(entry.url);
    if (!slug) continue;
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push(entry);
  }

  return [...bySlug]
    .map(([slug, group]) => foldFilm(slug, group))
    .filter((film) => film.rating !== null)
    .sort(
      (a, b) =>
        b.rating - a.rating ||
        Number(b.liked) - Number(a.liked) ||
        b.watches - a.watches ||
        b.lastWatched.localeCompare(a.lastWatched) ||
        a.slug.localeCompare(b.slug)
    )
    .slice(0, EXPECTED_COUNT)
    .map(({ lastWatched, ...film }) => film);
}

/* ---------- details from the film pages ---------- */

/** The film page's HTML, or null if there is no such page. Throws if Letterboxd keeps refusing. */
async function filmPage(slug) {
  const url = `https://letterboxd.com/film/${encodeURIComponent(slug)}/`;
  let problem;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'text/html' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 404) return null;
      if (res.ok) return await res.text();
      problem = `HTTP ${res.status}`;
      if (res.status !== 429 && res.status < 500) break;
    } catch (err) {
      problem = err.message;
    }
    if (attempt < ATTEMPTS) await sleep(1000 * 2 ** attempt);
  }
  throw new Error(`${url}: ${problem}`);
}

const names = (people) =>
  [people ?? []].flat().map((p) => decodeEntities(p.name).trim()).filter(Boolean);

async function lookUp(slug) {
  const html = await filmPage(slug);
  let info = {};
  if (html) {
    const block = html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)?.[1] ?? '';
    try {
      info = JSON.parse(block.slice(block.indexOf('{'), block.lastIndexOf('}') + 1));
    } catch {
      throw new Error(`${slug}: could not read the film page, its layout may have changed`);
    }
  }
  return {
    // Only for a film that is new to the list: after that it keeps the id it has.
    id: html?.match(/imdb\.com\/title\/(tt\d+)/)?.[1] ?? `lb:${slug}`,
    genres: [info.genre ?? []].flat().map(decodeEntities),
    // The first one listed. A film with several is filed under "Primary Language", ahead of the
    // rest it has dialogue in. Empty, not missing, when there is none.
    language: decodeEntities(
      html?.match(
        /<span>(?:Primary )?Languages?<\/span><\/h3>\s*<div class="text-sluglist">\s*<a [^>]*>([^<]+)</
      )?.[1]
    ).trim(),
    directors: names(info.director),
    actors: names(info.actor).slice(0, 3),
    plot: decodeEntities(info.description).trim(),
    // The wide frame behind the film's own page. Empty, not missing, when there is none: missing
    // means it was never looked up.
    // Older uploads have no 1920px version, only the 1200px one.
    still: decodeEntities(
      (html?.match(/data-backdrop2x="([^"]+)"/) ?? html?.match(/data-backdrop="([^"]+)"/))?.[1]
    ),
  };
}

/** Details for every film: saved ones where they are complete, looked up otherwise. */
async function detailsFor(films, saved) {
  const details = new Map();
  for (const m of saved) {
    if (!m.slug || !m.id || !m.genres?.length) continue;
    if (m.still === undefined || m.language === undefined) continue;
    const { id, genres, language, directors, actors, plot, still } = m;
    details.set(m.slug, { id, genres, language, directors, actors, plot, still });
  }

  const todo = films.filter((film) => !details.has(film.slug));
  process.stdout.write(`Looking up ${todo.length} film(s) on Letterboxd\n`);
  const queue = [...todo];
  const worker = async () => {
    while (queue.length) {
      const { slug } = queue.shift();
      details.set(slug, await lookUp(slug));
      await sleep(PAUSE_MS);
    }
  };
  await Promise.all(Array.from({ length: LOOKUPS_AT_ONCE }, worker));
  return details;
}

/* ---------- output ---------- */

/** Fails loudly rather than shipping a half-empty dataset. */
function validate(movies) {
  const problems = [];
  if (movies.length !== EXPECTED_COUNT) {
    problems.push(`expected ${EXPECTED_COUNT} movies, got ${movies.length}`);
  }

  const seen = new Set();
  for (const m of movies) {
    const label = m.title || m.slug;
    if (seen.has(m.id)) problems.push(`${label}: duplicate id ${m.id}`);
    seen.add(m.id);
    if (!m.title) problems.push(`${m.slug}: missing title`);
    if (!Number.isInteger(m.year)) problems.push(`${label}: missing year`);
    if (!(m.rating >= 0.5 && m.rating <= 5)) problems.push(`${label}: bad rating ${m.rating}`);
    if (!m.thumb) problems.push(`${label}: missing poster`);
    if (!/^https:\/\/letterboxd\.com\//.test(m.url)) problems.push(`${label}: bad link ${m.url}`);
  }

  if (problems.length) {
    throw new Error(
      `Dataset validation failed (${problems.length} problem(s)):\n  - ${problems
        .slice(0, 20)
        .join('\n  - ')}${problems.length > 20 ? `\n  ...and ${problems.length - 20} more` : ''}`
    );
  }
}

/** The page copes without these, so they are worth a look but not worth stopping for. */
function warnAboutGaps(movies) {
  const gaps = {
    'IMDb id': (m) => m.id.startsWith('lb:'),
    genres: (m) => !m.genres.length,
    language: (m) => !m.language,
    directors: (m) => !m.directors.length,
    plot: (m) => !m.plot,
    still: (m) => !m.still,
  };
  for (const [what, isMissing] of Object.entries(gaps)) {
    const titles = movies.filter(isMissing).map((m) => m.title);
    if (titles.length) process.stdout.write(`  no ${what}: ${titles.join(', ')}\n`);
  }
}

async function readSaved(path) {
  try {
    const { movies } = JSON.parse(await readFile(path, 'utf8'));
    return Array.isArray(movies) ? movies : [];
  } catch {
    return [];
  }
}

async function main() {
  const { source, out, refresh } = parseArgs(process.argv.slice(2));

  process.stdout.write(`Fetching ${source}\n`);
  const res = await fetch(source, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Source returned HTTP ${res.status} ${res.statusText}`);

  const { entries } = await res.json();
  if (!Array.isArray(entries)) throw new Error('Expected the source to have a list of entries');

  const films = pickTop(entries);
  // Checked before any lookups, so a broken diary does not cost hundreds of page loads.
  if (films.length !== EXPECTED_COUNT) {
    throw new Error(`Expected ${EXPECTED_COUNT} rated films in the diary, got ${films.length}`);
  }

  const saved = await readSaved(out);
  const details = await detailsFor(films, refresh ? [] : saved);
  // Visitors' watched marks are saved under a film's id, so it never changes while the film is on the
  // list, even if Letterboxd adds, drops or corrects its IMDb link.
  const ids = new Map(saved.filter((m) => m.slug && m.id).map((m) => [m.slug, m.id]));
  const movies = films.map((film) => {
    const found = details.get(film.slug);
    return { ...found, id: ids.get(film.slug) ?? found.id, ...film };
  });
  validate(movies);

  const ratings = movies.map((m) => m.rating);
  const summary =
    `  ${movies.length} films rated ${Math.min(...ratings)}–${Math.max(...ratings)}, ` +
    `${new Set(movies.flatMap((m) => m.genres)).size} genres\n`;

  // A new timestamp on its own is not a change, and would mean a pointless commit every day.
  if (JSON.stringify(movies) === JSON.stringify(saved)) {
    process.stdout.write(`No changes to ${out}\n${summary}`);
    return;
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    source,
    count: movies.length,
    movies,
  };
  await writeFile(out, `${JSON.stringify(payload)}\n`, 'utf8');
  process.stdout.write(`Wrote ${out}\n${summary}`);
  warnAboutGaps(movies);
}

main().catch((err) => {
  process.stderr.write(`\nfetch-top250 failed: ${err.message}\n`);
  process.exitCode = 1;
});
