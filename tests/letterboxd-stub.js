/**
 * Loaded ahead of scripts/fetch-top250.mjs: answers its requests with a diary and film pages made from
 * the saved list. The film STUB_SLUG links to the IMDb id STUB_LINK, or to none if that is empty.
 * STUB_REWATCHES, a JSON list, gives it one diary entry per item, marked as a rewatch where true.
 */

import { movies } from './site-data.js';

const { STUB_SLUG, STUB_LINK, STUB_REWATCHES } = process.env;
const rewatches = JSON.parse(STUB_REWATCHES ?? '[false]');

const diary = movies.flatMap(({ slug, title, year, rating, liked, review, poster }) =>
  (slug === STUB_SLUG ? rewatches : [false]).map((rewatch, i) => ({
    url: `https://letterboxd.com/pj_18/film/${slug}/${i ? `${i}/` : ''}`,
    watched: `2026-01-0${i + 1}`,
    rewatch,
    title,
    year,
    rating,
    liked,
    review,
    poster,
  }))
);

globalThis.fetch = async (url) => {
  const slug = String(url).match(/^https:\/\/letterboxd\.com\/film\/([^/]+)\/$/)?.[1];
  if (!slug) return Response.json({ entries: diary });

  const link = slug === STUB_SLUG ? STUB_LINK : movies.find((m) => m.slug === slug).id;
  const details = JSON.stringify({ genre: ['Drama'], description: 'A film.' });
  return new Response(
    `<script type="application/ld+json">${details}</script>` +
      (link ? `<a href="http://www.imdb.com/title/${link}/maindetails">IMDb</a>` : '')
  );
};
