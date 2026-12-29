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

  const percent = document.createElement('span');
  percent.className = 'ruler__percent';
  ruler.append(percent);

  root.append(line, ruler);

  /** @param {{watched:number,total:number,scoped:boolean}} data */
  function update({ watched, total, scoped = false }) {
    watchedValue.textContent = String(watched);
    rest.textContent = `of ${total} ${scoped ? 'matching films ' : ''}watched`;
    const done = total > 0 ? (watched / total) * 100 : 0;
    ruler.style.setProperty('--done', `${done}%`);
    // One decimal place: a film is 0.4% of 250, which would otherwise round away to 0%.
    percent.textContent = `${Math.round(done * 10) / 10}%`;
  }

  return { update };
}
