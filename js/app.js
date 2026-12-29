/**
 * Wiring: state, rendering, and event handling.
 *
 * Single source of truth is `state`. Every mutation goes through a helper that persists to
 * storage and then calls render(), so the wheel, chart, history and grid can never disagree.
 */

import { loadMovies, allGenres, allDecades } from './data.js';
import { loadWatched, markWatched, unmarkWatched, isPersistent } from './storage.js';
import { createFilters, isActive, toggle, applyFilters, spinnablePool } from './filters.js';
import { createWheel, prefersReducedMotion, sampleCandidates } from './wheel.js';
import { createChart } from './chart.js';
import { createScene } from './scene.js';
import { starRow } from './stars.js';

const $ = (id) => document.getElementById(id);

const dom = {
  wheelSvg: document.querySelector('.wheel'),
  wheelWrap: document.querySelector('.wheel-wrap'),
  spin: $('spin'),
  wheelStatus: $('wheel-status'),
  resultPanel: $('result-panel'),
  resultPoster: $('result-poster'),
  resultPosterFallback: $('result-poster-fallback'),
  resultTitle: $('result-title'),
  resultRating: $('result-rating'),
  resultYear: $('result-year'),
  resultGenres: $('result-genres'),
  resultDirectors: $('result-directors'),
  resultPlot: $('result-plot'),
  resultReview: $('result-review'),
  resultWatched: $('result-watched'),
  spinAgain: $('spin-again'),
  resultLink: $('result-link'),
  chartRoot: $('chart-root'),
  statsNote: $('stats-note'),
  genreFilters: $('genre-filters'),
  decadeFilters: $('decade-filters'),
  clearFilters: $('clear-filters'),
  history: $('history'),
  historyEmpty: $('history-empty'),
  grid: $('grid'),
  gridNote: $('grid-note'),
  showAll: $('show-all'),
  barWatched: $('bar-watched'),
  barTotal: $('bar-total'),
  storageWarning: $('storage-warning'),
  scene: $('scene'),
  tonight: $('tonight'),
};

const state = {
  movies: [],
  watched: new Map(),
  filters: createFilters(),
  pick: null,
  spinning: false,
  candidates: [],
  /** The films on the wheel haven't been spun yet and are still a fair sample of the pool. */
  fresh: false,
  showAll: false,
};

/** Films in the grid before "Show all" is pressed. */
const GRID_FIRST = 48;

/** How long the winner's poster shows on the wheel before the page moves on to the ticket. */
const LANDED_MS = 1500;

const chart = createChart(dom.chartRoot);
const wheel = createWheel(dom.wheelSvg);
const scene = createScene(dom.scene, [dom.tonight, dom.resultPanel]);
const dateFmt = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** Grid nodes are built once and mutated, rather than re-created on every render. */
const gridNodes = new Map();

/* ---------- mutations ---------- */

function setWatched(id, watched) {
  if (watched) {
    const now = Date.now();
    state.watched.set(id, now);
    markWatched(id);
  } else {
    state.watched.delete(id);
    unmarkWatched(id);
  }
  state.fresh = false;
  render();
}

/* ---------- rendering ---------- */

/** A drawn tick: the site's typeface has no ✓. */
function tick() {
  const i = document.createElement('i');
  i.className = 'tick';
  i.setAttribute('aria-hidden', 'true');
  return i;
}

/** PJ's review, one paragraph per item. One with spoilers stays shut until it is opened. */
function renderReview(movie) {
  // Marking the film watched re-renders the card; that must not shut a review being read.
  if (dom.resultReview.dataset.film === movie.id) return;
  dom.resultReview.dataset.film = movie.id;
  dom.resultReview.hidden = movie.review.length === 0;

  const heading = document.createElement(movie.spoilers ? 'summary' : 'h3');
  heading.className = 'review__heading';
  heading.textContent = movie.spoilers ? "PJ's review (contains spoilers)" : "PJ's review";

  const paragraphs = movie.review.map((text) => {
    const p = document.createElement('p');
    p.className = 'review__text';
    p.textContent = text;
    return p;
  });

  const box = document.createElement(movie.spoilers ? 'details' : 'div');
  box.append(heading, ...paragraphs);
  dom.resultReview.replaceChildren(box);
}

function renderResult() {
  const movie = state.pick;
  if (!movie) {
    dom.resultPanel.hidden = true;
    return;
  }
  dom.resultPanel.hidden = false;

  dom.resultPoster.hidden = false;
  dom.resultPosterFallback.hidden = true;
  dom.resultPoster.src = movie.poster || movie.thumb || '';
  dom.resultPoster.alt = `Poster for ${movie.title}`;

  dom.resultTitle.textContent = movie.title;
  dom.resultRating.replaceChildren(starRow(movie.rating));
  dom.resultRating.setAttribute('aria-label', `PJ rated it ${movie.rating} out of 5`);
  dom.resultYear.textContent = movie.year ?? '';

  dom.resultGenres.replaceChildren(
    ...movie.genres.map((g) => {
      const li = document.createElement('li');
      li.textContent = g;
      return li;
    })
  );

  dom.resultDirectors.textContent = movie.directors.length
    ? `Directed by ${movie.directors.join(', ')}`
    : '';
  dom.resultPlot.textContent = movie.plot;
  renderReview(movie);
  dom.resultLink.href = movie.url;

  const isWatched = state.watched.has(movie.id);
  dom.resultWatched.setAttribute('aria-pressed', String(isWatched));
  dom.resultWatched.textContent = isWatched ? 'Watched' : 'Mark as watched';
  if (isWatched) dom.resultWatched.prepend(tick());
}

function renderStats() {
  const inScope = applyFilters(state.movies, state.filters);
  const watchedInScope = inScope.filter((m) => state.watched.has(m.id)).length;
  const scoped = isActive(state.filters);

  chart.update({ watched: watchedInScope, total: inScope.length, scoped });

  // The bar always counts the whole list, whatever the filters say.
  dom.barWatched.textContent = state.movies.filter((m) => state.watched.has(m.id)).length;
  dom.barTotal.textContent = state.movies.length;

  dom.statsNote.textContent = scoped
    ? `Counting the ${inScope.length} of ${state.movies.length} films that match your filters.`
    : `Across all ${state.movies.length} films.`;
}

function renderSpinAvailability() {
  const pool = spinnablePool(state.movies, state.filters, state.watched);
  const inScope = applyFilters(state.movies, state.filters);
  const scoped = isActive(state.filters);

  dom.spin.disabled = state.spinning || pool.length === 0;

  if (state.spinning) return;

  if (inScope.length === 0) {
    dom.wheelStatus.textContent = 'No films match these filters. Loosen them to spin.';
  } else if (pool.length === 0) {
    dom.wheelStatus.textContent = scoped
      ? "You've watched everything matching these filters."
      : "You've watched all 250. Nothing left to spin for.";
  } else if (!state.pick) {
    dom.wheelStatus.textContent = `${pool.length} film${
      pool.length === 1 ? '' : 's'
    } left to pick from.`;
  }
}

function renderHistory() {
  const rows = [...state.watched.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, ts]) => ({ movie: state.movies.find((m) => m.id === id), ts }))
    .filter((row) => row.movie);

  dom.historyEmpty.hidden = rows.length > 0;

  dom.history.replaceChildren(
    ...rows.map(({ movie, ts }) => {
      const li = document.createElement('li');
      const img = document.createElement('img');
      img.src = movie.thumb;
      img.alt = '';
      img.loading = 'lazy';
      img.width = 44;
      img.height = 66;
      img.addEventListener('error', () => {
        img.style.visibility = 'hidden';
      });

      const meta = document.createElement('div');
      meta.className = 'cuts__text';
      const title = document.createElement('div');
      title.className = 'cuts__title';
      title.textContent = `${movie.title} (${movie.year})`;
      const date = document.createElement('div');
      date.className = 'cuts__date';
      date.textContent = `Marked ${dateFmt.format(new Date(ts))}`;
      meta.append(title, date);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.textContent = 'Unwatch';
      btn.setAttribute('aria-label', `Unwatch ${movie.title}`);
      btn.addEventListener('click', () => setWatched(movie.id, false));

      li.append(img, meta, btn);
      return li;
    })
  );
}

function buildGrid() {
  const items = state.movies.map((movie) => {
    const li = document.createElement('li');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'film';
    btn.setAttribute('aria-pressed', 'false');

    const wrap = document.createElement('span');
    wrap.className = 'film__poster';
    const img = document.createElement('img');
    // Before src: a lazy image that is told so afterwards may already be on its way.
    img.loading = 'lazy';
    img.src = movie.thumb;
    img.alt = '';
    img.addEventListener('error', () => {
      img.style.visibility = 'hidden';
    });
    const seen = document.createElement('span');
    seen.className = 'film__seen';
    seen.append(tick());
    wrap.append(img, seen);

    const title = document.createElement('span');
    title.className = 'film__title';
    title.textContent = movie.title;
    const meta = document.createElement('span');
    meta.className = 'film__meta';
    meta.append(String(movie.year ?? ''), starRow(movie.rating));

    // The space keeps title and year two words in the button's text.
    btn.append(wrap, title, ' ', meta);
    btn.addEventListener('click', () =>
      setWatched(movie.id, !state.watched.has(movie.id))
    );

    li.append(btn);
    gridNodes.set(movie.id, { li, btn });
    return li;
  });

  dom.grid.replaceChildren(...items);
}

function renderGrid() {
  const inScope = new Set(applyFilters(state.movies, state.filters).map((m) => m.id));
  const scoped = isActive(state.filters);
  let shown = 0;

  for (const movie of state.movies) {
    const node = gridNodes.get(movie.id);
    if (!node) continue;
    const isWatched = state.watched.has(movie.id);
    node.btn.setAttribute('aria-pressed', String(isWatched));
    node.btn.setAttribute(
      'aria-label',
      `${movie.title} ${movie.year}. PJ rated it ${movie.rating} out of 5. ` +
        `${isWatched ? 'Watched' : 'Not watched'}. Tap to toggle.`
    );
    const show = inScope.has(movie.id) && (state.showAll || shown < GRID_FIRST);
    node.li.hidden = !show;
    if (show) shown += 1;
  }

  dom.showAll.hidden = shown === inScope.size;
  dom.showAll.textContent = `Show all ${inScope.size}`;

  const hint = 'Tap a film you’ve already seen and the wheel will skip it.';
  if (inScope.size === 0) dom.gridNote.textContent = 'No films match your filters.';
  else if (scoped) {
    dom.gridNote.textContent = `Showing the ${inScope.size} that match${
      inScope.size === 1 ? 'es' : ''
    } your filters. ${hint}`;
  } else dom.gridNote.textContent = `Best rated first. ${hint}`;
}

function renderFilterChips() {
  dom.clearFilters.hidden = !isActive(state.filters);
  for (const btn of document.querySelectorAll('[data-filter-kind]')) {
    const set = state.filters[btn.dataset.filterKind];
    btn.setAttribute('aria-pressed', String(set.has(btn.dataset.filterValue)));
  }
}

function render() {
  renderResult();
  renderStats();
  renderSpinAvailability();
  renderHistory();
  renderGrid();
  renderFilterChips();
}

/* ---------- wheel ---------- */

function refreshCandidates() {
  const pool = spinnablePool(state.movies, state.filters, state.watched);
  state.candidates = sampleCandidates(pool);
  state.fresh = true;
  wheel.render(state.candidates);
  scene.play(state.candidates);
}

async function onSpin() {
  if (state.spinning) return;

  // Re-sample now rather than after the previous result, so the light always stays
  // on the film the last spin actually landed on. The first spin keeps the films
  // already showing.
  if (!state.fresh) refreshCandidates();
  if (state.candidates.length === 0) {
    render();
    return;
  }

  state.spinning = true;
  state.fresh = false;
  state.pick = null;
  dom.spin.disabled = true;
  dom.wheelStatus.textContent = 'Spinning…';
  dom.resultPanel.hidden = true;
  scene.dim(true);

  try {
    const winner = await wheel.spin(state.candidates);
    scene.hold(winner);
    scene.dim(false);
    dom.wheelStatus.textContent = `Landed on ${winner.title}.`;
    if (!prefersReducedMotion()) await new Promise((done) => setTimeout(done, LANDED_MS));
    state.pick = winner;
  } finally {
    state.spinning = false;
    scene.dim(false);
    render();
  }
  if (state.pick) revealPick();
}

/** Brings the ticket into view, unless the visitor has scrolled away from the wheel meanwhile. */
function revealPick() {
  if (dom.wheelWrap.getBoundingClientRect().bottom < 0) return;
  // Focus was on the spin button. Moving it means a keyboard carries on from the ticket.
  if (document.activeElement === document.body || document.activeElement === dom.spin) {
    dom.resultPanel.querySelector('h2').focus({ preventScroll: true });
  }
  dom.resultPanel.scrollIntoView({ block: 'start' });
}

/** Filters changed: the last pick is over, and the wheel shows only what it can now land on. */
function onFiltersChanged() {
  state.pick = null;
  if (!state.spinning) refreshCandidates();
  render();
}

/* ---------- filters UI ---------- */

/** @param {(movie: object) => string[]} valuesOf the values a film counts towards */
function buildFilterChips(container, kind, values, valuesOf) {
  container.replaceChildren(
    ...values.map((value) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      const count = document.createElement('span');
      count.textContent = state.movies.filter((m) => valuesOf(m).includes(value)).length;
      btn.append(value, ' ', count);
      btn.setAttribute('aria-pressed', 'false');
      btn.dataset.filterKind = kind;
      btn.dataset.filterValue = value;
      btn.addEventListener('click', () => {
        toggle(state.filters[kind], value);
        onFiltersChanged();
      });
      li.append(btn);
      return li;
    })
  );
}

function setupTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const select = (tab) => {
    for (const t of tabs) {
      const selected = t === tab;
      t.setAttribute('aria-selected', String(selected));
      t.tabIndex = selected ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !selected;
    }
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      select(next);
      next.focus();
    });
  });
}

/* ---------- init ---------- */

async function init() {
  dom.spin.disabled = true;
  dom.wheelStatus.textContent = 'Loading the top 250…';

  try {
    state.movies = await loadMovies();
  } catch (err) {
    dom.wheelStatus.textContent = `Could not load the film list. ${err.message}`;
    return;
  }

  state.watched = loadWatched();
  dom.storageWarning.hidden = isPersistent();

  buildFilterChips(dom.genreFilters, 'genres', allGenres(state.movies), (m) => m.genres);
  buildFilterChips(dom.decadeFilters, 'decades', allDecades(state.movies), (m) => [m.decade]);
  buildGrid();
  setupTabs();

  dom.spin.addEventListener('click', onSpin);
  dom.clearFilters.addEventListener('click', () => {
    state.filters = createFilters();
    onFiltersChanged();
  });
  dom.spinAgain.addEventListener('click', () => {
    dom.wheelWrap.scrollIntoView({ block: 'center' });
    onSpin();
  });
  dom.showAll.addEventListener('click', () => {
    state.showAll = true;
    renderGrid();
    // The button is gone now, so hand focus to the first film it brought in.
    const visible = [...dom.grid.children].filter((li) => !li.hidden);
    visible[GRID_FIRST]?.firstElementChild.focus({ preventScroll: true });
  });
  dom.resultWatched.addEventListener('click', () => {
    if (!state.pick) return;
    setWatched(state.pick.id, !state.watched.has(state.pick.id));
  });
  dom.resultPoster.addEventListener('error', () => {
    dom.resultPoster.hidden = true;
    dom.resultPosterFallback.hidden = false;
    dom.resultPosterFallback.textContent = state.pick?.title ?? '';
  });

  refreshCandidates();
  render();

  // Labels are trimmed to their measured width, which changes when the web font arrives.
  // Not once it has been spun, as that would put the wheel back to where it started.
  document.fonts?.ready.then(() => {
    if (state.fresh) wheel.render(state.candidates);
  });
}

init();
