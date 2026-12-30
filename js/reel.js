/**
 * The poster reel: a curved row of posters that whips past and stops on one.
 *
 * The reel loops every film that can be picked, in a shuffled order. 250 posters would be a lot to
 * draw, so only the cards near the middle are in the page: they come and go as it turns.
 *
 * The winner is chosen *first* and the animation is then aimed at it, rather than reading a result
 * off wherever the reel happens to stop. That makes the outcome correct by construction.
 */

/** Cards in the page at a time, at the most. */
export const WINDOW = 20;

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
/** Posters fetched ahead on each side of the cards in the page. */
const AHEAD = 4;
/** A list longer than this is too long to spin all the way to the winner's place in it. */
const LONG = MIN_TRAVEL + 2 * WINDOW + 6;
/** How long a spin waits for posters that are still loading. */
const PATIENCE_MS = 600;
/** A turn by hand: how far a drag or a sideways swipe goes for one card, in card widths. */
const DRAG_STEP = 0.72;
/** Pixels a pointer moves before a press counts as a drag, not a click. */
const DRAG_SLACK = 6;
/** How quickly a turn by hand closes on where it is heading: the time to cover about two thirds. */
const FOLLOW_MS = 70;
/** The same for a trackpad, which moves in small steps and should be kept up with. */
const TRACK_MS = 40;
/** A wheel step this big, this long after the last, is a click of a mouse wheel: one card. */
const NOTCH = { pixels: 50, apart: 40 };
/** How long a trackpad has to stay still before the reel squares up to a card. */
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
 * The pool in a shuffled order: by the numbers in `luck`. While they are kept, the films keep their
 * order round the reel as the pool changes.
 *
 * @param {Map<string, number>} luck film id to a random number, filled in as films are first seen
 */
export function shuffle(pool, luck) {
  for (const film of pool) if (!luck.has(film.id)) luck.set(film.id, Math.random());
  return [...pool].sort((a, b) => luck.get(a.id) - luck.get(b.id));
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
  /** The cards in the page, by their film's place in the list. */
  let cards = new Map();
  /** Every card made so far, by film id, so that a poster coming round again is already there. */
  const made = new Map();
  /** During a long spin, the winner stands in at the place where the reel will stop. */
  let stand = null;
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
  /** Where a turn by hand is heading, in cards, and how quickly. Null when there is none. */
  let goal = null;
  let pace = FOLLOW_MS;
  let wheelTimer = 0;
  let wheeledAt = -Infinity;
  let scrolledAt = -Infinity;
  let timer = 0;
  let frame = 0;
  let morph = 0;
  /** Cards fading out after a change of films. */
  let leaving = [];

  /* ---------- drawing ---------- */

  /** Cards in the page, and how far left of the middle the first of them can be. */
  function span() {
    const size = Math.min(films.length, WINDOW);
    // At rest, as many cards to the right of the middle as to the left, or one more.
    return { size, start: -Math.floor((size - 1) / 2) - 0.5 };
  }

  const filmAt = (place) => (stand?.place === place ? stand.film : films[place]);

  function cardFor(film) {
    let card = made.get(film.id);
    if (!card) made.set(film.id, (card = createCard(film)));
    return card;
  }

  /** Puts in the page the cards that belong there now, and takes out the rest. */
  function mount() {
    const { size, start } = span();
    const first = Math.ceil(position + start);
    const next = new Map();
    for (let at = first; at < first + size; at += 1) {
      const place = mod(at, films.length);
      const film = filmAt(place);
      let card = cards.get(place);
      if (card?.film !== film) {
        card = cardFor(film);
        // The stand-in can be in view along with the film's own card.
        if ([...next.values()].includes(card)) card = createCard(film);
      }
      card.at = at;
      next.set(place, card);
    }
    const staying = new Set(next.values());
    for (const card of cards.values()) if (!staying.has(card)) card.node.remove();
    for (const card of staying) if (!card.node.isConnected) root.append(card.node);
    cards = next;
  }

  function layout() {
    mount();
    const { size, start } = span();
    const leave = root.clientWidth / 2 + width;
    for (const card of cards.values()) {
      const offset = card.at - position;
      const away = Math.abs(offset);
      const side = Math.sign(offset);
      const near = Math.min(away, 1);
      const rest = away - near;

      const x = side * (width * (near * 0.9 + rest * 0.56) + spread * leave);
      const z = -width * (near * 0.5 + rest * 0.1);
      const { style } = card.node;
      style.transform = `translate3d(${x.toFixed(2)}px, 0, ${z.toFixed(2)}px) rotateY(${(-side * near * 44).toFixed(2)}deg)`;
      // A card comes and goes half a place beyond the last one, so it fades on the way there.
      const seen = Math.max(0, Math.min(1, 2 * Math.min(offset - start, start + size - offset)));
      style.opacity = parted && away < 0.5 ? 0 : seen.toFixed(3);
      card.img.style.opacity = (1 - Math.min(0.75, near * 0.3 + rest * 0.11)).toFixed(3);

      const level = 100 - Math.round(away * 2);
      if (level !== card.level) {
        card.level = level;
        style.zIndex = level;
      }
    }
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

  const middle = () => cards.get(mod(Math.round(position), films.length));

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
    // The posters just past each end, so that they are there when a turn brings them in.
    const reach = Math.min(films.length, WINDOW + 2 * AHEAD) / 2;
    for (let at = Math.floor(position - reach); at < position + reach; at += 1) {
      cardFor(films[mod(at, films.length)]);
    }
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
      position = mod(Math.round(position), films.length);
      settled();
      rest();
    }, HOLD_MS);
  }

  /* ---------- turning by hand ---------- */

  /** Stops whatever is moving the reel, ready for a hand to move it. */
  function hold() {
    clearTimeout(timer);
    clearTimeout(wheelTimer);
    wheelTimer = 0;
    cancelAnimationFrame(frame);
    endMorph();
    goal = null;
    spread = 0;
  }

  /** Forgets a drag or a wheel turn that the page has overtaken. */
  function letGo() {
    clearTimeout(wheelTimer);
    wheelTimer = 0;
    drag = null;
    goal = null;
    root.classList.remove('is-dragging');
  }

  /** The end of a turn by hand: square to a card, and settled on it. */
  function arrive() {
    position = mod(Math.round(goal), films.length);
    goal = null;
    layout();
    settled();
    rest();
  }

  /**
   * Eases the reel towards card `to`, counted on from where it is. A new `to` while it is moving
   * carries on from the speed it has, so wheel clicks and arrow presses run together. Once it gets
   * there, and no trackpad is still moving it, the reel has settled.
   */
  function follow(to, ms = FOLLOW_MS) {
    if (goal === null) {
      hold();
      let last = performance.now() - 16;
      const tick = (now) => {
        const passed = Math.max(0, now - last);
        last = now;
        position += (goal - position) * (prefersReducedMotion() ? 1 : 1 - Math.exp(-passed / pace));
        if (Math.abs(goal - position) > 0.004 || wheelTimer) {
          layout();
          frame = requestAnimationFrame(tick);
          return;
        }
        arrive();
      };
      frame = requestAnimationFrame(tick);
    }
    goal = to;
    pace = ms;
    // Without motion there is nothing to ease. A trackpad still has to finish.
    if (prefersReducedMotion() && ms !== TRACK_MS) {
      cancelAnimationFrame(frame);
      arrive();
    }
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
    const velocity = e.timeStamp - at < 80 ? -speed / (width * DRAG_STEP) : 0;
    const to = Math.round(position + Math.max(-5, Math.min(5, velocity * 150)));
    // Leaves the hand at the speed it had.
    const match = (to - position) / velocity;
    follow(to, match > 0 ? Math.max(FOLLOW_MS, Math.min(220, match)) : FOLLOW_MS);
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
      const notch = e.deltaMode !== 0 || (Math.abs(delta) >= NOTCH.pixels && now - wheeledAt > NOTCH.apart);
      wheeledAt = now;
      clearTimeout(wheelTimer);
      wheelTimer = 0;
      const from = goal ?? position;
      // No further ahead of the posters than this.
      const near = (to) => Math.max(Math.round(position) - 5, Math.min(Math.round(position) + 5, to));
      if (notch) {
        follow(near(delta > 0 ? Math.floor(from + 0.001) + 1 : Math.ceil(from - 0.001) - 1));
        return;
      }
      follow(near(from + Math.max(-1, Math.min(1, delta / 200))), TRACK_MS);
      wheelTimer = setTimeout(() => {
        wheelTimer = 0;
        // On to the next card in the direction of travel, unless it has barely left this one.
        follow(delta > 0 ? Math.ceil(goal - 0.15) : Math.floor(goal + 0.15));
      }, WHEEL_REST_MS);
    },
    { passive: false }
  );

  root.addEventListener('keydown', (e) => {
    if (!idle || films.length === 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      if (films.length < 2) return;
      const target = Math.round(goal ?? position) + (e.key === 'ArrowRight' ? 1 : -1);
      onTurn(films[mod(target, films.length)]);
      follow(target);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) open(Math.round(goal ?? position) - position);
    }
  });

  root.addEventListener('click', (e) => {
    const node = e.target.closest('.card');
    const card = [...cards.values()].find((c) => c.node === node);
    if (!dragged && card) open(card.at - position);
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
    const shown = new Set(cards.values());
    leaving.forEach((card) => shown.has(card) || card.node.remove());
    leaving = [];
  }

  /**
   * Takes the reel from the films it has to `next`. A film in view on both keeps its card, poster
   * and all, and slides to its new place; the rest fade out or in.
   */
  function change(next) {
    endMorph();
    const was = new Map([...cards.values()].map((card) => [card, card.at - position]));
    const places = new Map(next.map((film, i) => [film.id, i]));
    // The list starts from the film nearest the middle that is staying, which holds its ground.
    const [nearest] = [...was]
      .filter(([card]) => places.has(card.film.id))
      .sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]));
    const at = nearest ? places.get(nearest[0].film.id) : 0;
    films = [...next.slice(at), ...next.slice(0, at)];
    position = 0;

    const before = new Map([...was.keys()].map((card) => [card, card.node.style.cssText]));
    cards = new Map();
    layout(); // Works out where everything ends up.
    const shown = [...cards.values()];
    leaving = [...was.keys()].filter((card) => !shown.includes(card));
    // One that has to change sides would fly across the others, so it arrives like a new one.
    const arriving = shown.filter((card) => {
      if (!was.has(card)) return true;
      const from = was.get(card);
      return from * card.at < 0 && Math.abs(card.at - from) > 2;
    });
    for (const card of shown) {
      if (arriving.includes(card)) card.node.style.opacity = 0;
      else card.node.style.cssText = before.get(card);
      card.level = null;
    }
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

  function render(next) {
    letGo();
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    stand = null;
    spread = 0;
    parted = false;
    idle = next.length > 0;
    root.classList.toggle('is-empty', !idle);
    root.classList.toggle('is-single', next.length < 2);
    root.tabIndex = idle ? 0 : -1;

    if (cards.size > 0 && !prefersReducedMotion()) {
      change(next);
      if (idle) settled();
      return;
    }
    const front = cards.size > 0 ? next.indexOf(middle()?.film) : 0;
    endMorph();
    films = next;
    position = Math.max(0, front);
    cards = new Map();
    root.replaceChildren();
    if (!idle) return;

    layout();
    settled();
    if (prefersReducedMotion()) return;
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

    const count = films.length;
    const index = Math.floor(Math.random() * count);
    const winner = films[index];
    onChosen(winner);

    let end = index;
    // A lone poster has nothing to spin past.
    if (count > 1 && !prefersReducedMotion()) {
      const from = position;
      let travel;
      if (count > LONG) {
        end = Math.round(from) + MIN_TRAVEL;
        // Further if the winner's own card would be in view there: it changes places afterwards.
        const apart = Math.abs(mod(index - end + count / 2, count) - count / 2);
        if (apart > 0 && apart <= WINDOW / 2 + 1) end += WINDOW + 2;
        travel = end - from;
        end = mod(end, count);
        stand = { place: end, film: winner };
      } else {
        travel = mod(index - from, count);
        while (travel < MIN_TRAVEL) travel += count;
      }
      // The posters that will pass.
      const passing = [];
      for (let at = Math.round(from); at <= from + travel + WINDOW / 2; at += 1) {
        passing.push(cardFor(filmAt(mod(at, count))).img.decode().catch(() => {}));
      }
      await Promise.race([Promise.all(passing), wait(PATIENCE_MS)]);

      sharpen(cardFor(winner));
      await animate(SPIN_MS, (t) => {
        position = from + spinAt(t, travel);
      });
    }
    if (stand) {
      // The winner and the film whose place it took swap, well out of view of each other.
      [films[index], films[end]] = [films[end], films[index]];
      stand = null;
    }
    position = end;
    layout();
    settled();
    return winner;
  }

  /** Brings the card `travel` cards from the middle to it, and hands its film to the page. */
  async function open(travel) {
    if (!idle) return;
    idle = false;
    letGo();
    hold();
    const from = position;
    const end = Math.round(from + travel);
    const film = films[mod(end, films.length)];
    sharpen(cardFor(film));
    if (Math.abs(travel) > 0.01 && !prefersReducedMotion()) {
      await animate(250 + 90 * Math.min(4, Math.abs(travel)), (t) => {
        position = from + (end - from) * easeInOut(t);
      });
    }
    position = mod(end, films.length);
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
