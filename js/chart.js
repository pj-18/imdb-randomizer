/**
 * Progress: the numbers, and a ruler lit as far as you have got.
 *
 * The numbers carry the exact values and the ruler the at-a-glance progress, so the ruler is one
 * labelled image to a screen reader and its marks are decoration.
 */

function node(tag, className, text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

export function createChart(root) {
  const stats = node('dl', 'stats');
  const [watchedValue, leftValue, percentValue] = ['watched', 'to go', 'of the way there'].map(
    (label) => {
      const pair = node('div');
      const value = node('dd', '', '0');
      pair.append(node('dt', '', label), value);
      stats.append(pair);
      return value;
    }
  );

  const ruler = node('div', 'ruler');
  ruler.setAttribute('role', 'img');
  ruler.append(node('i', 'ruler__track'), node('i', 'ruler__fill'), node('i', 'ruler__mark'));

  root.append(stats, ruler);

  /** @param {{watched:number,total:number,scoped:boolean}} data */
  function update({ watched, total, scoped = false }) {
    const left = Math.max(total - watched, 0);
    const fraction = total > 0 ? watched / total : 0;
    const pct = Math.round(fraction * 100);

    watchedValue.textContent = String(watched);
    leftValue.textContent = String(left);
    percentValue.textContent = `${pct}%`;

    ruler.style.setProperty('--done', `${fraction * 100}%`);
    ruler.setAttribute(
      'aria-label',
      `${watched} of ${total} ${scoped ? 'matching ' : ''}films watched (${pct}%), ` +
        `${left} not watched.`
    );
  }

  return { update };
}
