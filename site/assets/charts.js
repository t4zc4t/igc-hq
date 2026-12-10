// small hand-drawn svg charts, no library
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PALETTE = ['#E8475B', '#C8A97E', '#7FA7A0', '#B48AD0', '#A9C48A', '#E0B35A', '#7C93C9', '#D9779A',
  '#9C8C6E', '#CFC6B8', '#C8875A', '#6FB3C4', '#8E6FB8'];

// horizontal bars, one per item
export function hbar(items, fmt = v => v, max) {
  const W = 560, row = 26, top = 6;
  const labelW = Math.min(190, Math.max(70, 10 + 7.2 * Math.max(...items.map(i => String(i.label || '').length))));
  const room = 40 + 7 * Math.max(...items.map(i => (String(fmt(i.value)) + ' ' + (i.note || '')).length));
  const top1 = max || Math.max(1, ...items.map(i => i.value));
  const H = top + items.length * row + 4;
  const bars = items.map((it, i) => {
    const y = top + i * row;
    const w = Math.max(2, (W - labelW - room) * it.value / top1);
    const label = it.href ? `<a href="${esc(it.href)}"><text class="lbl" x="${labelW - 8}" y="${y + 15}" text-anchor="end">${esc(it.label)}</text></a>`
      : `<text class="lbl" x="${labelW - 8}" y="${y + 15}" text-anchor="end">${esc(it.label)}</text>`;
    return `${label}<rect x="${labelW}" y="${y + 4}" width="${w}" height="15" rx="3" fill="${it.color || 'var(--gold)'}"/>
      <text class="val" x="${labelW + w + 6}" y="${y + 15}">${esc(fmt(it.value))}${it.note ? ` <tspan class="dim" fill="var(--dim)">${esc(it.note)}</tspan>` : ''}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img">${bars}</svg>`;
}

// stacked columns, one per label
export function stacked(labels, series) {
  const W = 560, H = 220, left = 30, bottom = 22, top = 10;
  const totals = labels.map((_, i) => series.reduce((a, s) => a + s.values[i], 0));
  const max = Math.max(1, ...totals);
  const colW = (W - left) / labels.length;
  const bw = Math.min(colW * .64, 44);
  const y = v => top + (H - top - bottom) * (1 - v / max);
  const grid = [0, .5, 1].map(f => `<line x1="${left}" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="var(--line)"/><text x="${left - 4}" y="${y(max * f) + 4}" text-anchor="end">${Math.round(max * f)}</text>`).join('');
  const cols = labels.map((l, i) => {
    let acc = 0;
    const x = left + i * colW + (colW - bw) / 2;
    const rects = series.map(s => {
      const v = s.values[i];
      if (!v) return '';
      const r = `<rect x="${x}" y="${y(acc + v)}" width="${bw}" height="${y(acc) - y(acc + v)}" fill="${s.color}"><title>${esc(s.label)}: ${v}</title></rect>`;
      acc += v;
      return r;
    }).join('');
    return `${rects}<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img">${grid}${cols}</svg>`;
}

// two-sided bars around a middle line (out on the left, in on the right)
export function diverging(items, aName, bName) {
  const W = 560, row = 26, top = 20;
  const labelW = Math.min(170, Math.max(70, 10 + 7.2 * Math.max(...items.map(i => String(i.label).length))));
  const mid = labelW + (W - labelW) / 2;
  const max = Math.max(1, ...items.flatMap(i => [i.a, i.b]));
  const span = (W - mid - 34);
  const H = top + items.length * row + 4;
  const head = `<text x="${mid - 6}" y="12" text-anchor="end">${esc(aName)}</text><text x="${mid + 6}" y="12">${esc(bName)}</text>`;
  const bars = items.map((it, i) => {
    const yy = top + i * row;
    const wa = span * it.a / max, wb = span * it.b / max;
    return `<text class="lbl" x="${labelW}" y="${yy + 15}" text-anchor="end">${esc(it.label)}</text>
      <rect x="${mid - wa}" y="${yy + 4}" width="${Math.max(wa, 1)}" height="15" rx="3" fill="var(--loss)"/>
      <rect x="${mid}" y="${yy + 4}" width="${Math.max(wb, 1)}" height="15" rx="3" fill="var(--win)"/>
      <text class="val" x="${mid - wa - 5}" y="${yy + 15}" text-anchor="end">${it.a}</text>
      <text class="val" x="${mid + wb + 5}" y="${yy + 15}">${it.b}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img">${head}<line x1="${mid}" x2="${mid}" y1="16" y2="${H}" stroke="var(--line)"/>${bars}</svg>`;
}
