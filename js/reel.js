/**
 * The poster reel: a curved row of posters that whips past and stops on one.
 *
 * 250 posters would be a lot of pictures for one spin, so each spin samples a handful of candidates
 * from the unwatched pool and loops them. Every unwatched film stays reachable because the sample is
 * redrawn each spin.
 *
 * The winner is chosen *first* and the animation is then aimed at it, rather than reading a result
 * off wherever the reel happens to stop. That makes the outcome correct by construction.
 */

/** Films on the reel at a time. */
export const REEL_COUNT = 20;

/** Fewer posters than this would leave gaps at the sides, so a short list is repeated. One film stands alone. */
const RING_MIN = 14;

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

function shuffle(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Up to REEL_COUNT films drawn at random from the pool. */
export function sampleCandidates(pool, size = REEL_COUNT) {
  return shuffle(pool).slice(0, Math.min(size, pool.length));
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

  /* ---------- drawing ---------- */

  function layout() {
    const size = cards.length;
    const leave = root.clientWidth / 2 + width;
    cards.forEach((card, i) => {
      let offset = mod(i - position, size);
      if (offset > size / 2) offset -= size;
      const away = Math.abs(offset);
      const side = Math.sign(offset);
      const near = Math.min(away, 1);
      const rest = away - near;

      const x = side * (width * (near * 0.9 + rest * 0.56) + spread * leave);
      const z = -width * (near * 0.5 + rest * 0.1);
      const { style } = card.node;
      style.transform = `translate3d(${x.toFixed(2)}px, 0, ${z.toFixed(2)}px) rotateY(${(-side * near * 44).toFixed(2)}deg)`;
      // A card swaps ends at the far side of the ring, so it fades before it gets there.
      const seen = size === 1 ? 1 : Math.max(0, Math.min(1, size / 2 - away));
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

  /* ---------- what the page calls ---------- */

  function render(candidates) {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    films = candidates;
    position = 0;
    spread = 0;
    parted = false;
    idle = films.length > 0;
    root.classList.toggle('is-empty', !idle);

    let copies = 0;
    if (idle) copies = films.length === 1 ? 1 : Math.ceil(RING_MIN / films.length);
    cards = Array.from({ length: copies }, () => films.map(createCard)).flat();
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
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    spread = 0;
    layout();

    const index = Math.floor(Math.random() * films.length);
    const winner = films[index];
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
