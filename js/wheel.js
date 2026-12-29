/**
 * The spin wheel.
 *
 * 250 segments would be unreadable slivers, so each spin samples a handful of candidates
 * from the unwatched pool onto readable wedges. Every unwatched film stays reachable because
 * the sample is redrawn each spin.
 *
 * The winner is chosen *first* and the animation is then aimed at it, rather than reading a
 * result off a rendered angle. That makes the outcome correct by construction — no rounding
 * or easing quirk can disagree with what the light shows.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const CX = 200;
const CY = 200;
const R = 199;
/** Titles run along this circle, just inside the rim. */
const LABEL_R = 179;
/** Half the height of a capital, to centre a title on that circle whichever way up it is. */
const HALF_CAP = 5;

/** Few enough for a title to be read at a glance. */
export const SEGMENT_COUNT = 8;

/** The light falling on the wheel, and the winner's poster in it. As wide as one of 8 wedges. */
const LIGHT_DEG = 45;
const ART_R = 162;

const SPIN_MS = 5200;
const MIN_TURNS = 4;
const MAX_TURNS = 6;
/** Dips below zero, so the wheel is drawn back a few degrees first, then coasts to a stop. */
const SPIN_EASING = 'cubic-bezier(0.3, -0.06, 0.2, 1)';
/** When the wheel is at its fastest, and titles can be turned over without it showing. */
const BLUR_MS = 1200;

const TITLE_MAX_CHARS = 15;

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function el(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Point on the wheel edge. `deg` is a standard math angle (0 = pointing right). */
function polar(deg, radius) {
  const rad = (deg * Math.PI) / 180;
  return [CX + radius * Math.cos(rad), CY + radius * Math.sin(rad)];
}

const at = (deg, radius) => polar(deg, radius).map((v) => v.toFixed(3)).join(' ');

/**
 * A wedge centred on 12 o'clock, where the light falls.
 */
function wedge(spanDeg, radius, attrs = {}) {
  const from = at(-90 - spanDeg / 2, radius);
  const to = at(-90 + spanDeg / 2, radius);
  const d = `M ${CX} ${CY} L ${from} A ${radius} ${radius} 0 0 1 ${to} Z`;
  return el('path', { d, ...attrs });
}

/**
 * Trims a label to the length of its arc.
 *
 * A fixed character count is not good enough, as letters differ so much in width. Measuring the
 * rendered text is the only way to be sure it fits. It has to be measured again once the web font
 * is in, so app.js renders the wheel a second time then.
 */
function fitLabel(node, full, budget) {
  const cut = (length) => `${full.slice(0, length).replace(/[\s\-–—:,.]+$/, '')}…`;
  const measure = () => node.getComputedTextLength();
  node.textContent = full;

  // Returns 0 when the SVG is not being rendered; fall back to a conservative cut.
  if (measure() === 0) {
    if (full.length > TITLE_MAX_CHARS) node.textContent = cut(TITLE_MAX_CHARS - 1);
    return;
  }
  if (measure() <= budget) return;

  let lo = 1;
  let hi = full.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    node.textContent = cut(mid);
    if (measure() <= budget) lo = mid;
    else hi = mid - 1;
  }
  node.textContent = cut(lo);
}

function shuffle(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Up to SEGMENT_COUNT films drawn at random from the pool. */
export function sampleCandidates(pool, size = SEGMENT_COUNT) {
  return shuffle(pool).slice(0, Math.min(size, pool.length));
}

/** An arc for titles to sit on, centred on 12 o'clock. The turned one reads from the other side. */
function labelArc(spanDeg, turned) {
  const radius = LABEL_R + (turned ? HALF_CAP : -HALF_CAP);
  const left = at(-90 - spanDeg / 2, radius);
  const right = at(-90 + spanDeg / 2, radius);
  const [from, to, sweep] = turned ? [right, left, 0] : [left, right, 1];
  return el('path', {
    id: turned ? 'wheel-arc-turned' : 'wheel-arc',
    d: `M ${from} A ${radius} ${radius} 0 0 ${sweep} ${to}`,
  });
}

function fixedDefs() {
  const defs = el('defs');
  const light = el('radialGradient', {
    id: 'wheel-light',
    gradientUnits: 'userSpaceOnUse',
    cx: CX,
    cy: CY - R,
    r: R * 0.8,
  });
  light.append(
    el('stop', { offset: 0, 'stop-color': '#ffd9a0', 'stop-opacity': 0.42 }),
    el('stop', { offset: 1, 'stop-color': '#ffb627', 'stop-opacity': 0 })
  );
  const clip = el('clipPath', { id: 'wheel-art-clip', clipPathUnits: 'userSpaceOnUse' });
  clip.append(wedge(LIGHT_DEG, ART_R));
  defs.append(light, clip);
  return defs;
}

export function createWheel(svg) {
  const defs = el('defs');
  const rotor = el('g', { class: 'wheel-rotor' });
  // The disc and the light stand still; only the titles and the lines between them turn. The hub
  // is the button.
  svg.append(
    fixedDefs(),
    defs,
    el('circle', { class: 'wheel-disc', cx: CX, cy: CY, r: R }),
    wedge(LIGHT_DEG, R, { fill: 'url(#wheel-light)' }),
    rotor
  );

  let rotation = 0;
  let current = [];
  let labels = [];

  /** Turns over the titles on the lower half, so that none is upside down when it stops. */
  function orient() {
    labels.forEach((label, i) => {
      const deg = ((((i + 0.5) * 360) / labels.length + rotation) % 360 + 360) % 360;
      label.setAttribute('href', deg > 100 && deg < 260 ? '#wheel-arc-turned' : '#wheel-arc');
    });
  }

  function render(candidates) {
    current = candidates;
    labels = [];
    rotor.replaceChildren();
    rotor.classList.remove('has-winner');
    defs.replaceChildren();

    const n = candidates.length;
    if (n === 0) return;

    const span = 360 / n;
    // Rest with a title in the light, not a line.
    rotation = -span / 2;
    rotor.style.transform = `rotate(${rotation}deg)`;

    // Kept short of a half turn, so that with one or two films the title doesn't wrap round.
    const labelSpan = Math.min(span, 150);
    const labelBudget = (labelSpan / 180) * Math.PI * (LABEL_R - HALF_CAP) - 18;
    defs.append(labelArc(labelSpan, false), labelArc(labelSpan, true));

    candidates.forEach((movie, i) => {
      const group = el('g', {
        class: 'wheel-seg',
        transform: `rotate(${(i + 0.5) * span} ${CX} ${CY})`,
      });
      const text = el('text', { class: 'wheel-label', 'text-anchor': 'middle' });
      const label = el('textPath', { href: '#wheel-arc', startOffset: '50%' });
      text.append(label);
      group.append(text);
      rotor.append(group);
      labels.push(label);
      // Measured after it is in the document, where it has a rendered length.
      fitLabel(label, movie.title, labelBudget);
    });

    if (n > 1) {
      let d = '';
      for (let i = 0; i < n; i += 1) d += `M ${CX} ${CY} L ${at(i * span - 90, R)} `;
      rotor.append(el('path', { class: 'wheel-lines', d }));
    }
    orient();
  }

  /** Shows the winner's poster in the light and turns the other titles down, until next render. */
  function reveal(index) {
    const { poster, thumb } = current[index];
    const group = rotor.children[index];
    const src = poster || thumb;
    if (src) {
      const width = 2 * ART_R * Math.sin((LIGHT_DEG / 360) * Math.PI);
      const art = el('image', {
        class: 'wheel-art',
        href: src,
        x: CX - width / 2,
        y: CY - ART_R,
        width,
        height: width * 1.5,
        preserveAspectRatio: 'xMidYMid slice',
        'clip-path': 'url(#wheel-art-clip)',
      });
      // Without it, the title in the light says enough.
      art.addEventListener('error', () => art.remove());
      group.prepend(art);
    }
    group.classList.add('is-winner');
    rotor.classList.add('has-winner');
  }

  /**
   * Spins to a randomly chosen candidate and resolves with it.
   * @param {Array} candidates already rendered on the wheel
   */
  function spin(candidates = current) {
    const n = candidates.length;
    if (n === 0) return Promise.resolve(null);

    const index = Math.floor(Math.random() * n);
    const winner = candidates[index];
    const span = 360 / n;

    // Rotation that brings segment `index` to the middle of the light, plus whole turns.
    const centreFromTop = (index + 0.5) * span;
    const targetMod = (360 - centreFromTop) % 360;
    const currentMod = ((rotation % 360) + 360) % 360;
    const delta = (targetMod - currentMod + 360) % 360;
    const turns = MIN_TURNS + Math.floor(Math.random() * (MAX_TURNS - MIN_TURNS + 1));

    const from = rotation;
    rotation = from + turns * 360 + delta;

    const settle = () => {
      rotor.style.transform = `rotate(${rotation}deg)`;
      orient();
      reveal(index);
      return winner;
    };

    if (prefersReducedMotion()) return Promise.resolve(settle());

    const animation = rotor.animate(
      [{ transform: `rotate(${from}deg)` }, { transform: `rotate(${rotation}deg)` }],
      { duration: SPIN_MS, easing: SPIN_EASING, fill: 'forwards' }
    );

    setTimeout(orient, BLUR_MS);
    new Image().src = winner.poster || winner.thumb || ''; // So that it is there on landing.

    return animation.finished.then(() => {
      animation.cancel(); // Hand the final angle to a plain style so it survives re-render.
      return settle();
    });
  }

  return { render, spin };
}
