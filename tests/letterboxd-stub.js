/**
 * Loaded ahead of scripts/fetch-top250.mjs: answers its requests with a diary and film pages made from
 * the saved list. The film STUB_SLUG links to the IMDb id STUB_LINK, or to none if that is empty.
 */

import { movies } from './site-data.js';

const { STUB_SLUG, STUB_LINK } = process.env;

const diary = movies.map(({ slug, title, year, rating, liked, review, poster }) => ({
  url: `https://letterboxd.com/pj_18/film/${slug}/`,
  watched: '2026-01-01',
  title,
  year,
  rating,
  liked,
  review,
  poster,
}));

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
