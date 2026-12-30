/**
 * Wiring: state, rendering, and event handling.
 *
 * Single source of truth is `state`. Every mutation goes through a helper that persists to
 * storage and then calls render(), so the reel, progress, history and grid can never disagree.
 */

import { loadMovies, allGenres, allDecades, allLanguages, allRatings } from './data.js';
import {
  loadWatched,
  markWatched,
  unmarkWatched,
  onChangedElsewhere,
  isPersistent,
} from './storage.js';
import { createFilters, isActive, toggle, applyFilters, spinnablePool } from './filters.js';
import { createReel, prefersReducedMotion, shuffle } from './reel.js';
import { createChart } from './chart.js';
import { createScene } from './scene.js';
import { starRow } from './stars.js';

const $ = (id) => document.getElementById(id);

const dom = {
  stage: $('tonight'),
  reel: $('reel'),
  resultClose: $('result-close'),
  spin: $('spin'),
  status: $('status'),
  pick: $('pick'),
  resultName: $('result-name'),
  resultFrame: $('result-frame'),
  resultPoster: $('result-poster'),
  resultPosterFallback: $('result-poster-fallback'),
  resultTitle: $('result-title'),
  resultRating: $('result-rating'),
  resultWatches: $('result-watches'),
  resultYear: $('result-year'),
  resultDirectors: $('result-directors'),
  resultGenres: $('result-genres'),
  resultPlot: $('result-plot'),
  resultReview: $('result-review'),
  resultWatched: $('result-watched'),
  resultLink: $('result-link'),
  lobbyChartRoot: $('lobby-chart'),
  genreOpen: $('genre-open'),
  genreFilters: $('genre-filters'),
  decadeOpen: $('decade-open'),
  decadeFilters: $('decade-filters'),
  languageOpen: $('language-open'),
  languageFilters: $('language-filters'),
  ratingOpen: $('rating-open'),
  ratingFilters: $('rating-filters'),
  clearFilters: $('clear-filters'),
  tabGrid: $('tab-grid'),
  tabHistory: $('tab-history'),
  history: $('history'),
  historyEmpty: $('history-empty'),
  historyShowAll: $('history-show-all'),
  grid: $('grid'),
  gridNote: $('grid-note'),
  showAll: $('show-all'),
  barWatched: $('bar-watched'),
  barTotal: $('bar-total'),
  storageWarning: $('storage-warning'),
  notice: $('notice'),
  scene: $('scene'),
};

const state = {
  movies: [],
  watched: new Map(),
  filters: createFilters(),
  pick: null,
  spinning: false,
  candidates: [],
  /** The films on the reel are the pool as it now stands, and nothing has been picked from them. */
  fresh: false,
};

/** The list, in groups by PJ's rating. The first group with films in it always shows. */
const TIERS = [
  { stars: 5, from: 5, size: 'l' },
  { stars: 4.5, from: 4.5, size: 'm' },
  { stars: 4, from: 0, size: 's', more: 'and below' },
];

/** Groups below it stay behind "Show all" once this many films are showing. */
const GRID_FIRST = 30;

/** How long the reel rests on the winner before its poster is taken out. */
const LANDED_MS = 450;

/** How long the notice about a failed save stays up. The warning in the lobby stays for good. */
const NOTICE_MS = 10_000;

/** The width at which styles.css lays the controls out for a phone. */
const phone = window.matchMedia('(max-width: 47.99rem)');

const chart = createChart(dom.lobbyChartRoot);
const scene = createScene(dom.scene, dom.stage);
const reel = createReel(dom.reel, {
  onCentre(film) {
    scene.glow(film);
    dom.reel.setAttribute(
      'aria-label',
      `Film reel: ${film.title} (${film.year}). Arrow keys turn it, Enter opens PJ's review.`
    );
  },
  onOpen: openFilm,
  onTurn: (film) => (dom.status.textContent = `${film.title} (${film.year})`),
});
/**
 * The list is shown twice, the same way: every film under one tab, the watched ones under the other.
 * Its nodes are built once and mutated, rather than re-created on every render. `expanded` is whether
 * "Show all" has been pressed.
 */
const listView = (root, more) => ({ root, more, nodes: new Map(), tiers: [], expanded: false });
const allView = listView(dom.grid, dom.showAll);
const watchedView = listView(dom.history, dom.historyShowAll);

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
  if (!isPersistent() && dom.storageWarning.hidden) warnNotSaving();
  // The reel hasn't been spun yet, so it can still swap in films that may be picked.
  if (state.fresh && (!watched || state.candidates.some((m) => m.id === id))) refreshCandidates();
  render();
}

/** Takes over what another tab saved. A spin under way checks its winner once it stops. */
function syncWatched() {
  state.watched = loadWatched();
  if (state.fresh) refreshCandidates();
  render();
}

/** Saving worked until now, and the lobby's warning may be off screen or hidden behind a pick. */
function warnNotSaving() {
  dom.storageWarning.hidden = false;
  dom.notice.textContent = dom.storageWarning.textContent.trim();
  setTimeout(() => dom.notice.replaceChildren(), NOTICE_MS);
}

/* ---------- rendering ---------- */

/** A drawn tick: the site's typeface has no ✓. */
function tick() {
  const i = document.createElement('i');
  i.className = 'tick';
  i.setAttribute('aria-hidden', 'true');
  return i;
}

/** How often PJ has watched it, if more than once. A list saved before this was counted says nothing. */
function renderWatches({ watches = 0, watchedBefore = false }) {
  // A viewing from before the diary adds one, and there may have been others.
  const times = watches + (watchedBefore ? 1 : 0);
  dom.resultWatches.hidden = times < 2;
  dom.resultWatches.textContent =
    times < 2
      ? ''
      : `PJ watched it ${watchedBefore ? 'at least ' : ''}${times === 2 ? 'twice' : `${times} times`}`;
}

/** PJ's review, one paragraph per item. One with spoilers stays shut until it is opened. */
function renderReview(movie) {
  // Marking the film watched re-renders the card; that must not shut a review being read.
  if (dom.resultReview.dataset.film === movie.id) return;
  dom.resultReview.dataset.film = movie.id;
  dom.resultReview.hidden = movie.review.length === 0;

  // A one-liner is set large, like the quote on a poster.
  const { length } = movie.review.join(' ');
  dom.resultReview.dataset.size = length < 70 ? 'l' : length < 200 ? 'm' : 's';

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
  dom.stage.dataset.stage = state.spinning ? 'spinning' : movie ? 'landed' : 'idle';
  dom.pick.hidden = !movie;
  if (!movie) return;

  if (dom.pick.dataset.film !== movie.id) {
    dom.pick.dataset.film = movie.id;
    dom.resultPoster.hidden = false;
    dom.resultPosterFallback.hidden = true;
    dom.resultPoster.src = movie.poster || movie.thumb || '';
    dom.resultPoster.alt = `Poster for ${movie.title}`;
  }

  dom.resultTitle.textContent = movie.title;
  const { length } = movie.title;
  dom.resultName.dataset.size = length <= 12 ? 'l' : length <= 24 ? 'm' : 's';
  dom.resultYear.textContent = movie.year ?? '';
  dom.resultRating.replaceChildren(starRow(movie.rating));
  dom.resultRating.setAttribute('aria-label', `PJ rated it ${movie.rating} out of 5`);
  renderWatches(movie);
  renderReview(movie);
  dom.resultPlot.textContent = movie.plot;
  dom.resultDirectors.textContent = movie.directors.length
    ? `Directed by ${movie.directors.join(', ')}`
    : '';
  dom.resultDirectors.hidden = !movie.directors.length;
  dom.resultGenres.textContent = movie.genres.join(', ');
  dom.resultGenres.hidden = !movie.genres.length;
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
  const watched = state.movies.filter((m) => state.watched.has(m.id)).length;
  dom.barWatched.textContent = watched;
  dom.barTotal.textContent = state.movies.length;
  // Kept so that index.html can show it on the next load, before the film list has arrived. Only
  // while the list itself is being saved, or the two would disagree.
  if (!isPersistent()) return;
  try {
    localStorage.setItem('nextwatch.watchedCount', String(watched));
  } catch {
    // Storage is blocked: the next load starts from 0.
  }
}

function renderSpinAvailability() {
  const pool = spinnablePool(state.movies, state.filters, state.watched);
  const inScope = applyFilters(state.movies, state.filters);
  const scoped = isActive(state.filters);

  dom.spin.disabled = state.spinning || pool.length === 0;
  // Upright phones show "Spin" alone.
  const again = document.createElement('span');
  again.className = 'spin__again';
  again.textContent = ' again';
  dom.spin.replaceChildren('Spin', ...(state.pick ? [again] : []));
  for (const button of [dom.genreOpen, dom.decadeOpen, dom.languageOpen, dom.ratingOpen, dom.clearFilters]) {
    button.disabled = state.spinning;
  }

  if (state.spinning) return;

  if (inScope.length === 0) {
    dom.status.textContent = 'No films match these filters. Loosen them to spin.';
  } else if (pool.length === 0) {
    dom.status.textContent = scoped
      ? "You've watched everything matching these filters."
      : "You've watched all 250. Nothing left to spin for.";
  } else if (!state.pick) {
    dom.status.textContent = `${pool.length} film${
      pool.length === 1 ? '' : 's'
    } left to pick from.`;
  }
}

function buildFilm(view, movie) {
  const li = document.createElement('li');

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'film';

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
  const year = document.createElement('span');
  year.className = 'film__year';
  year.textContent = movie.year ?? '';

  // The space keeps title and year two words in the button's text.
  btn.append(wrap, title, ' ', year);
  btn.addEventListener('click', () => setWatched(movie.id, !state.watched.has(movie.id)));

  li.append(btn);
  view.nodes.set(movie.id, { li, btn });
  return li;
}

function buildList(view) {
  const tierOf = (movie) => TIERS.find((tier) => movie.rating >= tier.from);

  for (const tier of TIERS) {
    const movies = state.movies.filter((movie) => tierOf(movie) === tier);

    const heading = document.createElement('h3');
    heading.className = 'tier__head';
    const label = document.createElement('span');
    label.className = 'sr-only';
    label.textContent = `${tier.stars} stars `;
    const count = document.createElement('span');
    count.className = 'tier__count';
    heading.append(starRow(tier.stars), label, tier.more ?? '', ' ', count);

    const posters = document.createElement('ul');
    posters.className = 'posters';
    posters.dataset.size = tier.size;
    posters.append(...movies.map((movie) => buildFilm(view, movie)));

    const section = document.createElement('section');
    section.className = 'tier';
    section.append(heading, posters);
    view.tiers.push({ section, count, movies });
  }

  view.root.replaceChildren(...view.tiers.map((tier) => tier.section));
}

/** Shows these films, by their ids, in one of the two views. */
function showInView(view, ids) {
  for (const [id, { li }] of view.nodes) li.hidden = !ids.has(id);

  let shown = 0;
  for (const { section, count, movies } of view.tiers) {
    const size = movies.filter((movie) => ids.has(movie.id)).length;
    section.hidden = size === 0 || (!view.expanded && shown >= GRID_FIRST);
    count.textContent = `${size} film${size === 1 ? '' : 's'}`;
    if (!section.hidden) shown += size;
  }

  view.more.hidden = shown === ids.size;
  view.more.textContent = `Show all ${ids.size}`;
}

function renderList() {
  const inScope = new Set(applyFilters(state.movies, state.filters).map((m) => m.id));
  const watched = new Set([...inScope].filter((id) => state.watched.has(id)));
  const scoped = isActive(state.filters);

  for (const movie of state.movies) {
    const isWatched = state.watched.has(movie.id);
    const about = `${movie.title} ${movie.year}. PJ rated it ${movie.rating} out of 5.`;
    const { btn } = allView.nodes.get(movie.id);
    btn.setAttribute('aria-pressed', String(isWatched));
    btn.setAttribute('aria-label', `${about} ${isWatched ? 'Watched' : 'Not watched'}. Tap to toggle.`);
    // Not a toggle here: everything in this view is watched, so none of it is greyed and ticked.
    watchedView.nodes.get(movie.id).btn.setAttribute('aria-label', `${about} Tap to unwatch.`);
  }

  // Taking a film out of the watched view can hide the button that has focus.
  const shownButtons = () => [
    ...dom.history.querySelectorAll('.tier:not([hidden]) li:not([hidden]) button'),
  ];
  const focused = dom.history.contains(document.activeElement) ? document.activeElement : null;
  const focusedAt = shownButtons().indexOf(focused);

  showInView(allView, inScope);
  showInView(watchedView, watched);

  if (focused) {
    const now = shownButtons();
    // The next film takes its place, or failing that the last one, or the tab.
    if (!now.includes(focused)) {
      (now[focusedAt] ?? now.at(-1) ?? dom.tabHistory).focus({ preventScroll: true });
    }
  }

  dom.tabGrid.textContent = scoped ? `Matching ${inScope.size}` : `All ${inScope.size}`;
  dom.tabHistory.textContent = `Watched ${watched.size}`;

  dom.historyEmpty.hidden = watched.size > 0;
  dom.historyEmpty.textContent = state.movies.some((m) => state.watched.has(m.id))
    ? 'Nothing you’ve watched matches these filters.'
    : 'Nothing watched yet. Give the reel a spin.';
  renderListNote();
}

/** The line above the tabs says what tapping a film does in the view that is open. */
function renderListNote() {
  const onWatched = dom.tabHistory.getAttribute('aria-selected') === 'true';
  const shown = [...(onWatched ? watchedView : allView).nodes.values()].some(({ li }) => !li.hidden);
  if (onWatched) {
    // With none to show, the panel's own message says why.
    dom.gridNote.textContent = shown ? 'Tap a film to unwatch it, and the reel can pick it again.' : '';
  } else {
    dom.gridNote.textContent = shown
      ? 'Tap a film you’ve already seen and the reel will skip it.'
      : 'No films match your filters.';
  }
}

/** A filter button's words: its chosen values, up to `most` of them and a count of the rest, or that
 * anything goes. Phones hide the "Any", and for more than one choice keep the filter's name and put
 * the number on the button's corner. */
function labelChip(button, set, kind, most) {
  const text = button.firstElementChild;
  const values = [...set];
  button.classList.toggle('is-set', values.length > 0);
  button.querySelector('.chip__count')?.remove();
  if (values.length === 0) {
    const any = document.createElement('span');
    any.className = 'chip__any';
    any.textContent = 'Any ';
    const name = document.createElement('span');
    name.className = 'chip__kind';
    name.textContent = kind;
    text.replaceChildren(any, name);
  } else if (values.length > 1 && phone.matches) {
    text.textContent = kind[0].toUpperCase() + kind.slice(1);
    const count = document.createElement('span');
    count.className = 'chip__count';
    count.textContent = values.length;
    button.append(count);
  } else {
    const more = values.length > most ? ` +${values.length - most}` : '';
    text.textContent = values.slice(0, most).join(', ') + more;
  }
}

function renderFilterChips() {
  dom.clearFilters.hidden = !isActive(state.filters);
  const { genres, decades, languages, ratings } = state.filters;
  labelChip(dom.genreOpen, genres, 'genre', 2);
  labelChip(dom.decadeOpen, decades, 'year', 2);
  labelChip(dom.languageOpen, languages, 'language', 1);
  labelChip(dom.ratingOpen, ratings, 'rating', 2);
  for (const btn of document.querySelectorAll('[data-filter-kind]')) {
    const set = state.filters[btn.dataset.filterKind];
    btn.setAttribute('aria-pressed', String(set.has(btn.dataset.filterValue)));
  }
  for (const btn of document.querySelectorAll('[data-clear]')) {
    btn.disabled = state.filters[btn.dataset.clear].size === 0;
  }
}

function render() {
  renderResult();
  renderStats();
  renderSpinAvailability();
  renderList();
  renderFilterChips();
}

/* ---------- reel ---------- */

/** A random number per film, deciding its place round the reel. */
const luck = new Map();

function refreshCandidates() {
  const pool = spinnablePool(state.movies, state.filters, state.watched);
  state.candidates = shuffle(pool, luck);
  state.fresh = true;
  scene.clear();
  reel.render(state.candidates);
}

async function onSpin() {
  if (state.spinning) return;

  // Refill now rather than after the previous result, so the result stays put until it is done with.
  if (!state.fresh) refreshCandidates();
  state.pick = null;
  if (state.candidates.length === 0) {
    render();
    return;
  }

  // A panel opened by keyboard stays open when focus leaves it.
  closePanels();

  state.spinning = true;
  state.fresh = false;
  dom.status.textContent = 'Spinning…';
  scene.dim(true);
  render();
  if (dom.stage.getBoundingClientRect().top < -40) dom.stage.scrollIntoView();

  let missed = null;
  try {
    const winner = await reel.spin(scene.prepare);
    if (!prefersReducedMotion()) await new Promise((done) => setTimeout(done, LANDED_MS));
    // The list below stays live during a spin, so the winner may have been marked watched since.
    if (spinnablePool(state.movies, state.filters, state.watched).includes(winner)) {
      scene.show(winner);
      dom.status.textContent = `Landed on ${winner.title}.`;
      state.pick = winner;
    } else {
      missed = winner;
    }
  } finally {
    state.spinning = false;
    scene.dim(false);
    if (missed) refreshCandidates();
    render();
  }
  if (state.pick) revealPick();
  // With nothing left to spin for, the status already says so.
  if (missed && !dom.spin.disabled) {
    dom.status.textContent = `${missed.title} was ruled out during the spin. Spin again.`;
    if (document.activeElement === document.body) dom.spin.focus({ preventScroll: true });
  }
}

/** Puts away whatever a filter panel left open: its filters would still work. */
function closePanels() {
  for (const button of [dom.genreOpen, dom.decadeOpen, dom.languageOpen, dom.ratingOpen]) {
    button.popoverTargetElement?.hidePopover();
  }
}

/** A film clicked on the reel is shown the way a spin's winner is. */
function openFilm(film) {
  if (state.spinning) return;
  closePanels();
  state.pick = film;
  // The reel has parted around this film, so the next spin draws afresh.
  state.fresh = false;
  dom.status.textContent = `Opened ${film.title}.`;
  scene.show(film);
  render();
  if (dom.stage.getBoundingClientRect().top < -40) dom.stage.scrollIntoView();
  revealPick();
}

/** From a pick back to the reel, to turn it by hand. */
function closePick() {
  if (!state.pick || state.spinning) return;
  state.pick = null;
  delete dom.resultReview.dataset.film; // A spoiler that was opened is shut again next time.
  const pool = new Set(spinnablePool(state.movies, state.filters, state.watched));
  // A film marked watched since it went on the reel comes off.
  if (state.candidates.length > 0 && state.candidates.every((m) => pool.has(m))) {
    state.fresh = true;
    scene.clear();
    reel.reopen();
  } else {
    refreshCandidates();
  }
  render();
  dom.stage.scrollIntoView();
  dom.reel.focus({ preventScroll: true });
}

/** Carries the winning poster from the reel to its place beside the title. */
function revealPick() {
  if (!prefersReducedMotion()) {
    const from = reel.middleRect();
    const to = dom.resultFrame.getBoundingClientRect();
    const x = from.left - to.left;
    const y = from.top - to.top;
    dom.resultFrame.animate(
      [
        { transform: `translate(${x}px, ${y}px) scale(${from.width / to.width})` },
        { transform: 'none' },
      ],
      { duration: 900, easing: 'cubic-bezier(0.6, 0, 0.1, 1)' }
    );
  }
  reel.part();

  // Focus was on the spin button or the reel. Moving it means a keyboard carries on from the film.
  if ([document.body, dom.spin, dom.reel].includes(document.activeElement)) {
    dom.resultName.focus({ preventScroll: true });
  }
}

/** Filters changed: the last pick is over, and the reel shows only what it can now land on. */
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

/** Opens a filter panel over its button. On phones the panel is a sheet, and styles.css places it. */
function setupPanels() {
  for (const button of [dom.genreOpen, dom.decadeOpen, dom.languageOpen, dom.ratingOpen]) {
    const panel = button.popoverTargetElement;
    if (!panel) continue; // No popovers in this browser: the panels just show in the page.
    panel.addEventListener('toggle', (e) => {
      if (e.newState !== 'open') return;
      const from = button.getBoundingClientRect();
      const space = document.documentElement.clientWidth - panel.offsetWidth - 16;
      const above = from.top - panel.offsetHeight - 12;
      panel.style.setProperty('--x', `${Math.max(16, Math.min(from.left, space)) + window.scrollX}px`);
      panel.style.setProperty('--y', `${(above > 8 ? above : from.bottom + 12) + window.scrollY}px`);
    });
  }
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
    renderListNote();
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
  dom.status.textContent = 'Loading the top 250…';

  try {
    state.movies = await loadMovies();
  } catch (err) {
    dom.status.textContent = `Could not load the film list. ${err.message}`;
    return;
  }

  state.watched = loadWatched();
  dom.storageWarning.hidden = isPersistent();

  buildFilterChips(dom.genreFilters, 'genres', allGenres(state.movies), (m) => m.genres);
  buildFilterChips(dom.decadeFilters, 'decades', allDecades(state.movies), (m) => [m.decade]);
  buildFilterChips(dom.languageFilters, 'languages', allLanguages(state.movies), (m) => [m.language]);
  buildFilterChips(dom.ratingFilters, 'ratings', allRatings(state.movies), (m) => [m.stars]);
  buildList(allView);
  buildList(watchedView);
  setupTabs();
  setupPanels();

  dom.spin.addEventListener('click', onSpin);
  phone.addEventListener('change', renderFilterChips);
  dom.resultClose.addEventListener('click', closePick);
  dom.clearFilters.addEventListener('click', () => {
    // This button is about to go, so move focus to the first filter.
    if (document.activeElement === dom.clearFilters) dom.genreOpen.focus({ preventScroll: true });
    state.filters = createFilters();
    onFiltersChanged();
  });
  for (const btn of document.querySelectorAll('[data-clear]')) {
    btn.addEventListener('click', () => {
      state.filters[btn.dataset.clear].clear();
      onFiltersChanged();
      // This button is disabled now, so keep focus in the panel.
      btn.parentElement.querySelector('.panel__done').focus();
    });
  }
  for (const view of [allView, watchedView]) {
    view.more.addEventListener('click', () => {
      const next = view.tiers.find(
        ({ section, movies }) => section.hidden && movies.some((m) => !view.nodes.get(m.id).li.hidden)
      );
      view.expanded = true;
      renderList();
      // The button is gone now, so hand focus to the first film it brought in.
      next?.section.querySelector('li:not([hidden]) button').focus({ preventScroll: true });
    });
  }
  dom.resultWatched.addEventListener('click', () => {
    if (!state.pick) return;
    setWatched(state.pick.id, !state.watched.has(state.pick.id));
  });
  dom.resultPoster.addEventListener('error', () => {
    dom.resultPoster.hidden = true;
    dom.resultPosterFallback.hidden = false;
    dom.resultPosterFallback.textContent = state.pick?.title ?? '';
  });

  onChangedElsewhere(syncWatched);

  refreshCandidates();
  render();
}

init();
