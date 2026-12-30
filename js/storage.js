/**
 * Watched-state persistence.
 *
 * Keyed on each film's own id (its IMDb `tt…` id, or `lb:<slug>` without one) rather than an
 * array index, so regenerating movies.json (which reorders entries) can never scramble
 * someone's saved progress.
 *
 * The key's name is from when the list was IMDb's. Renaming it would wipe everyone's progress.
 *
 * Clearing browser data removes the key, which resets counts to 0/250 — the requested behavior.
 */

const KEY = 'imdbRandomizer.watched.v1';

/**
 * localStorage throws in Safari private mode and when a browser blocks site data
 * entirely, so every access is guarded. On failure we degrade to an in-memory map:
 * the page keeps working for the session, it just does not persist across reloads.
 */
let memoryFallback = null;

function readStore() {
  if (memoryFallback) return memoryFallback;
  let raw;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    memoryFallback = {};
    return memoryFallback;
  }
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // Damaged. Storage itself works, so this is not a reason to stop saving.
  }
  setAside(raw);
  return {};
}

/** Keeps a list that can't be read under another key, as the next save writes over it. */
function setAside(raw) {
  try {
    window.localStorage.setItem(`${KEY}.unreadable`, raw);
  } catch {
    // No room for a copy.
  }
}

function writeStore(store) {
  if (memoryFallback) {
    memoryFallback = store;
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Quota exceeded or storage disabled — keep going in memory.
    memoryFallback = store;
  }
}

export function isPersistent() {
  return memoryFallback === null;
}

/** The latest time a Date can hold. */
const MAX_TIME = 8.64e15;

/** @returns {Map<string, number>} watched id -> timestamp marked, or 0 if the saved one is no use. */
export function loadWatched() {
  const isTime = (ts) => Number.isFinite(ts) && ts > 0 && ts <= MAX_TIME;
  return new Map(Object.entries(readStore()).map(([id, ts]) => [id, isTime(ts) ? ts : 0]));
}

/** Calls back when another tab changes the list, or site data is cleared from one. */
export function onChangedElsewhere(callback) {
  window.addEventListener('storage', (e) => {
    // No key means everything was cleared.
    if (e.key === KEY || e.key === null) callback();
  });
  // A page the browser had put away, for the back button, was not told what it missed.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) callback();
  });
}

export function markWatched(id) {
  const store = readStore();
  store[id] = Date.now();
  writeStore(store);
}

export function unmarkWatched(id) {
  const store = readStore();
  delete store[id];
  writeStore(store);
}
