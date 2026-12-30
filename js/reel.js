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
/** A turn by hand: how far a drag or a sideways swipe goes for one card, in card widths. */
const DRAG_STEP = 0.72;
/** Pixels a pointer moves before a press counts as a drag, not a click. */
const DRAG_SLACK = 6;
/** How long a wheel has to stay still before the reel squares up to a card. */
const WHEEL_REST_MS = 140;
/** A page scroll this recent carries on, even if a poster arrives under the pointer. */
const PAGE_SCROLL_MS = 250;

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
  // The browser's own picture drag would take the pointer from the reel.
  img.draggable = false;
  img.addEventListener('load', () => title.remove());
  img.addEventListener('error', () => img.remove());
  img.src = film.thumb;
  node.append(title, img);
  return { film, node, img, sharp: false, level: null };
}

/**
 * @param {HTMLElement} root
 * @param {object} options
 * @param {(film: object) => void} options.onCentre called with the film that is now in the middle
 * @param {(film: object) => void} options.onOpen called with a clicked film, once it is in the middle
 * @param {(film: object) => void} options.onTurn called with the film an arrow key turns to
 */
export function createReel(root, { onCentre, onOpen, onTurn }) {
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
  let focused = false;
  /** The press that may become a drag. */
  let drag = null;
  let dragged = false;
  /** The card a turn by hand is heading for. */
  let aim = null;
  let wheelTimer = 0;
  let wheeledAt = -Infinity;
  let scrolledAt = -Infinity;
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
    if (!idle || !inView || hovered || focused || drag || document.hidden || films.length < 2) return;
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

  /* ---------- turning by hand ---------- */

  /** Stops whatever is moving the reel, ready for a hand to move it. */
  function hold() {
    clearTimeout(timer);
    clearTimeout(wheelTimer);
    cancelAnimationFrame(frame);
    endMorph();
    aim = null;
    spread = 0;
  }

  /** Forgets a drag or a wheel turn that the page has overtaken. */
  function letGo() {
    clearTimeout(wheelTimer);
    drag = null;
    aim = null;
    root.classList.remove('is-dragging');
  }

  /** Runs on to card `target`, counted on from where the reel is, and squares up to it. */
  async function glideTo(target) {
    hold();
    aim = target;
    const from = position;
    if (!prefersReducedMotion()) {
      const ms = 250 + 90 * Math.min(5, Math.abs(target - from));
      await animate(ms, (t) => {
        position = from + (target - from) * easeOut(t);
      });
    }
    aim = null;
    position = mod(target, cards.length);
    layout();
    settled();
    rest();
  }

  const turnable = () => idle && films.length > 1;

  root.addEventListener('pointerdown', (e) => {
    dragged = false;
    if (!turnable() || !e.isPrimary || e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, from: position, moving: false, last: e.clientX, at: e.timeStamp, speed: 0 };
    clearTimeout(timer);
  });

  root.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag?.id) return;
    if (!drag.moving) {
      if (Math.abs(e.clientX - drag.x) < DRAG_SLACK) return;
      hold();
      drag.moving = true;
      // From here, so that the reel doesn't jump by the slack.
      drag.x = e.clientX;
      drag.from = position;
      root.setPointerCapture(e.pointerId);
      root.classList.add('is-dragging');
    }
    const ms = e.timeStamp - drag.at;
    if (ms > 0) drag.speed = (e.clientX - drag.last) / ms;
    drag.last = e.clientX;
    drag.at = e.timeStamp;
    position = drag.from - (e.clientX - drag.x) / (width * DRAG_STEP);
    layout();
  });

  function release(e) {
    if (e.pointerId !== drag?.id) return;
    const { moving, speed, at } = drag;
    letGo();
    if (!moving) return rest();
    dragged = true;
    // A flick carries on a few cards; a drag that stopped before letting go does not.
    const fling = e.timeStamp - at < 80 ? (-speed * 150) / (width * DRAG_STEP) : 0;
    glideTo(Math.round(position + Math.max(-5, Math.min(5, fling))));
  }

  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  // A mouse let go outside the reel, before it moved far enough to be captured.
  window.addEventListener('pointerup', release);

  window.addEventListener('scroll', () => (scrolledAt = performance.now()), { passive: true });

  root.addEventListener(
    'wheel',
    (e) => {
      if (!turnable() || e.ctrlKey) return; // Ctrl and the wheel is the browser's zoom.
      const sideways = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode ? 16 : 1);
      if (delta === 0) return;
      const now = performance.now();
      const turning = now - wheeledAt < PAGE_SCROLL_MS;
      // Up and down turns the reel only from a poster, and never cuts short a scroll of the page.
      if (!sideways && !turning && (!e.target.closest('.card') || now - scrolledAt < PAGE_SCROLL_MS)) {
        return;
      }
      e.preventDefault();
      wheeledAt = now;
      hold();
      position += Math.max(-1, Math.min(1, delta / 200));
      layout();
      // On to the next card in the direction of travel, unless it has barely left this one.
      const target = delta > 0 ? Math.ceil(position - 0.15) : Math.floor(position + 0.15);
      wheelTimer = setTimeout(() => glideTo(target), WHEEL_REST_MS);
    },
    { passive: false }
  );

  root.addEventListener('keydown', (e) => {
    if (!idle || films.length === 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      if (films.length < 2) return;
      const target = (aim ?? Math.round(position)) + (e.key === 'ArrowRight' ? 1 : -1);
      onTurn(cards[mod(target, cards.length)].film);
      glideTo(target);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) open(mod(aim ?? Math.round(position), cards.length));
    }
  });

  root.addEventListener('click', (e) => {
    const node = e.target.closest('.card');
    const index = cards.findIndex((card) => card.node === node);
    if (!dragged && index >= 0) open(index);
    dragged = false;
  });

  root.addEventListener('focus', () => {
    focused = root.matches(':focus-visible');
    rest();
  });
  root.addEventListener('blur', () => {
    focused = false;
    rest();
  });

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
    letGo();
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    films = candidates;
    spread = 0;
    parted = false;
    idle = films.length > 0;
    root.classList.toggle('is-empty', !idle);
    root.classList.toggle('is-single', films.length < 2);
    root.tabIndex = idle ? 0 : -1;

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
    letGo();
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

  /** Brings card `index` to the middle, the short way round, and hands its film to the page. */
  async function open(index) {
    if (!idle) return;
    idle = false;
    letGo();
    hold();
    const from = position;
    const travel = offsetOf(index, cards.length);
    const { film } = cards[index];
    sharpen(cards[index]);
    if (Math.abs(travel) > 0.01 && !prefersReducedMotion()) {
      await animate(250 + 90 * Math.min(4, Math.abs(travel)), (t) => {
        position = from + travel * easeInOut(t);
      });
    }
    position = index;
    layout();
    settled();
    onOpen(film);
  }

  /** Brings both sides back after a pick, with the same film still in the middle. */
  function reopen() {
    parted = false;
    idle = films.length > 0;
    if (prefersReducedMotion()) {
      spread = 0;
      return layout();
    }
    animate(PART_MS, (t) => {
      spread = 1 - easeOut(t);
    }).then(rest);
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

  return { render, spin, part, reopen, middleRect };
}
