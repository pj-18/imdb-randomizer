/**
 * The screen behind the page: wide stills from the films on the wheel, one fading into the next,
 * and the picked film's own still once the wheel stops.
 *
 * It is decoration. Without a still, or with data saving on, the page keeps its plain dark ground.
 */

const HOLD_MS = 10_000;
const FADE_MS = 2_000; // As scene-in in styles.css.

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** The 1200px version where 1920px would be wasted. The still covers the screen, so height counts. */
function sized(url) {
  const needed =
    Math.max(window.innerWidth, (window.innerHeight * 16) / 9) *
    Math.min(window.devicePixelRatio || 1, 2);
  return needed > 1300 ? url : url.replace('-1920-1920-1080-1080-', '-1200-1200-675-675-');
}

/**
 * @param {HTMLElement} root the fixed layer
 * @param {HTMLElement} credit names the film on screen
 * @param {HTMLElement[]} stages sections the still is lit behind; it dims everywhere else
 */
export function createScene(root, credit, stages) {
  const off = navigator.connection?.saveData === true;
  const stills = root.querySelector('.scene__stills');
  const dead = new Set(); // Stills that failed to load, so they are not tried again.
  let films = [];
  let next = 0;
  let onScreen = null;
  let back = false;
  let timer = 0;
  let turn = 0; // A still that finishes loading after a newer request is dropped.

  const lit = new Set();
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) lit.add(target);
        else lit.delete(target);
      }
      root.classList.toggle('is-away', lit.size === 0);
    },
    { rootMargin: '-45% 0px -45% 0px' } // What is at the middle of the window.
  );
  for (const stage of stages) watcher.observe(stage);

  /** Loads a film's still and fades it in. Resolves false if it could not be loaded. */
  async function put(film, mine) {
    if (film === onScreen) return true;
    const img = new Image();
    img.className = 'scene__still';
    img.alt = '';
    img.src = sized(film.still);
    try {
      await img.decode();
    } catch {
      dead.add(film.still);
      return false;
    }
    if (mine !== turn) return true;

    img.classList.toggle('scene__still--back', back);
    back = !back;
    const old = [...stills.children];
    stills.append(img);
    onScreen = film;
    credit.textContent = `On screen: ${film.title} (${film.year})`;
    // The old one stays underneath until it is fully covered.
    setTimeout(() => old.forEach((node) => node.remove()), reducedMotion.matches ? 0 : FADE_MS);
    return true;
  }

  async function advance(mine) {
    const usable = films.filter((film) => !dead.has(film.still));
    if (mine !== turn || usable.length === 0) return;

    // Nobody is looking, or they asked for less movement: keep what is there.
    const idle = document.hidden || root.classList.contains('is-away') || reducedMotion.matches;
    if (!idle || !usable.includes(onScreen)) {
      const film = usable[next % usable.length];
      next += 1;
      if (!(await put(film, mine))) {
        advance(mine);
        return;
      }
    }
    if (mine === turn) timer = setTimeout(() => advance(mine), HOLD_MS);
  }

  function start(list) {
    const withStills = list.filter((film) => film.still);
    if (off || withStills.length === 0) return;
    clearTimeout(timer);
    turn += 1;
    films = withStills;
    next = 0;
    advance(turn);
  }

  return {
    /** Runs through these films' stills, over and over. */
    play: start,
    /** Stays on one film. */
    hold: (film) => start([film]),
    /** House lights down while the wheel turns. */
    dim: (on) => root.classList.toggle('is-dim', on),
  };
}
