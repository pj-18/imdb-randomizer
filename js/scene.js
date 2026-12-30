/**
 * What is behind the page: a wash of colour from the poster in the middle of the reel, and the picked
 * film's own still once the reel stops.
 *
 * It is decoration. Without a still, or with data saving on, the colour stays by itself.
 */

const FADE_MS = 1_600; // As scene-in in styles.css.

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** The 1200px version where 1920px would be wasted. The still covers the screen, so height counts. */
function sized(url) {
  const needed =
    Math.max(window.innerWidth, (window.innerHeight * 16) / 9) *
    Math.min(window.devicePixelRatio || 1, 2);
  return needed > 1300 ? url : url.replace('-1920-1920-1080-1080-', '-1200-1200-675-675-');
}

/**
 * A poster reduced to a few soft patches of colour. Shrinking it to a handful of pixels and growing
 * it back in steps is a blur that costs nothing to keep on screen, unlike a CSS one this large.
 * (Letterboxd's images can be drawn but not read, so the page can't work out the colours itself.)
 */
function wash(img) {
  let from = img;
  for (const [width, height] of [[40, 40], [8, 6], [16, 12], [32, 24], [64, 48], [128, 96]]) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(from, 0, 0, width, height);
    from = canvas;
  }
  return from;
}

async function load(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

/** A layer that shows one picture at a time, fading the next in over the last. */
function createLayer(root, className) {
  let turn = 0; // A picture that finishes loading after a newer request is dropped.
  return {
    /** @returns {Promise<boolean>} whether the picture went up */
    async show(make) {
      turn += 1;
      const mine = turn;
      let node;
      try {
        node = await make();
      } catch {
        return false;
      }
      if (mine !== turn) return false;
      node.classList.add(className);
      const old = [...root.children];
      root.append(node);
      // The old one stays underneath until it is fully covered.
      setTimeout(() => old.forEach((o) => o.remove()), reducedMotion.matches ? 0 : FADE_MS);
      return true;
    },
    /** Drops whatever is still loading. */
    cancel() {
      turn += 1;
    },
  };
}

/**
 * @param {HTMLElement} root the fixed layer
 * @param {HTMLElement} stage the section it is lit behind; it dims everywhere else
 */
export function createScene(root, stage) {
  const saving = navigator.connection?.saveData === true;
  const glows = createLayer(root.querySelector('.scene__glow'), 'scene__wash');
  const stills = createLayer(root.querySelector('.scene__stills'), 'scene__still');

  new IntersectionObserver(
    ([entry]) => root.classList.toggle('is-away', !entry.isIntersecting),
    { rootMargin: '-45% 0px -45% 0px' } // What is at the middle of the window.
  ).observe(stage);

  return {
    /** Colours the page from this film's poster. */
    glow: (film) => glows.show(async () => wash(await load(film.thumb))),

    /** Starts loading a still that will be wanted in a moment. */
    prepare(film) {
      if (film.still && !saving) load(sized(film.still)).catch(() => {});
    },

    /** Puts this film's still on the screen. */
    async show(film) {
      stills.cancel();
      if (!film.still || saving) return;
      const shown = await stills.show(async () => {
        const img = await load(sized(film.still));
        img.alt = '';
        return img;
      });
      // Not while loading: by then clear() may have been called, and there would be no picture.
      if (shown) root.classList.add('has-still');
    },

    /** Back to the colour alone. */
    clear() {
      stills.cancel();
      root.classList.remove('has-still');
    },

    /** House lights down while the reel turns. */
    dim: (on) => root.classList.toggle('is-dim', on),
  };
}
