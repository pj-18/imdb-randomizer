/**
 * Progress: how many are watched, and a ruler lit as far, marked like the scale on a lens.
 *
 * The words carry the exact values, so the ruler is decoration.
 */

export function createChart(root) {
  const line = document.createElement('p');
  line.className = 'progress__count';
  const watchedValue = document.createElement('b');
  const rest = document.createElement('span');
  line.append(watchedValue, ' ', rest);

  const ruler = document.createElement('div');
  ruler.className = 'ruler';
  ruler.setAttribute('aria-hidden', 'true');
  for (const part of ['track', 'fill', 'mark']) {
    const i = document.createElement('i');
    i.className = `ruler__${part}`;
    ruler.append(i);
  }

  root.append(line, ruler);

  /** @param {{watched:number,total:number,scoped:boolean}} data */
  function update({ watched, total, scoped = false }) {
    watchedValue.textContent = String(watched);
    rest.textContent = `of ${total} ${scoped ? 'matching films ' : ''}watched`;
    ruler.style.setProperty('--done', `${total > 0 ? (watched / total) * 100 : 0}%`);
  }

  return { update };
}
