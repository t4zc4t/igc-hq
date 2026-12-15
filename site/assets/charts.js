// charts drawn as plain html, so they size to the page instead of scaling like a picture
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PALETTE = ['#E8475B', '#C8A97E', '#7FA7A0', '#B48AD0', '#A9C48A', '#E0B35A', '#7C93C9', '#D9779A',
  '#9C8C6E', '#CFC6B8', '#C8875A', '#6FB3C4', '#8E6FB8'];

const SHOWN = 8;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ITEMS = ':scope > .br, :scope > .dv:not(.head), :scope > .wrow, :scope > table > tbody > tr';
const itemsOf = box => [...box.querySelectorAll(ITEMS)];

// long lists page through in place: the card keeps its size, the rows slide over
export const pager = (total, per = SHOWN) => total > per
  ? `<div class="pager" data-pager data-per="${per}" data-at="0"><button type="button" data-step="-1" aria-label="Previous" disabled><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button><span class="pg-at">1–${per}</span><span class="pg-of">of ${total}</span><button type="button" data-step="1" aria-label="Next"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button></div>`
  : '';
function turn(pg, step) {
  const box = pg.previousElementSibling, items = itemsOf(box), per = +pg.dataset.per;
  const pages = Math.ceil(items.length / per);
  const at = Math.min(pages - 1, Math.max(0, +pg.dataset.at + step));
  if (at === +pg.dataset.at) return;
  // the first page sets the height, so a short last page never shrinks the card
  if (!box.dataset.fixed) { box.style.minHeight = box.offsetHeight + 'px'; box.dataset.fixed = 1; }
  pg.dataset.at = at;
  let k = 0;
  items.forEach((x, i) => {
    const show = i >= at * per && i < (at + 1) * per;
    x.classList.toggle('extra', !show);
    x.classList.remove('pgn', 'pgp');
    if (show && !calm) { void x.offsetWidth; x.classList.add(step > 0 ? 'pgn' : 'pgp'); x.style.setProperty('--k', k++); }
  });
  $$q(pg, 'button')[0].disabled = at === 0;
  $$q(pg, 'button')[1].disabled = at === pages - 1;
  pg.querySelector('.pg-at').textContent = `${at * per + 1}–${Math.min(items.length, (at + 1) * per)}`;
}
const $$q = (el, s) => [...el.querySelectorAll(s)];

// a half-width card left alone at the end of a run takes the whole row instead of leaving a hole
function pairUp(root) {
  const up = root.closest?.('.charts');
  const grids = up ? [up] : [...root.querySelectorAll('.charts')];
  for (const g of grids) {
    let open = null;
    for (const c of g.children) {
      c.classList.remove('solo');
      if (!c.offsetParent && getComputedStyle(c).display === 'none') continue;
      if (c.classList.contains('wide')) { open?.classList.add('solo'); open = null; continue; }
      open = open ? null : c;
    }
    open?.classList.add('solo');
  }
}

// horizontal bars, one per item; rows grow when there are few, long lists fold after eight
export function hbar(items, fmt = v => v, max) {
  const top = max || Math.max(1, ...items.map(i => i.value));
  const rows = items.map((it, i) => {
    const pct = Math.max(1.5, 100 * it.value / top);
    const tip = `${it.label || it.note || ''}: ${fmt(it.value)}${it.note && it.label ? ' · ' + it.note : ''}${it.tip ? ' · ' + it.tip : ''}`;
    const name = it.href ? `<a href="${esc(it.href)}">${esc(it.label)}</a>` : esc(it.label);
    return `<div class="br${i >= SHOWN ? ' extra' : ''}" data-tip="${esc(tip)}">
      <span class="bl">${name}</span>
      <span class="bt"><i data-w="${pct}" data-c="${esc(it.color || 'var(--gold)')}" data-d="${Math.min(i, 12) * 35}"></i></span>
      <span class="bv">${esc(fmt(it.value))}${it.note && it.label ? ` <em>${esc(it.note)}</em>` : ''}</span></div>`;
  }).join('');
  return `<div class="bars" data-n="${Math.min(items.length, SHOWN)}">${rows}</div>${pager(items.length)}`;
}

// stacked columns, one per label; legend entries switch a series on and off
export function stacked(labels, series) {
  const totals = labels.map((_, i) => series.reduce((a, s) => a + s.values[i], 0));
  const max = Math.max(1, ...totals);
  const cols = labels.map((l, i) => {
    const parts = series.map((s, k) => s.values[i] ? `<i data-s="${k}" data-f="${s.values[i]}" data-c="${esc(s.color)}"></i>` : '').join('');
    const tip = `${l}: ${totals[i]}` + series.filter(s => s.values[i]).map(s => ` · ${s.label} ${s.values[i]}`).join('');
    return `<div class="col" data-tip="${esc(tip)}"><div class="stack" data-h="${100 * totals[i] / max}">${parts}</div><span>${esc(l)}</span></div>`;
  }).join('');
  const legend = series.map((s, k) => `<button type="button" data-toggle="${k}"><i data-c="${esc(s.color)}"></i>${esc(s.label)}</button>`).join('');
  return `<div class="cols" data-n="${labels.length}"><b class="ymax">${max}</b>${cols}</div><div class="legend">${legend}</div>`;
}

// two-sided bars around a middle line (out on the left, in on the right)
export function diverging(items, aName, bName) {
  const max = Math.max(1, ...items.flatMap(i => [i.a, i.b]));
  const rows = items.map((it, i) => `<div class="dv${i >= SHOWN ? ' extra' : ''}" data-tip="${esc(`${it.label}: ${aName.toLowerCase()} ${it.a}, ${bName.toLowerCase()} ${it.b}`)}">
      <span class="bl">${esc(it.label)}</span>
      <span class="dl"><em>${it.a || ''}</em><i data-w="${100 * it.a / max}"></i></span>
      <span class="dr"><i data-w="${100 * it.b / max}"></i><em>${it.b || ''}</em></span></div>`).join('');
  const more = pager(items.length);
  return `<div class="dvs"><div class="dv head"><span></span><span class="dl">${esc(aName)}</span><span class="dr">${esc(bName)}</span></div>${rows}</div>${more}`;
}

// the site's CSP blocks inline style attributes, so sizes travel as data and get set here
export function size(root = document) {
  root.querySelectorAll('[data-w]').forEach(el => { el.style.width = el.dataset.w + '%'; });
  root.querySelectorAll('[data-h]').forEach(el => { el.style.height = el.dataset.h + '%'; });
  root.querySelectorAll('[data-f]').forEach(el => { el.style.flexGrow = el.dataset.f; });
  root.querySelectorAll('[data-n]').forEach(el => el.style.setProperty('--n', el.dataset.n));
  root.querySelectorAll('[data-d]').forEach(el => el.style.setProperty('--d', el.dataset.d + 'ms'));
  pairUp(root === document ? document.body : root);
}

// one floating tip for every chart, plus the fold and legend switches
let wired = false;
export function wire() {
  if (wired) return;
  wired = true;
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  let on = null;
  document.addEventListener('pointerover', e => {
    const el = e.target.closest('[data-tip]');
    if (el === on) return;
    on = el;
    if (!el) { tip.classList.remove('show'); return; }
    tip.textContent = el.dataset.tip;
    tip.classList.add('show');
  });
  document.addEventListener('pointermove', e => {
    if (!on) return;
    const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8);
    const y = e.clientY + 18 + tip.offsetHeight > innerHeight ? e.clientY - tip.offsetHeight - 12 : e.clientY + 18;
    tip.style.transform = `translate(${x}px, ${y}px)`;
  });
  document.addEventListener('scroll', () => { on = null; tip.classList.remove('show'); }, { passive: true });
  document.addEventListener('click', e => {
    const step = e.target.closest('[data-pager] [data-step]');
    if (step) { turn(step.parentElement, +step.dataset.step); return; }
    const tab = e.target.closest('[data-tab]');
    if (tab) {
      const card = tab.closest('.tabbed'), k = +tab.dataset.tab;
      card.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('on', b === tab); b.setAttribute('aria-selected', b === tab); });
      card.querySelectorAll('.gpane').forEach((p, i) => {
        p.classList.toggle('hide', i !== k);
        if (i === k && !calm) { p.classList.remove('pgn'); void p.offsetWidth; p.classList.add('pgn'); }
      });
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: calm ? 'auto' : 'smooth' });
      return;
    }
    const t = e.target.closest('[data-toggle]');
    if (t) {
      t.classList.toggle('off');
      const k = t.dataset.toggle;
      const box = t.closest('.chart');
      box.querySelectorAll(`.stack i[data-s="${k}"]`).forEach(i => i.classList.toggle('off', t.classList.contains('off')));
      // columns rescale to what's still switched on
      const sums = [...box.querySelectorAll('.stack')].map(st => [...st.querySelectorAll('i:not(.off)')].reduce((a, i) => a + +i.dataset.f, 0));
      const max = Math.max(1, ...sums);
      box.querySelectorAll('.stack').forEach((st, i) => { st.style.height = 100 * sums[i] / max + '%'; });
      const ym = box.querySelector('.ymax');
      if (ym) ym.textContent = max;
    }
  });
}
