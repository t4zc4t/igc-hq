// charts drawn as plain html, so they size to the page instead of scaling like a picture
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PALETTE = ['#E8475B', '#C8A97E', '#7FA7A0', '#B48AD0', '#A9C48A', '#E0B35A', '#7C93C9', '#D9779A',
  '#9C8C6E', '#CFC6B8', '#C8875A', '#6FB3C4', '#8E6FB8'];

const SHOWN = 8;
// past this many rows an opened list scrolls inside its card instead of stretching the page
const CAP = 24;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ITEMS = ':scope > .br, :scope > .dv:not(.head), :scope > .wrow, :scope > table > tbody > tr';
const itemsOf = box => [...box.querySelectorAll(ITEMS)];
const baseOf = box => +(box.dataset.base ||= itemsOf(box).filter(x => !x.classList.contains('extra')).length);
const glide = (el, from) => {
  const to = el.offsetHeight;
  if (calm || Math.abs(to - from) < 2) return Promise.resolve();
  return el.animate([{ height: from + 'px', overflow: 'hidden' }, { height: to + 'px', overflow: 'hidden' }], { duration: 380, easing: 'cubic-bezier(.2, .7, .2, 1)' }).finished.catch(() => {});
};
function openList(box, btn) {
  const items = itemsOf(box), from = box.offsetHeight;
  let k = 0;
  items.forEach(x => { if (x.classList.contains('extra')) { x.classList.remove('extra'); x.classList.add('came'); x.style.setProperty('--k', Math.min(k++, 16)); } });
  // never taller than most of the screen, and the cut goes through a row so it reads as more to scroll
  const top = box.getBoundingClientRect().top;
  const room = Math.max(innerHeight * .7, from + 140);
  const cutAt = items.find((x, i) => i >= CAP || x.getBoundingClientRect().bottom - top > room);
  if (cutAt) {
    const r = cutAt.getBoundingClientRect();
    box.style.maxHeight = Math.round(r.top + r.height / 2 - top) + 'px';
    box.classList.add('scroll');
    box.classList.remove('end');
  }
  box.classList.add('open');
  btn.textContent = 'Show fewer';
  glide(box, from).then(balance);
}
function closeList(box, btn) {
  const items = itemsOf(box), from = box.offsetHeight, keep = +box.dataset.keep || baseOf(box);
  box.classList.remove('open', 'scroll', 'end');
  box.style.maxHeight = '';
  box.scrollTop = 0;
  items.forEach((x, i) => { x.classList.remove('came'); x.classList.toggle('extra', i >= keep); });
  btn.textContent = `Show all ${items.length}`;
  glide(box, from).then(balance);
  const card = box.closest('section') || box;
  if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
}
// two charts side by side end level: the shorter one shows more of its rows instead of an empty card
let pend = 0;
export function balance() { cancelAnimationFrame(pend); pend = requestAnimationFrame(level); }
function level() {
  const cards = [...document.querySelectorAll('.chart')].map(card => {
    const box = card.querySelector('.bars, .dvs');
    const btn = box?.nextElementSibling?.matches('[data-more]') ? box.nextElementSibling : null;
    return box && btn && card.offsetHeight && !box.classList.contains('open') ? { card, box, btn } : null;
  }).filter(Boolean);
  // everyone back to the plain fold first, then fill whatever room the row leaves
  for (const c of cards) { const base = baseOf(c.box); itemsOf(c.box).forEach((x, i) => x.classList.toggle('extra', i >= base)); c.btn.hidden = false; }
  for (const { card, box, btn } of cards) {
    const items = itemsOf(box);
    let n = baseOf(box);
    while (n < items.length) {
      const h = card.offsetHeight;
      items[n].classList.remove('extra');
      if (card.offsetHeight > h) { items[n].classList.add('extra'); break; }
      n++;
    }
    box.dataset.keep = n;
    btn.hidden = n >= items.length;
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
  const more = items.length > SHOWN ? `<button type="button" class="more-bars" data-more>Show all ${items.length}</button>` : '';
  return `<div class="bars" data-n="${Math.min(items.length, SHOWN)}">${rows}</div>${more}`;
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
  const more = items.length > SHOWN ? `<button type="button" class="more-bars" data-more>Show all ${items.length}</button>` : '';
  return `<div class="dvs"><div class="dv head"><span></span><span class="dl">${esc(aName)}</span><span class="dr">${esc(bName)}</span></div>${rows}</div>${more}`;
}

// the site's CSP blocks inline style attributes, so sizes travel as data and get set here
export function size(root = document) {
  root.querySelectorAll('[data-w]').forEach(el => { el.style.width = el.dataset.w + '%'; });
  root.querySelectorAll('[data-h]').forEach(el => { el.style.height = el.dataset.h + '%'; });
  root.querySelectorAll('[data-f]').forEach(el => { el.style.flexGrow = el.dataset.f; });
  root.querySelectorAll('[data-n]').forEach(el => el.style.setProperty('--n', el.dataset.n));
  root.querySelectorAll('[data-d]').forEach(el => el.style.setProperty('--d', el.dataset.d + 'ms'));
  balance();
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
  // the fade at the bottom of a scrolling list goes once the end is reached
  document.addEventListener('scroll', e => {
    const box = e.target.classList?.contains('scroll') ? e.target : null;
    if (box) box.classList.toggle('end', box.scrollTop + box.clientHeight >= box.scrollHeight - 4);
  }, { passive: true, capture: true });
  addEventListener('resize', balance, { passive: true });
  document.fonts?.ready.then(balance);
  document.addEventListener('click', e => {
    const more = e.target.closest('[data-rows], [data-more]');
    if (more) {
      const box = more.previousElementSibling;
      baseOf(box);
      (box.classList.contains('open') ? closeList : openList)(box, more);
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
