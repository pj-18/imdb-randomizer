/**
 * The poster reel: a curved row of posters that whips past and stops on one.
 *
 * 250 posters would be a lot of pictures for one spin, so each spin samples a handful of candidates
 * from the unwatched pool and loops them, each film once. Every unwatched film stays reachable because
 * the sample is redrawn each spin.
 *
 * The winner is chosen *first* and the animation is then aimed at it, rather than reading a result
 * off wherever the reel happens to stop. That makes the outcome correct by construction.
 */

/** Films on the reel at a time. */
export const REEL_COUNT = 20;

const SPIN_MS = 4400;
/** Cards that pass by in a spin, at the least. */
const MIN_TRAVEL = 26;
/** The spin in three parts: drawn back, let go, and settling. In cards, and shares of SPIN_MS. */
const BACK = { cards: 0.4, until: 0.09 };
const OVERSHOOT = { cards: 0.14, from: 0.91 };

const HOLD_MS = 3000;
const GLIDE_MS = 1100;
const ENTER_MS = 1000;
const PART_MS = 600;
/** A change of films. styles.css (.reel.is-morphing) takes the same time. */
const MORPH_MS = 600;
/** How long a spin waits for posters that are still loading. */
const PATIENCE_MS = 600;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
export const prefersReducedMotion = () => reducedMotion.matches;

const mod = (n, size) => ((n % size) + size) % size;
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 4;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Up to speed in the first fifth, then slowing all the way, so the last few cards tick by. */
function coast(t) {
  const up = 0.2;
  const area = up / 2 + (1 - up) / 3.2;
  if (t < up) return t ** 2 / (2 * up) / area;
  return (up / 2 + ((1 - up) / 3.2) * (1 - (1 - (t - up) / (1 - up)) ** 3.2)) / area;
}

/** How many cards have passed at `t` (0 to 1) of a spin that ends `travel` cards on. */
function spinAt(t, travel) {
  if (t < BACK.until) return -BACK.cards * easeInOut(t / BACK.until);
  const far = travel + OVERSHOOT.cards;
  if (t < OVERSHOOT.from) {
    const share = coast((t - BACK.until) / (OVERSHOOT.from - BACK.until));
    return -BACK.cards + (far + BACK.cards) * share;
  }
  return far - OVERSHOOT.cards * easeInOut((t - OVERSHOOT.from) / (1 - OVERSHOOT.from));
}

/**
 * Up to REEL_COUNT films drawn at random from the pool: the ones with the lowest numbers in `luck`.
 * While the numbers are kept, a change of pool keeps as many of the same films as it fairly can.
 *
 * @param {Map<string, number>} luck film id to a random number, filled in as films are first seen
 */
export function sampleCandidates(pool, luck, size = REEL_COUNT) {
  for (const film of pool) if (!luck.has(film.id)) luck.set(film.id, Math.random());
  return [...pool].sort((a, b) => luck.get(a.id) - luck.get(b.id)).slice(0, size);
}

function createCard(film) {
  const node = document.createElement('div');
  node.className = 'card';
  // Stands in until the poster loads, or for good if it doesn't.
  const title = document.createElement('span');
  title.className = 'card__title';
  title.textContent = film.title;
  const img = document.createElement('img');
  img.alt = '';
  img.addEventListener('load', () => title.remove());
  img.addEventListener('error', () => img.remove());
  img.src = film.thumb;
  node.append(title, img);
  return { film, node, img, sharp: false, level: null };
}

/**
 * @param {HTMLElement} root
 * @param {{onCentre: (film: object) => void}} options called with the film that is now in the middle
 */
export function createReel(root, { onCentre }) {
  let films = [];
  let cards = [];
  /** The card in the middle. Between two cards while moving. */
  let position = 0;
  /** 0 is closed up; at 1 both sides have left the screen. */
  let spread = 0;
  let parted = false;
  let width = 0;

  let idle = false;
  let inView = true;
  let hovered = false;
  let timer = 0;
  let frame = 0;
  let morph = 0;
  /** Cards fading out after a change of films. */
  let leaving = [];

  /* ---------- drawing ---------- */

  /** Where card `i` of `size` is, in cards from the middle. */
  function offsetOf(i, size) {
    // At rest, as many cards to the right of the middle as to the left, or one more.
    const start = -Math.floor((size - 1) / 2) - 0.5;
    return mod(i - position - start, size) + start;
  }

  function layout() {
    const size = cards.length;
    const leave = root.clientWidth / 2 + width;
    const start = -Math.floor((size - 1) / 2) - 0.5;
    cards.forEach((card, i) => {
      const offset = offsetOf(i, size);
      const away = Math.abs(offset);
      const side = Math.sign(offset);
      const near = Math.min(away, 1);
      const rest = away - near;

      const x = side * (width * (near * 0.9 + rest * 0.56) + spread * leave);
      const z = -width * (near * 0.5 + rest * 0.1);
      const { style } = card.node;
      style.transform = `translate3d(${x.toFixed(2)}px, 0, ${z.toFixed(2)}px) rotateY(${(-side * near * 44).toFixed(2)}deg)`;
      // A card swaps ends half a place beyond the last one, so it fades out on the way there.
      const seen = Math.max(0, Math.min(1, 2 * Math.min(offset - start, start + size - offset)));
      style.opacity = parted && away < 0.5 ? 0 : seen.toFixed(3);
      card.img.style.opacity = (1 - Math.min(0.75, near * 0.3 + rest * 0.11)).toFixed(3);

      const level = 100 - Math.round(away * 2);
      if (level !== card.level) {
        card.level = level;
        style.zIndex = level;
      }
    });
  }

  function measure() {
    const height = Math.min(root.clientHeight * 0.96, root.clientWidth * 0.86);
    width = height / 1.5;
    root.style.setProperty('--card', `${width}px`);
    layout();
  }

  /** Runs `step` from 0 to 1. Whatever was moving stops, and its promise never resolves. */
  function animate(ms, step) {
    cancelAnimationFrame(frame);
    return new Promise((done) => {
      const began = performance.now();
      const tick = (now) => {
        const t = Math.min(1, Math.max(0, (now - began) / ms));
        step(t);
        layout();
        if (t < 1) frame = requestAnimationFrame(tick);
        else done();
      };
      frame = requestAnimationFrame(tick);
    });
  }

  /* ---------- the middle card ---------- */

  const middle = () => cards[mod(Math.round(position), cards.length)];

  /** The bigger poster, for the one card that is large enough to need it. */
  async function sharpen(card) {
    if (card.sharp || !card.film.poster) return;
    card.sharp = true;
    const full = new Image();
    full.src = card.film.poster;
    try {
      await full.decode();
      card.img.src = full.src;
    } catch {
      // The small one is already there.
    }
  }

  function settled() {
    sharpen(middle());
    onCentre(middle().film);
  }

  /* ---------- drifting ---------- */

  function rest() {
    clearTimeout(timer);
    if (!idle || !inView || hovered || document.hidden || films.length < 2) return;
    if (prefersReducedMotion()) return;
    timer = setTimeout(async () => {
      const from = position;
      await animate(GLIDE_MS, (t) => {
        position = from + easeInOut(t);
      });
      position = mod(Math.round(position), cards.length);
      settled();
      rest();
    }, HOLD_MS);
  }

  root.addEventListener('pointerenter', (e) => {
    hovered = e.pointerType === 'mouse';
    rest();
  });
  root.addEventListener('pointerleave', () => {
    hovered = false;
    rest();
  });
  document.addEventListener('visibilitychange', rest);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    rest();
  }).observe(root);
  new ResizeObserver(measure).observe(root);

  /* ---------- a change of films ---------- */

  function endMorph() {
    clearTimeout(morph);
    root.classList.remove('is-morphing');
    leaving.forEach((card) => card.node.remove());
    leaving = [];
  }

  /**
   * Takes the reel from the cards it has to ones for `next`. A film on both keeps its card, poster
   * and all, and slides to its new place; the rest fade out or in.
   */
  function change(next) {
    endMorph();
    const wanted = new Map(next.map((film) => [film.id, film]));
    const kept = [];
    cards.forEach((card, i) => {
      if (wanted.delete(card.film.id)) kept.push({ card, from: offsetOf(i, cards.length) });
      else leaving.push(card);
    });
    kept.sort((a, b) => a.from - b.from);

    // Kept cards stay in order round the one nearest the middle, so they don't cross each other.
    const nearest = kept.reduce((best, k) => (Math.abs(k.from) < Math.abs(best.from) ? k : best), kept[0]);
    const at = kept.indexOf(nearest);
    const added = [...wanted.values()].map(createCard);
    cards = [
      ...kept.slice(at).map((k) => k.card),
      ...added,
      ...kept.slice(0, Math.max(0, at)).map((k) => k.card),
    ];
    position = 0;

    // One that has to change sides would fly across the others, so it arrives like a new one.
    const jumped = kept.filter(({ card, from }) => {
      const to = offsetOf(cards.indexOf(card), cards.length);
      return from * to < 0 && Math.abs(to - from) > 2;
    });
    const arriving = [...added, ...jumped.map((k) => k.card)];

    const before = new Map(cards.map((card) => [card, card.node.style.cssText]));
    layout(); // Works out where everything ends up.
    for (const card of cards) {
      if (arriving.includes(card)) card.node.style.opacity = 0;
      else card.node.style.cssText = before.get(card);
      card.level = null;
    }
    root.append(...added.map((card) => card.node));
    void root.offsetWidth; // The starting places have to be taken in before anything moves.

    root.classList.add('is-morphing');
    layout();
    for (const card of leaving) card.node.style.opacity = 0;
    morph = setTimeout(() => {
      endMorph();
      rest();
    }, MORPH_MS);
  }

  /* ---------- what the page calls ---------- */

  function render(candidates) {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    films = candidates;
    spread = 0;
    parted = false;
    idle = films.length > 0;
    root.classList.toggle('is-empty', !idle);

    if (cards.length > 0 && !prefersReducedMotion()) {
      change(films);
      if (idle) settled();
      return;
    }
    endMorph();
    position = 0;
    cards = films.map(createCard);
    root.replaceChildren(...cards.map((card) => card.node));
    if (!idle) return;

    settled();
    if (prefersReducedMotion()) {
      layout();
      return;
    }
    animate(ENTER_MS, (t) => {
      spread = 1 - easeOut(t);
    }).then(rest);
    spread = 1;
    layout();
  }

  /**
   * Spins to a randomly chosen film and resolves with it.
   * @param {(film: object) => void} onChosen told at once, so its pictures can start loading
   */
  async function spin(onChosen) {
    if (films.length === 0) return null;
    idle = false;
    endMorph();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    spread = 0;
    layout();

    // Drawn from the cards, not `films`: a change of films leaves the two in different orders.
    const index = Math.floor(Math.random() * cards.length);
    const winner = cards[index].film;
    onChosen(winner);

    // A lone poster has nothing to spin past.
    if (cards.length > 1 && !prefersReducedMotion()) {
      const loading = cards.map((card) => card.img.decode().catch(() => {}));
      await Promise.race([Promise.all(loading), wait(PATIENCE_MS)]);

      const from = position;
      let travel = mod(index - from, cards.length);
      while (travel < MIN_TRAVEL) travel += cards.length;
      sharpen(cards[index]);
      await animate(SPIN_MS, (t) => {
        position = from + spinAt(t, travel);
      });
    }
    position = index;
    layout();
    settled();
    return winner;
  }

  /** Where the middle poster is on screen, for the page to carry on from. */
  const middleRect = () => middle().node.getBoundingClientRect();

  /** Sends both sides off the screen. The middle poster goes at once: the page has taken it over. */
  function part() {
    parted = true;
    if (prefersReducedMotion()) return layout();
    return animate(PART_MS, (t) => {
      spread = t ** 2;
    });
  }

  return { render, spin, part, middleRect };
}
