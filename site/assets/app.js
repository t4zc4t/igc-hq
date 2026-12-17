// every page reads the same json files and draws from them
import { hbar, stacked, diverging, PALETTE, wire, size, pager } from './charts.js?v=83a028e0';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cache = {};
const get = path => cache[path] ??= fetch(path).then(r => r.ok ? r.json() : null).catch(() => null);
// matches refresh between site builds, so they come straight from the repo and fall back to the built copy
const LIVE = 'https://raw.githubusercontent.com/t4zc4t/igc-hq/main/site/data/';
// matches come fresh from GitHub only where minutes matter; stats and the like read the site's own copy
const load = (name, fresh) => (name === 'matches' && fresh ? get(LIVE + 'matches.json') : Promise.resolve(null))
  .then(d => d || get('/data/' + name + '.json')).then(d => d || [])
  .then(d => name === 'tournaments' || name === 'events' ? d.map(settle) : d);
// the calendar wins over a stale state: past the end date it's over, before the start it's coming up
function settle(t) {
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const state = t.end && t.end < today ? 'completed' : t.start && t.start > today ? 'upcoming' : t.state;
  return state === t.state ? t : { ...t, state };
}
const fid = (game, page) => game + '--' + page.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const params = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// filter and tab changes cross-fade instead of snapping
const qp = k => new URLSearchParams(location.search).get(k);
const smooth = fn => (...a) => document.startViewTransition && !calm ? document.startViewTransition(() => fn(...a)) : fn(...a);
const body = document.body;
const page = body.dataset.page;
let GAMES = {}, ORGS = {}, TIDS = new Set();

const IST = { timeZone: 'Asia/Kolkata' };
const day = ts => new Date(ts * 1000).toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short' });
const clock = ts => new Date(ts * 1000).toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hour12: false });
const dayKey = ts => new Date(ts * 1000).toLocaleDateString('en-CA', IST);
const dayName = k => new Date(k + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
const isoDay = s => s && /^\d{4}-\d\d-\d\d$/.test(s) ? new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : (s || '');
const now = () => Date.now() / 1000;
const ago = ts => { const m = Math.round((now() - ts) / 60); return m < 60 ? m + ' minutes ago' : m < 1440 ? Math.round(m / 60) + ' hours ago' : Math.round(m / 1440) + ' days ago'; };
const money = n => '$' + Math.round(n).toLocaleString('en-US');
// red links on the wiki carry this tail, it never belongs on screen
const wikiName = s => (s || '').replace(/\s*\(page does not exist\)/g, '').replace(/^(\S+) \1$/i, '$1');
const empty = t => `<p class="empty">${esc(t)}</p>`;
const fill = (key, html) => { const el = $(`[data-list="${key}"]`); if (el) { el.innerHTML = html; ease(el); paint(el); } };
const ease = el => { if (calm) return; el.classList.add('rise'); [...el.children].forEach((k, i) => k.style.setProperty('--i', Math.min(i, 14))); };
const monthsBack = n => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n + 1); return d.toISOString().slice(0, 7); };

// team colours come in as data-c and become a css variable (our CSP blocks inline style attributes)
function paint(root = document) {
  $$('[data-c]', root).forEach(el => el.style.setProperty('--c', el.dataset.c));
  $$('[data-i]', root).forEach(el => el.style.setProperty('--i', el.dataset.i));
  $$('table.t', root).forEach(t => {
    const rows = [...(t.tBodies[0]?.rows || [])].slice(0, 6);
    if (t.tHead) [...t.tHead.rows[0].cells].forEach((th, i) => th.classList.toggle('n', rows.some(r => r.cells[i]?.classList.contains('n'))));
  });
  size(root);
}
const tint = slug => ORGS[slug]?.color ? ` data-c="${esc(ORGS[slug].color)}"` : '';
const gameTag = id => `<span class="game">${esc(GAMES[id] || id)}</span>`;
const initials = (name, short) => short || String(name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
const orgHref = slug => '/team/' + encodeURIComponent(slug) + '/';
const tHref = id => '/event/' + encodeURIComponent(id) + '/';
const pHref = (g, id) => `/player?g=${encodeURIComponent(g)}&id=${encodeURIComponent(id)}`;

function logo(slug, name = '', size = '') {
  const o = ORGS[slug];
  if (o?.logo) {
    const dark = o.logo_dark ? `<img class="l-dark" src="${esc(o.logo_dark)}" alt="" loading="lazy">` : '';
    return `<span class="logo has ${size}${o.logo_dark ? ' two' : ''}${o.logo_plate ? ' plate' : ''}${o.logo_dim ? ' dim' : ''}"><img class="l-light" src="${esc(o.logo)}" alt="" loading="lazy">${dark}</span>`;
  }
  return `<span class="logo ${size}"${tint(slug)}>${esc(initials(o?.name || name, o?.short))}</span>`;
}
const bare = n => String(n ?? '').replace(/\s*\([^)]*\bteam\)$/i, '');
const named = (slug, name) => slug && ORGS[slug] ? `<a href="${orgHref(slug)}">${esc(bare(name || ORGS[slug].name))}</a>` : esc(bare(name));
const eventLink = m => {
  if (m.tid) return `<a href="${tHref(m.tid)}">${esc(m.event)}</a>`;
  const pg = (m.event_url || '').split('#')[0].split('liquipedia.net/')[1]?.split('/').slice(1).join('/');
  const id = pg ? fid(m.game, decodeURIComponent(pg)) : '';
  return TIDS.has(id) ? `<a href="${tHref(id)}">${esc(m.event)}</a>` : esc(m.event);
};

// ----- the board -----

// Valorant comes straight from VLR through the site's own /api/valo, on top of the saved feed
const vkey = n => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
let VORG = null;
const orgByName = n => {
  if (!VORG) {
    VORG = {};
    for (const o of Object.values(ORGS)) for (const t of o.teams || [])
      for (const k of [t.name, t.page]) if (k && (t.game === 'valorant' || !VORG[vkey(k)])) VORG[vkey(k)] = o.slug;
  }
  return VORG[vkey(n)] || '';
};
const pair = m => m.teams.map(t => vkey(t.name)).sort().join('|');
// one row per real match, whichever feed it came from (same rules as pipeline/wiki.py collapse)
const FILLER = new Set(['esports', 'esport', 'gaming', 'team', 'club', 'gg', 'official']);
const TBD = new Set(['', 'tbd', 'tba', 'tbc', 'bye']);
const compact = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const core = n => { const w = String(n || '').toLowerCase().match(/[a-z0-9]+/g) || []; return w.filter(x => !FILLER.has(x)).join('') || w.join(''); };
const tbd = t => TBD.has(core(t?.name));
const sameTeam = (a, b) => {
  if (tbd(a) || tbd(b)) return false;
  if (a.org && a.org === b.org) return true;
  if (core(a.name) === core(b.name)) return true;
  const tags = t => [compact(t.short)].filter(x => x && x !== compact(t.name));
  const names = t => [compact(t.name), core(t.name)];
  return tags(a).some(x => tags(b).includes(x) || names(b).includes(x)) || tags(b).some(x => names(a).includes(x));
};
const pairing = (a, b) => {
  if (a.ffa || b.ffa || a.teams?.length !== 2 || b.teams?.length !== 2) return null;
  const gap = Math.abs(a.time - b.time);
  if (a.game !== b.game || gap >= 6 * 3600) return null;
  if (a.vlr && b.vlr) return a.vlr !== b.vlr ? null : core(a.teams[0].name) !== core(b.teams[1].name) ? [0, 1] : [1, 0];
  for (const order of [[0, 1], [1, 0]]) {
    let real = 0, ok = true;
    order.forEach((j, i) => {
      const x = a.teams[i], y = b.teams[j];
      if (sameTeam(x, y)) real++;
      else if (!((tbd(x) || tbd(y)) && gap <= 5400)) ok = false;
    });
    if (ok && real) return order;
  }
  return null;
};
const rankOf = m => ({ vlr: 0, pandascore: 2 })[m.source || (m.vlr ? 'vlr' : '')] ?? 1;
const stageOf = m => m.done ? 2 : m.live ? 1 : 0;
function absorb(keep, other, order) {
  order.forEach((j, i) => {
    const y = other.teams[j];
    if (tbd(keep.teams[i]) && !tbd(y)) keep.teams[i] = { ...y, score: keep.teams[i].score ?? '', won: keep.teams[i].won ?? false };
    keep.teams[i].org = keep.teams[i].org || y.org || '';
  });
  if (rankOf(other) === 1 && other.event) { keep.event = other.event; keep.event_url = other.event_url || ''; }
  for (const k of ['event_url', 'maps', 'stage', 'format', 'event']) if (!(keep[k]?.length) && other[k]?.length) keep[k] = other[k];
  const s1 = stageOf(other), s0 = stageOf(keep);
  if (s1 > s0 || (s1 === 1 && s0 === 1 && rankOf(keep) === 1 && rankOf(other) > 1)) {
    order.forEach((j, i) => { keep.teams[i].score = other.teams[j].score ?? ''; keep.teams[i].won = other.teams[j].won ?? false; });
    keep.done = !!other.done; keep.live = !!other.live;
  }
}
function collapse(rows) {
  const kept = [], by = {}, from = new Map();
  for (const m0 of [...rows].sort((a, b) => rankOf(a) - rankOf(b) || a.time - b.time)) {
    if (m0.ffa || m0.teams?.length !== 2) { kept.push(m0); continue; }
    let best = null;
    for (const k of by[m0.game] || []) {
      if (rankOf(k) === rankOf(m0) || from.get(k).has(rankOf(m0))) continue;
      const order = pairing(k, m0);
      if (order && (!best || Math.abs(k.time - m0.time) < Math.abs(best[0].time - m0.time))) best = [k, order];
    }
    if (best) { absorb(best[0], m0, best[1]); from.get(best[0]).add(rankOf(m0)); continue; }
    const m = { ...m0, teams: m0.teams.map(t => ({ ...t })) };
    from.set(m, new Set());
    (by[m.game] ??= []).push(m);
    kept.push(m);
  }
  return kept.map(closeSeries).sort((a, b) => a.time - b.time);
}
// a best-of series is over once one side has the majority, even if the feed hasn't flagged it yet
function closeSeries(m) {
  if (m.done || m.ffa || m.teams?.length !== 2) return m;
  const bo = +(String(m.format || '').match(/bo(\d)/i) || [])[1] || 0;
  const sc = m.teams.map(t => +t.score || 0);
  if (!bo || Math.max(...sc) <= bo / 2) return m;
  return { ...m, done: true, live: false, teams: m.teams.map((t, i) => ({ ...t, won: sc[i] > sc[1 - i] })) };
}
async function withValo(list) {
  const f = await fetch('/api/valo/feed').then(r => r.ok ? r.json() : null).catch(() => null);
  if (!f?.matches) return list;
  const saved = new Map(list.filter(m => m.vlr).map(m => [m.vlr, m]));
  const live = f.matches.map(v => {
    v.teams.forEach(t => { t.org = orgByName(t.name); });
    const old = saved.get(v.vlr);
    return old ? { ...old, ...v, event: old.event || v.event, event_url: old.event_url, maps: old.maps,
      teams: v.teams.map(t => ({ ...t, org: t.org || old.teams.find(x => vkey(x.name) === vkey(t.name))?.org || '' })) } : v;
  });
  const ids = new Set(live.map(v => v.vlr));
  return collapse([...list.filter(m => !ids.has(m.vlr) || !m.vlr), ...live]);
}
// keep a board fresh while the tab is open
const every = (ms, fn) => setInterval(() => { if (!document.hidden) fn(); }, ms);

// one match list for the whole site: the saved file for history, the live feed for the next three
// weeks and last three days (pushed over a socket the moment a score moves). If the feed is down,
// GitHub's fresh copy with VLR on top, as before. Every page reads it from here and redraws on change.
const FEED = 'https://igc-hq-live.nyxaroth-vt.workers.dev';
const Matches = (() => {
  let base = null, win = null, list = null, sig = '', ws = null, tries = 0, poll = null, started = false;
  const subs = new Set();
  const stamp = l => l.length + ':' + l.reduce((a, m) => a + (m.done ? 1 : 0) + (+(m.teams?.[0]?.score) || 0) + (+(m.teams?.[1]?.score) || 0) + (m.live ? 7 : 0) + (m.games || 0), 0) + ':' + (l.at(-1)?.time || 0);
  const join = () => collapse(win ? [...base.filter(m => m.time < win.from || m.time > win.to), ...win.rows] : base);
  function set(next, tell) {
    const s2 = stamp(next);
    const changed = s2 !== sig;
    list = next; sig = s2;
    if (changed && tell) subs.forEach(fn => fn(list));
    return list;
  }
  const take = (d, tell) => { if (d?.rows) { win = d; set(join(), tell); return true; } return false; };
  // the old way, only when the live feed can't be reached
  async function fallback(tell) {
    const fresh = await fetch(LIVE + 'matches.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null) || base;
    return set(await withValo(fresh), tell);
  }
  async function pull(tell) {
    const d = await fetch(FEED + '/matches').then(r => r.ok ? r.json() : null).catch(() => null);
    return take(d, tell) ? list : fallback(tell);
  }
  function connect() {
    if (ws || document.hidden) return;
    try { ws = new WebSocket(FEED.replace(/^http/, 'ws') + '/socket'); } catch { ws = null; return startPoll(); }
    let ping = null;
    ws.onopen = () => { tries = 0; stopPoll(); ping = setInterval(() => ws?.readyState === 1 && ws.send('ping'), 50000); };
    ws.onmessage = e => { if (e.data !== 'pong') try { take(JSON.parse(e.data), true); } catch { /* bad frame */ } };
    ws.onclose = () => {
      clearInterval(ping); ws = null;
      if (document.hidden) return;
      tries++;
      if (tries >= 3) startPoll();
      setTimeout(connect, Math.min(60000, 3000 * 2 ** tries));
    };
  }
  const startPoll = () => { if (!poll) poll = every(60000, () => pull(true)); };
  const stopPoll = () => { clearInterval(poll); poll = null; };
  // a hidden tab lets go of the socket and catches up when it's back
  document.addEventListener('visibilitychange', () => {
    if (!started) return;
    if (document.hidden) { ws?.close(); return; }
    pull(true).then(connect);
  });
  let first = null;
  return {
    get: () => first ??= (async () => { base = await load('matches') || []; return pull(false); })(),
    cur: () => list || [],
    // pages hand over their redraw; it runs whenever new scores or fixtures land
    watch(fn) {
      subs.add(fn);
      if (!started) { started = true; (first || this.get()).then(connect); }
    },
  };
})();
const slugOf = n => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const mKey = m => [m.game, m.time, ...m.teams.map(t => slugOf(t.name))].join('~');
// where tapping a match goes: VLR stats, our own match page, or the event for lobby rows
const mHref = m => m.vlr ? '/match?id=' + m.vlr
  : m.ffa ? m.tid ? tHref(m.tid) : (() => { const e = evId(m); const t = e && [...TIDS].find(id => e === id || e.startsWith(id + '-') || id.startsWith(e + '-')); return t ? tHref(t) : ''; })()
  : m.teams?.length === 2 ? '/match?k=' + encodeURIComponent(mKey(m)) : '';

// a match row's tournament id, from its Liquipedia event link
const evId = m => { const pg = (m.event_url || '').split('#')[0].split('liquipedia.net/')[1]?.split('/').slice(1).join('/'); return pg ? fid(m.game, decodeURIComponent(pg)) : ''; };
const inEvent = (id, t) => id && (id === t.id || id.startsWith(t.id + '-') || t.id.startsWith(id + '-'));
// battle royale lobbies don't list teams, so an org is in one when it's in that tournament
const brFor = (matches, ts, slug) => matches.filter(m => m.ffa && ts.some(t => t.orgs?.includes(slug) && inEvent(evId(m), t)));
// Liquipedia's team page results plus finishes from our own tournament copies, newest first
function finishes(teamRows, extra, slug) {
  const rows = teamRows.filter(r => /^\d{4}-\d\d/.test(r.date || '') && r.event);
  const seen = new Set(rows.map(r => vkey(r.event)));
  for (const r of extra) if (r.org === slug && !seen.has(vkey(r.event))) { seen.add(vkey(r.event)); rows.push({ ...r, tier: /^\d$/.test(r.tier) ? 'Tier ' + r.tier : r.tier, result: '' }); }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

// finishes weigh by tier and place, same numbers the ratings use
const TIER_W = { 1: 10, 2: 5, 3: 2.5, 4: 1.2, 5: 0.6 };
const placeW = n => ({ 1: 1, 2: 0.62, 3: 0.42, 4: 0.3 })[n] || (n && n <= 8 ? 0.18 : n && n <= 16 ? 0.08 : 0.03);
const TIERS = { 1: 'S-tier', 2: 'A-tier', 3: 'B-tier', 4: 'C-tier', 5: 'Qualifier' };
// [org, game, month, place, tier, usd] rows from ratings.json, filtered
const finsOf = (fin, { g, since, tier = 5, slug } = {}) => (fin || []).filter(f => (!g || f[1] === g) && f[2] >= since && f[4] <= tier && (!slug || f[0] === slug));
const sumBy = (rows, val) => rows.reduce((acc, f) => { acc[f[0]] = (acc[f[0]] || 0) + val(f); return acc; }, {});

const ord = p => p ? p + (['th', 'st', 'nd', 'rd'][(p % 100 > 10 && p % 100 < 14) ? 0 : p % 10] || 'th') : '?';

// VLR rows carry their own live flag; other feeds only have a start time, so a few hours after it counts
const isLive = m => !m.done && (m.live || (!m.vlr && m.time <= now() && now() - m.time < 4 * 3600));
// a fixture whose time is long gone but never got a result is over, not coming up
const over = m => !!m.done || (!isLive(m) && !m.allDay && m.time < now() - (m.vlr ? 3 : 4) * 3600);
const until = ts => {
  const s = ts - now();
  if (s <= 0) return 'soon';
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), mi = Math.floor(s % 3600 / 60);
  return 'in ' + (d ? `${d}d ${h}h` : h ? `${h}h ${mi}m` : `${Math.max(1, mi)}m`);
};
every(30000, () => $$('[data-at]').forEach(el => { el.textContent = until(+el.dataset.at); }));
// a grid shows only whole rows, so a wide screen never ends on a half-empty line
function fitRows(el) {
  if (!el) return;
  const fit = () => {
    const kids = [...el.children];
    const cols = getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    const keep = kids.length <= cols ? kids.length : kids.length - kids.length % cols;
    kids.forEach((k, i) => k.classList.toggle('cut', i >= keep));
  };
  fit();
  if (!el._fit && window.ResizeObserver) { el._fit = new ResizeObserver(fit); el._fit.observe(el); }
}
const sideOf = (m, slug) => (m.teams || []).findIndex(t => t.org === slug);

const SHORT = { bgmi: 'BGMI', valorant: 'VAL', codm: 'CODM', freefire: 'FF', unite: 'UNITE', cs2: 'CS2', brawl: 'BS', dota2: 'DOTA', mlbb: 'MLBB', rl: 'RL', apex: 'APEX', fc: 'FC', fgc: 'FGC' };
// event names lose the year and the "VCT 2027:" style lead, the board only needs a hint
const evShort = n => String(n || '').replace(/\b20\d\d\b:?\s*/g, '').replace(/\s{2,}/g, ' ').trim();

function boardRow(m, i, inside = false) {
  const live = isLive(m);
  const st = live ? '<span class="pill">Live</span>' : m.done ? '<span class="ft">FT</span>' : over(m) ? '<span class="ft">Ended</span>'
    : m.allDay ? '' : `<span class="cd" data-at="${m.time}">${until(m.time)}</span>`;
  const when = m.allDay ? '' : clock(m.time);
  const game = `<span class="g" title="${esc(GAMES[m.game] || m.game)}">${esc(SHORT[m.game] || m.game)}</span>`;
  // inside an event's own page the event name is the page title, so the row names the stage instead
  const ev = inside ? esc(m.stage || m.format || '') : m.tid || m.event_url ? eventLink({ ...m, event: evShort(m.event) }) : esc(evShort(m.event));
  if (m.ffa) {
    const what = m.allDay ? ev : `${esc(m.stage || m.format || 'Lobby')}`;
    const go = mHref(m);
    return `<div class="b-row${live ? ' live' : ''}${go ? ' go' : ''}" data-i="${i}"${go ? ` data-href="${go}" tabindex="0" role="link"` : ''}><span class="t">${when}</span>${game}
    <span class="mid"><span class="teams br">${what}</span>${m.allDay ? '' : `<span class="ev">${ev}</span>`}</span><span class="st">${st}</span></div>`;
  }
  const [a, b] = m.teams;
  const team = (t, right) => {
    // battle royale groups come through as a bare letter
    if (!t.org && /^[A-Z]$/.test(t.name || '')) return `<span class="side${right ? ' r' : ''}"><span class="grp">Group ${esc(t.name)}</span></span>`;
    const bits = [logo(t.org, t.name), `<span class="${m.done ? (t.won ? 'won' : 'lost') : ''}">${named(t.org, t.short || t.name)}</span>`];
    return `<span class="side${right ? ' r' : ''}">${(right ? bits : bits.reverse()).join('')}</span>`;
  };
  const inner = m.done || live ? `<span class="sc">${esc(a.score || 0)}<i>:</i>${esc(b.score || 0)}</span>` : '<span class="vs">vs</span>';
  const go = mHref(m);
  const mid = inner;
  return `<div class="b-row${live ? ' live' : ''}${go ? ' go' : ''}" data-i="${i}"${go ? ` data-href="${go}" tabindex="0" role="link"` : ''}><span class="t">${when}</span>${game}
    <span class="mid"><span class="teams">${team(a)}${mid}${team(b, true)}</span><span class="ev">${ev}</span></span><span class="st">${st}</span></div>`;
}

function board(list, { title = '', byDay = false, inside = false } = {}) {
  let rows = '', last = '', i = 0;
  for (const m of list) {
    if (byDay && dayKey(m.time) !== last) { last = dayKey(m.time); rows += `<div class="b-day">${esc(dayName(last))}</div>`; }
    rows += boardRow(m, i++, inside);
  }
  const top = title ? `<div class="board-top"><h2>${esc(title)}</h2><span class="clock" data-clock></span></div>` : '';
  return top + (rows || '<p class="empty">Nothing on right now.</p>');
}

let ticking = null;
function mountBoard(el, html) {
  el.innerHTML = html;
  paint(el);
  if (!el.dataset.shown) { el.dataset.shown = '1'; el.classList.add('flip'); } else el.classList.remove('flip');
  const c = $('[data-clock]', el);
  if (c) {
    const tick = () => { c.textContent = new Date().toLocaleTimeString('en-IN', { ...IST, hour12: false }) + ' IST'; };
    tick();
    clearInterval(ticking);
    ticking = setInterval(tick, 1000);
  }
}

// a long match list pages through in place, a fixed number of rows per page, so the card never grows
function pagedBoard(el, list, { per = 14, byDay = true, inside = false, empty: none = 'Nothing here.' } = {}) {
  const pages = Math.max(1, Math.ceil(list.length / per));
  let at = Math.min(+(el.dataset.at || 0), pages - 1);
  const draw = () => {
    const rows = list.slice(at * per, (at + 1) * per);
    const bar = pages > 1 ? `<div class="pager" data-bpg><button type="button" data-bstep="-1" aria-label="Previous"${at ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button><span class="pg-at">${at * per + 1}–${Math.min(list.length, (at + 1) * per)}</span><span class="pg-of">of ${list.length}</span><button type="button" data-bstep="1" aria-label="Next"${at < pages - 1 ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button></div>` : '';
    mountBoard(el, (rows.length ? board(rows, { byDay, inside }) : `<p class="empty">${esc(none)}</p>`) + bar);
    el.dataset.at = at;
  };
  el.classList.add('paged');
  if (!el._paged) {
    el._paged = true;
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-bstep]');
      if (!b || b.disabled) return;
      if (!el.style.minHeight) el.style.minHeight = el.offsetHeight + 'px';
      el._turn(+b.dataset.bstep);
    });
  }
  el._turn = step => { at = Math.min(pages - 1, Math.max(0, at + step)); draw(); };
  draw();
}

// a plain list that pages in place, same pager as the boards
function pagedList(el, rows, per = 8, none = 'Nothing here.') {
  if (!el) return;
  const pages = Math.max(1, Math.ceil(rows.length / per));
  let at = Math.min(+(el.dataset.at || 0), pages - 1);
  const draw = () => {
    const bar = pages > 1 ? `<div class="pager" data-bpg><button type="button" data-bstep="-1" aria-label="Previous"${at ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button><span class="pg-at">${at * per + 1}–${Math.min(rows.length, (at + 1) * per)}</span><span class="pg-of">of ${rows.length}</span><button type="button" data-bstep="1" aria-label="Next"${at < pages - 1 ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button></div>` : '';
    el.innerHTML = (rows.length ? rows.slice(at * per, (at + 1) * per).join('') : empty(none)) + bar;
    el.dataset.at = at;
  };
  el.classList.add('paged');
  if (!el._paged) {
    el._paged = true;
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-bstep]');
      if (!b || b.disabled) return;
      if (!el.style.minHeight) el.style.minHeight = el.offsetHeight + 'px';
      el._turn(+b.dataset.bstep);
    });
  }
  el._turn = step => { at = Math.min(pages - 1, Math.max(0, at + step)); draw(); };
  draw();
}

function fixture(m, me) {
  const own = t => typeof me === 'string' && t.org === me;
  const side = t => `<div class="fx-side${m.done ? (t.won ? ' won' : ' lost') : ''}${own(t) ? ' me' : ''}"><span class="bar-c"${tint(t.org)}></span>${logo(t.org, t.name, 'm')}<span class="nm">${own(t) ? esc(ORGS[me]?.short || t.short || t.name) : named(t.org, t.name)}</span><span class="sc">${esc(m.done || isLive(m) ? t.score : '')}</span></div>`;
  const go = mHref(m);
  return `<div class="fx${go ? ' go' : ''}"${go ? ` data-href="${go}" tabindex="0" role="link"` : ''}><div class="fx-top"><span>${isLive(m) ? '<span class="live-tag">Live</span>' : `${day(m.time)}, ${clock(m.time)}`}</span><span>${esc(GAMES[m.game] || m.game)}</span></div>
    ${side(m.teams[0])}${side(m.teams[1])}<div class="fx-ev">${eventLink(m)}${m.format ? ', ' + esc(m.format) : ''}</div></div>`;
}

// big numbers roll up from zero once
function countUp(els) {
  if (calm) return;
  els.forEach(el => {
    const m = el.textContent.match(/^(\D*)([\d,]+)(\D*)$/);
    if (!m) return;
    const end = +m[2].replace(/,/g, ''), t0 = performance.now(), dur = 900;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur), v = Math.round(end * (1 - Math.pow(1 - k, 3)));
      el.textContent = m[1] + (m[2].includes(',') ? v.toLocaleString('en-US') : v) + m[3];
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// ----- controls -----

function setParam(k, v) {
  const u = new URL(location);
  v ? u.searchParams.set(k, v) : u.searchParams.delete(k);
  history.replaceState(null, '', u);
}

function gameChips(ids, onChange) {
  const el = $('[data-games]');
  if (!el) return () => '';
  let pick = params.get('g') || '';
  if (pick && !ids.includes(pick)) pick = '';
  el.innerHTML = [['', 'All titles'], ...ids.map(id => [id, GAMES[id] || id])]
    .map(([id, n]) => `<button class="chip${id === pick ? ' on' : ''}" type="button" data-g="${id}">${esc(n)}</button>`).join('');
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    pick = b.dataset.g;
    $$('.chip', el).forEach(c => c.classList.toggle('on', c === b));
    setParam('g', pick);
    smooth(onChange)();
  });
  return () => pick;
}

function seg(name, onChange) {
  const box = $(`[data-seg="${name}"]`);
  if (!box) return () => '';
  const btns = $$('button', box);
  const def = btns.find(b => b.classList.contains('on')) || btns[0];
  let val = btns.some(b => b.dataset[name] === params.get(name)) ? params.get(name) : def.dataset[name];
  const sync = () => btns.forEach(b => b.classList.toggle('on', b.dataset[name] === val));
  btns.forEach(b => b.addEventListener('click', () => { val = b.dataset[name]; sync(); setParam(name, val); smooth(onChange)(); }));
  sync();
  return () => val;
}

function tabs(list, onPick) {
  const el = $('[data-tabs]');
  let cur = params.get('tab');
  if (!list.some(t => t[0] === cur)) cur = list[0]?.[0];
  el.innerHTML = list.map(([id, name]) => `<button type="button" data-tab="${id}">${esc(name)}</button>`).join('');
  const sync = () => $$('button', el).forEach(b => b.classList.toggle('on', b.dataset.tab === cur));
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    cur = b.dataset.tab; sync(); setParam('tab', cur); smooth(onPick)(cur);
  });
  sync();
  onPick(cur);
}
// a stage page ("…-season-2-group-stage") is folded into its event when we have the event itself
// feeds name the same event three ways ("VCT 2027: Pacific Kickoff - Last Chance", "VCT Pacific: Kickoff LCQ"),
// so a match takes its tournament's own name whenever it can be placed in one
const istDay = ts => new Date((ts + 19800) * 1000).toISOString().slice(0, 10);
const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const NOISE = new Set(['2025', '2026', '2027', 'esports', 'india', 'indian', 'series', 'season', 'stage', 'main', 'event']);
const words = n => new Set((String(n || '').toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => w.length >= 4 && !NOISE.has(w)));
function placeIn(m, ts) {
  if (m.tid) return m.tid;
  const e = evId(m);
  const hit = e && ts.find(t => inEvent(e, t));
  if (hit) return hit.id;
  if (m.ffa || !m.time) return '';
  const d = istDay(m.time), mine = words(m.event), orgs = (m.teams || []).map(t => t.org).filter(Boolean);
  const t = ts.find(t => t.game === m.game && t.start && shift(t.start, -1) <= d && d <= shift(t.end || t.start, 1)
    && orgs.some(o => t.orgs?.includes(o)) && [...words(t.full + ' ' + t.name)].some(w => mine.has(w)));
  return t ? t.id : '';
}
// the live VLR feed also carries other regions' games in the same events; the site only follows ours
const ours = m => m.ffa || !m.teams?.length || m.teams.some(t => t.org);
const tagEvents = (list, ts) => list.filter(ours).map(m => {
  const id = placeIn(m, ts);
  const t = id && ts.find(x => x.id === id);
  return t && !m.ffa ? { ...m, tid: id, event: t.name || m.event } : id && !m.tid ? { ...m, tid: id } : m;
});
const topLevel = ts => ts.filter(t => !ts.some(p => p !== t && t.id.startsWith(p.id + '-')));
const used = list => Object.keys(GAMES).filter(id => list.some(x => x.game === id || (Array.isArray(x.games) && x.games.includes(id))));

// ----- shared pieces -----

const tidy = n => n && n === n.toLowerCase() ? n.replace(/(^|\s)[a-z]/g, c => c.toUpperCase()) : n;
function moveRow(t) {
  const who = t.players.map(p => `<a href="${pHref(t.game, p.name)}">${esc(p.name)}</a>`).join(', ');
  const side = (team, org, role, cls) => team
    ? `<span class="side-tag ${cls}">${logo(org, team)}${named(org, tidy(ORGS[org]?.name || team))}${role ? ` <span class="dim">(${esc(role.toLowerCase())})</span>` : ''}</span>`
    : `<span class="dim">${role ? esc(role) : 'no team'}</span>`;
  return `<div class="mv"><span class="when">${isoDay(t.date)}</span>
    <div class="min0"><div class="who">${who}</div><div class="path">${side(t.from, t.from_org, t.from_role, 'from')}<span class="arrow">to</span>${side(t.to, t.to_org, t.to_role, 'to')}</div></div>
    ${gameTag(t.game)}</div>`;
}

function crest(o) {
  return `<a class="crest${o.active ? '' : ' gone'}" href="${orgHref(o.slug)}"${tint(o.slug)}>${logo(o.slug, o.name, 'l')}
    <span class="nm" title="${esc(o.name)}">${esc(o.name)}</span><span class="tg">${o.games.length} ${o.games.length === 1 ? 'title' : 'titles'}${o.short && o.short !== o.name ? ', ' + esc(o.short) : ''}</span></a>`;
}

// some events only carry a country code like "bd"; show the country's name
const REGION = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
const place = s => /^[a-z]{2}$/i.test(s) && REGION ? (REGION.of(s.toUpperCase()) || s) : s;

function evRow(t, linked = true, skip = '') {
  const dates = [isoDay(t.start), isoDay(t.end)].filter(Boolean).join(' to ');
  // short names keep a row of these on one line each; the full name sits in the tooltip
  const name = esc(t.name || t.full);
  return `<div class="ev-row${t.state === 'ongoing' ? ' live' : ''}"><span class="rail"></span>
    <div class="min0"><h3 title="${esc(t.full || t.name)}">${linked ? `<a href="${tHref(t.id)}">${name}</a>` : name}</h3>
      <div class="facts">${gameTag(t.game)}<span>${esc(dates)}</span>${t.tier ? `<span>${/^\d$/.test(t.tier) ? 'Tier ' + esc(t.tier) : esc(t.tier)}</span>` : ''}${+t.prize ? `<span><b>${money(+t.prize)}</b></span>` : ''}${t.location || t.country ? `<span>${esc(place(t.location || t.country))}</span>` : ''}${t.state === 'ongoing' ? '<span class="live-tag">Live</span>' : ''}</div></div>
    <div class="crowd">${(t.orgs || []).filter(s => ORGS[s] && s !== skip).slice(0, 14).map(s => logo(s, '', 'm')).join('')}</div></div>`;
}

// win/loss of an org from our match list, optionally per title and since a month
function record(matches, slug, game, since) {
  let w = 0, l = 0;
  const form = [];
  for (const m of matches) {
    if (!m.done || (game && m.game !== game)) continue;
    if (since && dayKey(m.time).slice(0, 7) < since) continue;
    const i = sideOf(m, slug);
    if (i < 0) continue;
    const other = m.teams[1 - i];
    if (other.org === slug || (!m.teams[i].won && !other.won)) continue;
    m.teams[i].won ? w++ : l++;
    form.push(m.teams[i].won ? 'W' : 'L');
  }
  return { w, l, n: w + l, rate: w + l ? w / (w + l) : 0, form: form.slice(-10) };
}
const formStrip = f => f.length ? `<span class="form">${f.map(x => `<i class="${x}">${x}</i>`).join('')}</span>` : '<span class="dim">No finished matches yet</span>';
const sumMonths = (by, since) => Object.entries(by || {}).reduce((a, [mo, v]) => a + (mo >= since ? v : 0), 0);
const sumGames = (byGame, game, since) => Object.entries(byGame || {}).filter(([g]) => !game || g === game).reduce((a, [, by]) => a + sumMonths(by, since), 0);
const flowOf = (stats, slug, game, since) => {
  let i = 0, o = 0;
  for (const [g, by] of Object.entries(stats?.flow?.[slug] || {})) {
    if (game && g !== game) continue;
    for (const [mo, [a, b]] of Object.entries(by)) if (mo >= since) { i += a; o += b; }
  }
  return { in: i, out: o };
};

// ----- tournaments -----

const STAND = s => s.kind === 'br' || (s.kind === 'table' && s.rows.some(r => r.some(c => c.team)) && s.heads.some(h => /^(#|rank|place|pts|points|total points)$/i.test(h)));
const scored = s => s.kind === 'br' ? s.rows.some(r => parseFloat(r.pts) > 0)
  : s.rows.some(r => r.some((c, i) => /^(pts|points|total points|match|w|wins)$/i.test(s.heads[i] || '') && /[1-9]/.test(c.v)));
function featureStanding(t) {
  const st = (t.sections || []).filter(STAND);
  const done = st.filter(scored);
  return (done.length ? done : st).slice(-1)[0];
}

// Liquipedia lays points tables out as two place/points pairs side by side and repeats cells to fill
// row spans, with the scoring notes dropped into the last cell. Read it back as one list plus short notes.
function pairedTable(s) {
  const h = s.heads || [], n = h.length / 2;
  if (h.length < 4 || h.length % 2 || h.slice(0, n).join('|').toLowerCase() !== h.slice(n).join('|').toLowerCase()) return '';
  const val = c => String(c?.v ?? c?.team ?? '').trim();
  const num = v => /^[-+$₹\d,.: ]*$/.test(v);
  const seen = new Set(), left = [], right = [], notes = [];
  for (const r of s.rows || []) [r.slice(0, n), r.slice(n)].forEach((half, k) => {
    const vals = half.map(val), key = vals.join('|');
    if (!vals[0] || seen.has(key)) return;
    seen.add(key);
    if (vals.slice(1).every(num)) (k ? right : left).push(vals);
    else { const note = vals.at(-1); if (note.length <= 60 && !notes.includes(note)) notes.push(note); }
  });
  const all = [...left, ...right];
  if (!all.length) return '';
  return `<div class="pts">${all.map(v => `<div class="pt"><span>${esc(v[0])}</span>${v.slice(1).map(x => `<b>${esc(x)}</b>`).join('')}</div>`).join('')}</div>
    ${notes.length ? `<p class="pts-note">${notes.map(esc).join(' · ')}</p>` : ''}`;
}

function tableHtml(s, limit) {
  const paired = pairedTable(s);
  if (paired) return paired;
  const heads = s.heads;
  // a header that only repeats the section title says nothing, and short rows fill out to the full width
  const bare = heads.filter(Boolean).every(h => h.toLowerCase() === (s.title || '').toLowerCase());
  const pad = r => r.length < heads.length ? [...r, ...Array(heads.length - r.length).fill({ v: '' })] : r;
  const rankCol = heads.findIndex(h => /^(#|place|rank)$/i.test(h));
  const rows = (limit ? s.rows.slice(0, limit) : s.rows).map(pad).map(r => `<tr>${r.map((c, i) => {
    if (c.team) return `<td><span class="tm"${tint(c.org)}>${logo(c.org, c.team)}${named(c.org, c.team)}</span></td>`;
    if (i === rankCol) { const n = parseInt(c.v); return `<td class="rk ${n <= 3 ? 'p' + n : ''}">${esc(c.v)}</td>`; }
    return `<td class="${/^[-+$₹\d,.: ]+$/.test(c.v) && c.v ? 'n' : ''}">${esc(c.v)}</td>`;
  }).join('')}</tr>`).join('');
  const th = heads.map((h, i) => `<th>${esc(h || (/place points/i.test(heads[i + 1] || '') ? 'Wins' : ''))}</th>`).join('');
  return `<div class="table-wrap"><table class="t">${bare ? '' : `<thead><tr>${th}</tr></thead>`}<tbody>${rows}</tbody></table></div>`;
}

const WINS = { bgmi: 'Chicken dinners', freefire: 'Booyahs' };
function brHtml(s, limit, game) {
  const played = s.games.map((_, i) => s.rows.some(r => r.games[i] && (r.games[i][0] || r.games[i][1]))).map((v, i) => v ? i : -1).filter(i => i >= 0);
  const rows = (limit ? s.rows.slice(0, limit) : s.rows).map(r => {
    const wins = r.games.filter(g => /^1(st)?$/.test(g[0])).length;
    const kills = r.games.reduce((a, g) => a + (parseInt(g[1]) || 0), 0);
    const n = parseInt(r.rank);
    return `<tr><td class="rk ${n <= 3 ? 'p' + n : ''}">${esc(r.rank)}</td><td><span class="tm"${tint(r.org)}>${logo(r.org, r.team)}${named(r.org, r.team)}</span></td>
      <td class="n"><b>${esc(r.pts)}</b></td><td class="n">${wins}</td><td class="n">${kills}</td>
      ${limit ? '' : `<td><div class="gms">${played.map(i => `<span class="gm${/^1(st)?$/.test(r.games[i][0]) ? ' w' : ''}" title="Game ${i + 1}: place ${esc(r.games[i][0])}, ${esc(r.games[i][1])} kills">${esc(r.games[i][0] || '-')}/${esc(r.games[i][1] || 0)}</span>`).join('')}</div></td>`}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="t"><thead><tr><th>#</th><th>Team</th><th>Points</th><th>${WINS[game] || 'Wins'}</th><th>Kills</th>${limit ? '' : '<th>Each game, place/kills</th>'}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function bracketHtml(s) {
  const side = p => `<div class="fx-side${p.won ? ' won' : (p.score && !p.won ? ' lost' : '')}"><span class="bar-c"${tint(p.org)}></span>${logo(p.org, p.team, 'm')}<span class="nm">${named(p.org, p.team)}</span><span class="sc">${esc(p.score)}</span></div>`;
  return `<div class="bracket">${s.games.map(g => `<div class="fx">${side(g[0])}${side(g[1])}</div>`).join('')}</div>`;
}
const sectionHtml = (s, limit, game) => s.kind === 'br' ? brHtml(s, limit, game) : s.kind === 'bracket' ? bracketHtml(s) : tableHtml(s, limit);
const panel = (s, game) => `<section class="panel"><h2>${esc(s.title || 'Table')}</h2>${sectionHtml(s, 0, game)}</section>`;

// ----- pages -----

async function home() {
  const [saved, moves, ts, orgs, vev] = await Promise.all([Matches.get(), load('transfers'), load('tournaments'), load('orgs'), get('/data/vlr-events.json')]);
  const drawBoard = all => {
    const matches = tagEvents(all, ts);
    const next = matches.filter(m => !over(m) && m.time < now() + 7 * 86400).slice(0, 8);
    const recent = matches.filter(m => over(m) && m.time > now() - 36 * 3600).slice(-4);
    // events with Indian teams that run without a match schedule (battle royale points tables) still get a live row
    const placed = new Set(matches.map(m => m.tid).filter(Boolean));
    const running = topLevel(ts).filter(t => t.state === 'ongoing' && t.orgs?.length && ![...placed].some(i => inEvent(i, t)))
      .map(t => ({ ffa: true, tid: t.id, event: t.name || t.full, game: t.game, stage: '', games: 0, done: false, allDay: true, time: Math.floor(now() / 3600) * 3600 }));
    // a Valorant event with our teams in it but no fixtures yet (bracket not seeded) still shows up,
    // but never next to real matches of those same teams around its dates
    const soon = (vev || []).filter(e => e.start && e.start > now() - 3600 && e.start < now() + 7 * 86400).filter(e => {
      const orgs = e.teams.map(orgByName).filter(Boolean);
      return !matches.some(m => m.game === 'valorant' && Math.abs(m.time - e.start) < 8 * 86400 && m.teams?.some(t => orgs.includes(t.org)));
    }).map(e => {
      const t = ts.find(t => t.game === 'valorant' && vkey(t.full || t.name).startsWith(vkey(e.name)));
      return { ffa: true, tid: t?.id, event: t?.name || e.name, game: 'valorant', stage: e.teams.map(n => ORGS[orgByName(n)]?.short || n).join(', '), games: 0, done: false, time: e.start };
    });
    const rows = [...recent, ...next, ...running, ...soon].sort((a, b) => a.time - b.time);
    mountBoard($('[data-board]'), board(rows, { title: 'Live and next', byDay: true }));
  };
  drawBoard(saved);
  Matches.watch(drawBoard);
  const live = topLevel(ts).filter(t => t.state === 'ongoing').sort((a, b) => (b.orgs?.length || 0) - (a.orgs?.length || 0));
  // feature the running event that already has a table to show, else the biggest one with its teams
  const docs = await Promise.all(live.slice(0, 5).map(t => get('/data/t/' + t.id + '.json')));
  let pick = live.findIndex((t, i) => { const st = docs[i] && featureStanding(docs[i]); return st && scored(st); });
  if (pick < 0) pick = 0;
  const top = live[pick];
  if (top) {
    const s = docs[pick] && featureStanding(docs[pick]);
    const games = saved.filter(m => m.game === top.game && !m.done && inEvent(evId(m), top)).slice(0, 4);
    const body = s && scored(s) ? `<p class="dim">${esc(s.title || 'Standings')}</p>${sectionHtml(s, 8, top.game)}`
      : `<div class="f-teams">${(top.orgs || []).slice(0, 16).map(o => `<a href="${orgHref(o)}"${tint(o)}>${logo(o, '', 'm')}<span>${esc(ORGS[o]?.short || ORGS[o]?.name || o)}</span></a>`).join('')}</div>
        ${games.length ? `<div class="board mini">${games.map(boardRow).join('')}</div>` : ''}`;
    $('[data-feature]').innerHTML = `<div class="feature"><h2><a href="${tHref(top.id)}">${esc(top.full || top.name)}</a></h2>
      <div class="facts">${gameTag(top.game)}<span>${esc(isoDay(top.start))} to ${esc(isoDay(top.end))}</span>${+top.prize ? `<span><b>${money(+top.prize)}</b></span>` : ''}<span>${top.orgs?.length || 0} Indian teams</span><span class="live-tag">Live</span></div>
      ${body}
      <a class="more" href="${tHref(top.id)}">${s && scored(s) ? 'Full standings' : 'Event page'}</a></div>`;
    paint($('[data-feature]'));
  }
  const week = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const fresh = moves.filter(t => t.date >= week);
  fill('moves', (fresh.length >= 4 ? fresh : moves).slice(0, 7).map(moveRow).join('') || empty('No transfers yet.'));
  // the featured event already has its card above, so this list carries the others and what's next
  const nextUp = topLevel(ts).filter(t => t.state === 'upcoming').sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  fill('t-now', [...live.filter(t => t !== top), ...nextUp].slice(0, 6).map(t => evRow(t)).join('') || empty('Nothing running.'));
  fill('orgs', orgs.filter(o => o.active).slice(0, 24).map(crest).join(''));
  fitRows($('[data-list="orgs"]'));
}

async function matchesPage() {
  const ts = await load('tournaments');
  let all = tagEvents(await Matches.get(), ts);
  const el = $('[data-list="matches"]');
  let key = '';
  const draw = () => {
    const g = game(), done = when() === 'done';
    let list = all.filter(m => (!g || m.game === g) && over(m) === done);
    if (done) list = list.reverse();
    // a new filter starts from the first page, a score update keeps the page you're on
    if (key !== g + done) { key = g + done; el.dataset.at = 0; el.style.minHeight = ''; }
    pagedBoard(el, list, { per: 14, empty: done ? 'No results yet.' : 'Nothing coming up.' });
  };
  const game = gameChips(used(all), draw);
  const when = seg('v', draw);
  draw();
  Matches.watch(l => { all = tagEvents(l, ts); draw(); });
}

async function tournamentsPage() {
  const [ts, events] = await Promise.all([load('tournaments'), load('events')]);
  const draw = () => {
    const g = game(), s = state();
    const list = topLevel(ts).filter(t => (!g || t.game === g) && t.state === s)
      .sort((a, b) => s === 'completed' ? (b.end || '').localeCompare(a.end || '') : (b.orgs?.length || 0) - (a.orgs?.length || 0));
    const at = q => { const el = $(`[data-list="${q}"]`); if (el && key !== el._key) { el.dataset.at = 0; el.style.minHeight = ''; el._key = key; } return el; };
    const key = g + '|' + s;
    pagedList(at('tournaments'), list.map(t => evRow(t)), 6);
    const copied = new Set(ts.flatMap(t => [t.full, t.name]));
    const more = events.filter(e => (!g || e.game === g) && e.state === s && !copied.has(e.name))
      .sort((a, b) => (b.india - a.india) || (a.start || '').localeCompare(b.start || ''));
    pagedList(at('events'), more.map(e => evRow(e, false)), 8, 'No other events.');
  };
  const game = gameChips(used([...ts, ...events]), draw);
  const state = seg('s', draw);
  draw();
}

async function tournamentPage() {
  const id = body.dataset.id || params.get('id') || '';
  if (!body.dataset.id && id) { location.replace(tHref(id)); return; }
  const t = await get('/data/t/' + id + '.json');
  if (!t) return;
  const ts = await load('tournaments');
  const meta = ts.find(x => x.id === id) || t;
  const dates = [isoDay(t.start), isoDay(t.end)].filter(Boolean).join(' to ');
  $('[data-pre]')?.remove();
  const crowd = meta.orgs || [];
  $('[data-t-head]').innerHTML = `<section class="slab t-slab"><div class="slab-in"><div class="min0 full">
      <h1 title="${esc(t.full || t.name)}">${esc(t.name || t.full)}</h1>
      <div class="facts">${gameTag(t.game)}${meta.state === 'ongoing' ? '<span class="live-tag">Live</span>' : ''}<span>${esc(dates)}</span>${+t.prize ? `<span><b>${money(+t.prize)}</b> prize pool</span>` : ''}${t.tier ? `<span>${esc(/tier/i.test(t.tier) ? t.tier : 'Tier ' + t.tier)}</span>` : ''}${t.location ? `<span>${esc(t.location)}</span>` : ''}${t.organizer ? `<span>by ${esc(t.organizer)}</span>` : ''}</div>
      ${crowd.length ? `<div class="crowd mt16">${crowd.map(s => `<a href="${orgHref(s)}" title="${esc(ORGS[s]?.name || s)}">${logo(s, '', 'm')}</a>`).join('')}</div>` : ''}</div></div></section>`;
  paint($('[data-t-head]'));
  const secs = t.sections || [];
  const stand = secs.filter(STAND), br = secs.filter(s => s.kind === 'bracket');
  // a prize table that's all TBD says nothing yet
  const known = s => (s.rows || []).some(r => r.some(c => !c.team && /\d/.test(c.v || '') && !/^(\d+(st|nd|rd|th)?(-\d+(st|nd|rd|th)?)?)$/i.test(c.v || '')));
  const prize = secs.filter(s => (s.kind === 'prize' || /prize/i.test(s.title)) && known(s));
  const other = secs.filter(s => !stand.includes(s) && !br.includes(s) && !secs.filter(x => x.kind === 'prize' || /prize/i.test(x.title)).includes(s));
  // the event's own matches from the live feed, so scores show here as soon as they land
  await Matches.get();
  const games = () => tagEvents(Matches.cur(), ts).filter(m => m.tid && inEvent(m.tid, meta) && !m.ffa);
  let mine = games();
  // the copied bracket lags behind; fill its scores from the feed when the same pair has played
  const scoreBracket = s => ({ ...s, games: s.games.map(g => {
    const m = mine.find(m => m.done || isLive(m) ? [0, 1].every(i => m.teams.some(t => sameTeam(t, { name: g[i].team, org: g[i].org }))) : false);
    if (!m || (g[0].score && g[1].score)) return g;
    return g.map(p => { const t = m.teams.find(t => sameTeam(t, { name: p.team, org: p.org })); return { ...p, score: t?.score ?? p.score, won: m.done ? !!t?.won : false }; });
  }) });
  const list = [];
  if (mine.length) list.push(['matches', 'Matches']);
  if (stand.length) list.push(['standings', 'Standings']);
  if (br.length) list.push(['bracket', 'Bracket']);
  list.push(['teams', 'Teams']);
  if (prize.length) list.push(['prize', 'Prize pool']);
  if (other.length) list.push(['more', 'More tables']);
  const out = $('[data-t-body]');
  let tabNow = '';
  // live first, then what's next, then results newest first
  const drawGames = () => {
    const el = $('[data-t-games]', out);
    if (!el) return;
    const rank = m => isLive(m) ? 0 : over(m) ? 2 : 1;
    pagedBoard(el, [...mine].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.time - a.time : a.time - b.time)), { per: 8, inside: true, empty: 'No matches yet.' });
  };
  Matches.watch(() => { mine = games(); if (tabNow === 'matches') drawGames(); });
  tabs(list, tab => {
    tabNow = tab;
    out.style.minHeight = '';
    if (tab === 'matches') {
      out.innerHTML = '<div class="board tall" data-t-games></div>';
      drawGames();
      return;
    }
    if (tab === 'standings') {
      const pick = Math.max(0, stand.indexOf(featureStanding(t)));
      out.innerHTML = `${stand.length > 1 ? `<div class="chips stage" data-stage>${stand.map((s, i) => `<button class="chip${i === pick ? ' on' : ''}" type="button" data-s2="${i}">${esc(s.title || 'Stage ' + (i + 1))}</button>`).join('')}</div>` : ''}<div data-stage-body>${panel(stand[pick], t.game)}</div>`;
      $('[data-stage]')?.addEventListener('click', e => {
        const b = e.target.closest('[data-s2]');
        if (!b) return;
        $$('[data-stage] .chip').forEach(c => c.classList.toggle('on', c === b));
        $('[data-stage-body]').innerHTML = panel(stand[+b.dataset.s2], t.game);
        paint($('[data-stage-body]'));
      });
    } else if (tab === 'bracket') out.innerHTML = br.map(scoreBracket).map(s => panel(s)).join('');
    else if (tab === 'prize') out.innerHTML = prize.map(panel).join('');
    else if (tab === 'more') out.innerHTML = other.map(panel).join('');
    else out.innerHTML = `<div class="squads">${(t.teams || []).slice().sort((a, b) => !!b.org - !!a.org).map(c => `<div class="squad">
        <h3 class="side-tag">${logo(c.org, c.team, 'm')} ${named(c.org, c.team)}</h3>${c.label ? `<div class="tagline">${esc(c.label)}</div>` : ''}
        <div class="ppl">${c.roster.map(p => `<a href="${pHref(t.game, p)}"><b>${esc(p)}</b></a>`).join('')}</div></div>`).join('') || empty('Teams not announced yet.')}</div>`;
    paint(out);
  });
}

async function orgsPage() {
  const all = await load('orgs');
  const search = $('[data-search]'), gone = $('[data-gone]');
  search.value = params.get('q') || '';
  const draw = () => {
    const g = game(), q = search.value.trim().toLowerCase();
    const list = all.filter(o => (gone.checked || o.active) && (!g || o.games.includes(g)) &&
      (!q || o.name.toLowerCase().includes(q) || o.short?.toLowerCase() === q || o.teams.some(t => t.name.toLowerCase().includes(q) || (t.joint || '').toLowerCase() === q)));
    const el = $('[data-list="orgs-all"]'), key = [g, q, gone.checked].join('|');
    if (el._key !== key) { el.dataset.at = 0; el.style.minHeight = ''; el._key = key; }
    pagedList(el, list.map(crest), 30, 'No team matches that search.');
  };
  const game = gameChips(used(all), draw);
  search.addEventListener('input', draw);
  gone.addEventListener('change', draw);
  draw();
}

const LINKS = {
  website: v => v.startsWith('http') ? v : 'https://' + v, twitter: v => 'https://x.com/' + v, instagram: v => 'https://instagram.com/' + v,
  youtube: v => v.startsWith('http') ? v : 'https://youtube.com/' + v, discord: v => 'https://discord.gg/' + v,
};
const LINK_NAMES = { website: 'Website', twitter: 'X', instagram: 'Instagram', youtube: 'YouTube', discord: 'Discord' };

async function orgPage() {
  const slug = body.dataset.slug || params.get('o');
  if (!body.dataset.slug && slug) { location.replace(orgHref(slug)); return; }
  const [orgs, first, moves, stats, ts, placed, rt, abroad] = await Promise.all([load('orgs'), Matches.get(), load('transfers'), get('/data/stats.json'), load('tournaments'), get('/data/results.json'), get('/data/ratings.json'), get('/data/intl.json')]);
  let matches = first;
  const o = orgs.find(x => x.slug === slug);
  if (!o) return;
  $('[data-pre]')?.remove();
  const docs = await Promise.all(o.teams.map(t => t.page && t.doc ? get('/data/teams/' + fid(t.game, t.page) + '.json') : null));
  const rec = record(matches, slug);
  const players = new Set();
  o.teams.forEach((t, i) => (docs[i]?.roster?.length ? docs[i].roster : t.roster || []).forEach(p => players.add((p.id || p.name || '').toLowerCase())));
  const yr = monthsBack(12);
  const results = finishes(o.teams.flatMap((t, i) => (docs[i]?.results || []).map(r => ({ ...r, game: t.game }))), placed || [], slug);
  const prize = sumGames(stats?.prize?.[slug], '', yr);
  const after = o.successor && ORGS[o.successor] ? `<p class="joint">Now plays as <a href="${orgHref(o.successor)}">${esc(ORGS[o.successor].name)}</a>.</p>` : '';
  const joint = (o.joint || []).map(j => `<p class="joint">${j.home === slug ? 'Runs' : 'Co-owns'} ${esc(j.name)}${j.tag ? ` (${esc(j.tag)})` : ''} together with ${j.with.map(w => `<a href="${orgHref(j.home === slug ? w : j.home)}">${esc(ORGS[j.home === slug ? w : j.home]?.name || w)}</a>`).join(', ')}.</p>`).join('');
  $('[data-o-head]').innerHTML = `<section class="slab"${tint(slug)}><div class="slab-in">${logo(slug, o.name, 'xl')}
    <div class="min0"><h1>${esc(o.name)}</h1><div class="facts">${o.games.map(gameTag).join('')}${o.active ? '' : '<span>Disbanded</span>'}</div>${after}${joint}</div>
    <div class="numbers"><div class="num"><b>${o.games.length}</b><span>titles</span></div><div class="num"><b>${players.size}</b><span>players</span></div>
      <div class="num"><b>${rec.n ? Math.round(rec.rate * 100) + '%' : '-'}</b><span>matches won, ${rec.w} of ${rec.n}</span></div><div class="num"><b>${prize ? money(prize) : '-'}</b><span>prize money, last 12 months</span></div></div></div></section>`;
  paint($('[data-o-head]'));
  countUp($$('.num b', $('[data-o-head]')));
  if (o.color) $('[data-tabs]').style.setProperty('--c', o.color);
  let mine = [];
  const mineOf = () => { mine = [...matches.filter(m => !m.ffa && sideOf(m, slug) >= 0), ...brFor(matches, ts, slug)].sort((a, b) => a.time - b.time); };
  mineOf();
  // where this org stands: rating and rank per title, and every finish abroad
  const vstat = new Map((rt?.players?.valorant || []).map(p => [p.name.toLowerCase(), p]));
  const standing = () => {
    const rows = o.games.map(g => {
      const list = rt?.teams?.[g] || [];
      const i = list.findIndex(r => r.org === slug);
      const fin = (abroad?.games?.[g]?.finishes || []).filter(f => f.org === slug);
      return { g, r: i >= 0 ? list[i] : null, rank: i + 1, of: list.length, fin };
    }).filter(x => x.r || x.fin.length);
    if (!rows.length) return '';
    const cls = p => !p ? 'na' : p === 1 ? 'p1' : p <= 3 ? 'p3' : p <= 8 ? 'p8' : p <= 16 ? 'p16' : 'pout';
    return `<section class="chart"><h2>Standing</h2><div class="stand">${rows.map(x => `<div class="st-row">
      <a class="st-g" href="/stats?g=${x.g}">${esc(GAMES[x.g])}</a>
      <span class="st-r">${x.r ? `<b>${x.r.r}</b><em>#${x.rank} of ${x.of}</em>` : '<em>unrated</em>'}</span>
      <a class="dots" href="/international?g=${x.g}" aria-label="Finishes abroad">${x.fin.slice().reverse().map(f => `<i class="${cls(f.place)} t${f.tier}" data-tip="${esc(`${f.event} · ${f.label || f.place} · ${isoDay(f.date)}`)}"></i>`).join('')}</a></div>`).join('')}</div></section>`;
  };
  const out = $('[data-o-body]');
  const live = topLevel(ts).filter(t => t.state !== 'completed' && t.orgs?.includes(slug));
  out.addEventListener('change', e => {
    if (!e.target.matches('[data-old]')) return;
    setParam('old', e.target.checked ? '1' : '');
    $('[data-tab="rosters"]').click();
  });
  const render = tab => {
    if (tab === 'overview') {
      const per = o.games.map(g => ({ g, r: record(matches, slug, g) })).filter(x => x.r.n);
      const form = `<section class="chart"><h2>Form</h2>${formStrip(rec.form)}
          ${per.length ? `<div class="mt16">${hbar(per.map(x => ({ label: GAMES[x.g], value: Math.round(x.r.rate * 100), note: `${x.r.w}-${x.r.l}`, color: o.color || 'var(--gold)' })), v => v + '%', 100)}</div>` : ''}</section>`;
      const stand = standing();
      // with live events: form and standing on the left, the events on the right; without, form and standing side by side
      const top = live.length
        ? `<div class="two-col"><div class="side-col">${form}${stand}</div><section class="side-col"><h2 class="h2">Playing now</h2><div class="events fill">${live.map(t => evRow(t, true, slug)).join('')}</div></section></div>`
        : stand ? `<div class="two-col level">${form}${stand}</div>` : form;
      out.innerHTML = `${top}
      <section><h2 class="h2">Matches</h2><div class="board" data-o-games></div></section>
      <section><h2 class="h2">Best finishes</h2>${resultsTable(results.filter(r => r.date >= yr + '-01').sort((a, b) => (parseInt(a.place) || 99) - (parseInt(b.place) || 99)).slice(0, 8))}</section>`;
      // next ones first, then the latest results; the list pages in place so both columns stay level
      const games = [...mine.filter(m => !m.ffa && !over(m) && !m.done), ...mine.filter(m => !m.ffa && m.done).reverse()];
      pagedBoard($('[data-o-games]'), games, { per: 8, byDay: true, empty: 'No matches yet.' });
    } else if (tab === 'rosters') {
      const old = o.active ? o.teams.filter(t => t.disbanded).length : 0;
      out.innerHTML = `${old ? `<label class="check"><input type="checkbox" data-old${qp('old') ? ' checked' : ''}> Show disbanded squads (${old})</label>` : ''}<div class="squads">${o.teams.map((t, i) => {
        if (old && t.disbanded && !qp('old')) return '';
        const d = docs[i];
        const roster = d?.roster?.length ? d.roster : (t.roster || []).map(p => ({ id: p.name, role: p.role, joined: p.since }));
        const staff = d?.staff || [];
        const links = Object.entries(t.links || {}).filter(([k]) => LINKS[k]).map(([k, v]) => `<a href="${esc(LINKS[k](v))}" target="_blank" rel="noopener">${LINK_NAMES[k]}</a>`).join('');
        return `<section class="squad"><h3>${esc(t.name)}</h3><div class="tagline">${gameTag(t.game)}${t.joint ? `<span>Joint team, ${esc(t.joint)}</span>` : ''}${t.disbanded ? '<span>Disbanded</span>' : ''}</div>
          <div class="ppl">${roster.map(p => { const v = t.game === 'valorant' && vstat.get(String(p.id).toLowerCase()); return `<a href="${pHref(t.game, p.id)}"><b>${esc(p.id)}${v ? ` <em class="pr" data-tip="Rating over ${v.maps} maps">${v.rating.toFixed(2)}</em>` : ''}</b><span>${esc(p.role || '')}${p.joined ? `${p.role ? ', ' : ''}since ${esc(p.joined.slice(0, 7))}` : ''}</span></a>`; }).join('') || '<div class="dim">Roster not listed</div>'}</div>
          ${staff.length ? `<div class="ppl mt16">${staff.slice(0, 6).map(p => `<div><span>${esc(p.id)}</span><span>${esc(p.role)}</span></div>`).join('')}</div>` : ''}
          ${links ? `<div class="links">${links}</div>` : ''}</section>`;
      }).join('')}</div>`;
    } else if (tab === 'matches') {
      out.innerHTML = `<div class="board"></div>`;
      mountBoard($('.board', out), board([...mine.filter(m => !over(m)), ...mine.filter(m => over(m)).reverse()], { byDay: true }));
    } else if (tab === 'results') {
      out.innerHTML = resultsTable(results);
    } else {
      out.innerHTML = `<div class="moves">${moves.filter(t => t.from_org === slug || t.to_org === slug).map(moveRow).join('') || empty('No moves.')}</div>`;
    }
    paint(out);
    fitRows($('.fixtures', out));
  };
  tabs([['overview', 'Overview'], ['rosters', 'Rosters'], ['matches', 'Matches'], ['results', 'Results'], ['transfers', 'Transfers']], render);
  Matches.watch(l => {
    matches = l;
    mineOf();
    const tab = qp('tab') || 'overview';
    if (tab === 'overview' || tab === 'matches') render(tab);
  });
}

function resultsTable(rows) {
  if (!rows.length) return empty('No results yet.');
  return `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Title</th><th>Place</th><th>Tournament</th><th>Tier</th><th>Result</th><th>Prize</th></tr></thead><tbody>${rows.map(r => {
    const n = parseInt(r.place);
    return `<tr><td>${esc(isoDay(r.date))}</td><td>${gameTag(r.game)}</td><td class="rk ${n <= 3 ? 'p' + n : ''}">${esc(r.place)}</td><td>${esc(r.event)}</td><td>${esc(r.tier)}</td><td>${esc(/^[-–]?$/.test(r.result || '') ? '' : r.result)}</td><td class="n">${esc(r.prize === '-' ? '' : (r.prize || '').replace(/(\d)\.\d+$/, '$1'))}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

async function playersPage() {
  const all = await load('players');
  const search = $('[data-search]');
  search.value = params.get('q') || '';
  const draw = () => {
    const g = game(), q = search.value.trim().toLowerCase();
    const list = all.filter(p => (!g || p.game === g) && (!q || p.id.toLowerCase().includes(q) || p.team.toLowerCase().includes(q)))
      .sort((a, b) => (!!b.org - !!a.org) || a.id.localeCompare(b.id));
    const el = $('[data-list="players"]'), key = g + '|' + q;
    if (el._key !== key) { el.dataset.at = 0; el.style.minHeight = ''; el._key = key; }
    pagedList(el, list.map(p => `<a class="pl" href="${pHref(p.game, p.id)}">${logo(p.org, p.team, 'm')}<span class="min0"><b>${esc(p.id)}</b><span>${p.team ? esc(p.team) : 'Free agent'}, ${esc(GAMES[p.game] || p.game)}</span></span></a>`), 30, 'No player matches that search.');
  };
  const game = gameChips(used(all), draw);
  search.addEventListener('input', draw);
  draw();
}

async function playerPage() {
  const [all, rt, abroad] = await Promise.all([load('players'), get('/data/ratings.json'), get('/data/intl.json')]);
  const g = params.get('g'), id = (params.get('id') || '').toLowerCase();
  const p = all.find(x => x.game === g && x.id.toLowerCase() === id) || all.find(x => x.id.toLowerCase() === id);
  if (!p) { $('[data-p-head]').innerHTML = `<div class="wrap page-head"><h1>${esc(params.get('id') || 'Player')}</h1><p>Not on an Indian roster we follow.</p></div>`; return; }
  document.title = p.id + ' · IGC HQ';
  const others = all.filter(x => x.id.toLowerCase() === p.id.toLowerCase() && x !== p);
  $('[data-p-head]').innerHTML = `<section class="slab"${tint(p.org)}><div class="slab-in">${logo(p.org, p.team, 'xl')}
    <div class="min0"><h1>${esc(p.id)}</h1><div class="facts">${gameTag(p.game)}${others.map(x => gameTag(x.game)).join('')}<span>${p.team ? named(p.org, p.team) : 'Free agent'}</span>${p.role ? `<span>${esc(p.role)}</span>` : ''}${p.joined ? `<span>joined ${esc(p.joined.slice(0, 7))}</span>` : ''}</div></div></div></section>`;
  paint($('[data-p-head]'));
  // the same numbers the stats and international pages use, pulled for this one player
  const low = p.id.toLowerCase();
  const games = [p.game, ...others.map(x => x.game)];
  const cards = games.map(g => {
    const list = rt?.achievers?.[g] || [];
    const i = list.findIndex(x => x.id.toLowerCase() === low);
    const ach = i >= 0 ? list[i] : null;
    const away = (abroad?.carriers || []).find(x => x.game === g && x.id.toLowerCase() === low);
    const v = g === 'valorant' ? (rt?.players?.valorant || []).find(x => x.name.toLowerCase() === low) : null;
    if (!ach && !away && !v) return '';
    const cell = (b, label, href) => `<${href ? `a href="${href}"` : 'div'} class="pc"><b>${b}</b><span>${esc(label)}</span></${href ? 'a' : 'div'}>`;
    return `<section class="chart"><h2>${esc(GAMES[g] || g)}</h2><div class="pcs">
      ${ach ? cell(ach.pts, `points, #${i + 1} in India`, `/stats?g=${g}`) + cell(ach.titles, 'titles with the team') : ''}
      ${away ? cell(away.abroad, 'points abroad', `/international?g=${g}`) + cell(`${away.wins}<i>/</i>${away.pods}`, `wins / podiums abroad, ${away.events} events`) + (away.best ? cell(ord(away.best), 'best finish abroad') : '') : ''}
      ${v ? cell(v.rating.toFixed(2), `rating, ${v.maps} maps`, `/stats?g=valorant`) + cell(v.acs, 'ACS') + cell(v.kd.toFixed(2), 'K/D') + cell(v.kast + '%', 'KAST') + cell(v.adr, 'ADR') : ''}
    </div></section>`;
  }).join('');
  $('[data-p-body]').innerHTML = `${cards ? `<div class="charts">${cards}</div>` : ''}<section><h2 class="h2">Moves</h2><div class="moves">${p.moves.map(([date, from, fo, to, too, role]) => `<div class="mv"><span class="when">${isoDay(date)}</span><div class="min0"><div class="path">${from ? `<span class="side-tag">${logo(fo, from)}${named(fo, from)}</span>` : '<span class="dim">no team</span>'}<span class="arrow">to</span>${to ? `<span class="side-tag to">${logo(too, to)}${named(too, to)}</span>` : '<span class="dim">no team</span>'}${role ? `<span class="dim">${esc(role.toLowerCase())}</span>` : ''}</div></div><span></span></div>`).join('') || empty('No moves on record.')}</div></section>`;
  paint($('[data-p-body]'));
}

async function transfersPage() {
  const all = await load('transfers');
  const draw = () => {
    const g = game();
    const el = $('[data-list="transfers"]');
    if (el._key !== g) { el.dataset.at = 0; el.style.minHeight = ''; el._key = g; }
    pagedList(el, all.filter(t => !g || t.game === g).map(moveRow), 15, 'No transfers here yet.');
  };
  const game = gameChips(used(all), draw);
  draw();
}

const colorOf = (slug, i) => ORGS[slug]?.color || PALETTE[i % PALETTE.length];
const nameOf = s => ORGS[s]?.short || ORGS[s]?.name || s;

async function statsPage() {
  const [stats, orgs, rt] = await Promise.all([get('/data/stats.json'), load('orgs'), get('/data/ratings.json')]);
  // win-loss per month comes ready in stats.json; an older cached copy falls back to the match list
  const old = stats && !stats.record ? await Matches.get() : null;
  const rec = (slug, g, since) => {
    if (old) return record(old, slug, g, since);
    let w = 0, l = 0;
    for (const [id, months] of Object.entries(stats?.record?.[slug] || {}))
      if (!g || id === g) for (const [mo, [a, b]] of Object.entries(months)) if (mo >= since) { w += a; l += b; }
    return { w, l, n: w + l, rate: w + l ? w / (w + l) : 0 };
  };
  const minSel = $('[data-min]'), tierSel = $('[data-tier]'), gone = $('[data-gone]');
  gone.checked = !!qp('gone');
  tierSel.value = qp('tier') || '5';
  const counts = s => ORGS[s] && (gone.checked || ORGS[s].active);
  const chart = (title, note, inner, wide) => `<section class="chart${wide ? ' wide' : ''}"><h2>${esc(title)}</h2>${note ? `<p class="note">${esc(note)}</p>` : ''}${inner}</section>`;
  const arrow = d => d > 0 ? `<span class="up">+${d}</span>` : d < 0 ? `<span class="down">${d}</span>` : '<span class="flat">0</span>';
  const teamCell = slug => `<a class="tm" href="${orgHref(slug)}"${tint(slug)}>${logo(slug, '')}<span>${esc(nameOf(slug))}</span></a>`;
  const teamRows = g => (rt?.teams?.[g] || []).filter(r => counts(r.org));
  const ratingTable = (g, n, compact, per = n) => {
    const rows = teamRows(g).slice(0, n);
    if (!rows.length) return '';
    return `<div class="table-wrap"><table class="t rate"><tbody>${rows.map((r, i) => `<tr${i >= per ? ' class="extra"' : ''} data-tip="${esc(nameOf(r.org))}: ${r.r}${r.w != null ? `, ${r.w}-${r.l}` : ''}, ${r.d >= 0 ? '+' : ''}${r.d} in 30 days"><td class="rk">${i + 1}</td><td>${teamCell(r.org)}</td><td class="n">${r.r}</td><td class="n">${arrow(r.d)}</td>${compact ? '' : r.w != null ? `<td class="n dim">${r.w}-${r.l}</td>` : '<td></td>'}</tr>`).join('')}</tbody></table></div>${pager(rows.length, per)}`;
  };
  // one card, a tab per title: every title's list sits in the same space, so the card never changes size
  // titles with only a few names share one "More" tab, so no tab is a lone row in an empty card
  const tabbed = (title, ids, size, pane, few) => {
    const big = ids.filter(id => size(id) >= 5), thin = ids.filter(id => size(id) < 5);
    const tabs = big.map(id => [SHORT[id] || GAMES[id], GAMES[id], pane(id)]);
    if (thin.length) {
      const rows = thin.map(few).join('').split('</tr>').filter(Boolean).map((r, i) => (i >= 8 ? r.replace('<tr>', '<tr class="extra">') : r) + '</tr>');
      tabs.push(['MORE', thin.map(id => GAMES[id]).join(', '), `<div class="table-wrap"><table class="t rate"><tbody>${rows.join('')}</tbody></table></div>${pager(rows.length, 8)}`]);
    }
    return `<section class="chart tabbed"><h2>${esc(title)}</h2>
    <div class="gtabs" role="tablist">${tabs.map(([tag, name], i) => `<button type="button" role="tab" data-tab="${i}" class="${i ? '' : 'on'}" title="${esc(name)}">${esc(tag)}</button>`).join('')}</div>
    <div class="gpanes">${tabs.map(([, , html], i) => `<div class="gpane${i ? ' hide' : ''}">${html}</div>`).join('')}</div></section>`;
  };
  const tagCell = id => `<td class="rk gt">${esc(SHORT[id] || GAMES[id])}</td>`;
  // everyone's credit from their teams' finishes, per title
  const achievers = g => {
    const row = (x, i) => `<tr><td class="rk">${i + 1}</td><td><a href="${pHref(x.game, x.id)}">${esc(x.id)}</a></td><td>${teamCell(x.org)}</td><td class="n">${x.pts}</td>${x.titles ? `<td class="n dim">${x.titles} won</td>` : '<td></td>'}</tr>`;
    const list = id => (rt?.achievers?.[id] || []).filter(x => counts(x.org)).slice(0, 40);
    const table = (id, per) => { const l = list(id); return `<div class="table-wrap"><table class="t rate"><tbody>${l.map((x, i) => row(x, i).replace('<tr>', i >= per ? '<tr class="extra">' : '<tr>')).join('')}</tbody></table></div>${pager(l.length, per)}`; };
    if (g) return list(g).length ? chart(`${GAMES[g]} players`, 'Points from their teams\' finishes while they played', table(g, 10)) : '';
    const ids = Object.keys(GAMES).filter(id => list(id).length);
    const few = id => list(id).map(x => `<tr>${tagCell(id)}<td><a href="${pHref(x.game, x.id)}">${esc(x.id)}</a></td><td>${teamCell(x.org)}</td><td class="n">${x.pts}</td><td></td></tr>`).join('');
    return ids.length ? tabbed('Players', ids, id => list(id).length, id => table(id, 8), few) : '';
  };
  const players = () => {
    const ps = (rt?.players?.valorant || []).filter(p => counts(p.org)).slice(0, 60);
    if (!ps.length) return '';
    return `<section class="chart wide"><h2>Valorant players</h2><div class="table-wrap"><table class="t ps"><thead><tr><th></th><th>Player</th><th>Team</th><th>Rating</th><th>Maps</th><th>R</th><th>ACS</th><th>K/D</th><th>KAST</th><th>ADR</th><th>FK-FD</th></tr></thead><tbody>
      ${ps.map((p, i) => `<tr${i >= 10 ? ' class="extra"' : ''}><td class="rk">${i + 1}</td><td><a href="${pHref('valorant', p.name)}">${esc(p.name)}</a></td><td>${teamCell(p.org)}</td><td class="n hi">${p.rating.toFixed(2)}</td><td class="n">${p.maps}</td><td class="n">${p.r.toFixed(2)}</td><td class="n">${p.acs}</td><td class="n">${p.kd.toFixed(2)}</td><td class="n">${p.kast}%</td><td class="n">${p.adr}</td><td class="n">${p.fkd > 0 ? '+' : ''}${p.fkd}</td></tr>`).join('')}</tbody></table></div>${pager(ps.length, 10)}</section>`;
  };
  const draw = () => {
    const g = game(), months = +period(), since = monthsBack(months), min = +minSel.value, tier = +tierSel.value;
    const ids = Object.keys(GAMES).filter(id => !g || id === g);
    const ms = (stats?.months || []).filter(m => m >= since);
    const series = ids.map(id => ({ label: GAMES[id], color: PALETTE[Object.keys(GAMES).indexOf(id) % PALETTE.length], values: ms.map(m => stats.moves_by_month?.[m]?.[id] || 0) })).filter(s => s.values.some(Boolean));
    const recs = orgs.filter(o => counts(o.slug)).map(o => ({ o, r: rec(o.slug, g, since) })).filter(x => x.r.n >= min).sort((a, b) => b.r.rate - a.r.rate || b.r.n - a.r.n);
    const fins = finsOf(rt?.fin, { g, since, tier }).filter(f => counts(f[0]));
    const top = obj => Object.entries(obj).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const pts = top(sumBy(fins, f => TIER_W[f[4]] * placeW(f[3]) * 100));
    const prize = top(sumBy(fins, f => f[5]));
    const pod = top(sumBy(fins, f => f[3] >= 1 && f[3] <= 3 ? 1 : 0));
    const wins = sumBy(fins, f => f[3] === 1 ? 1 : 0);
    const flow = Object.keys(stats?.flow || {}).filter(counts).map(s => [s, flowOf(stats, s, g, since)]).filter(([, f]) => f.in + f.out).sort((a, b) => (b[1].in + b[1].out) - (a[1].in + a[1].out));
    const per = ids.map(id => ({ label: GAMES[id], value: old ? old.filter(m => m.game === id && m.done && dayKey(m.time).slice(0, 7) >= since).length : Object.entries(stats?.played?.[id] || {}).reduce((n, [mo, c]) => n + (mo >= since ? c : 0), 0), color: 'var(--gold)' })).filter(x => x.value).sort((a, b) => b.value - a.value);
    const tierNote = tier < 5 ? `${TIERS[1]}${tier > 1 ? ' to ' + TIERS[tier] : ''}` : 'All tiers';
    const rateIds = Object.keys(GAMES).filter(id => ratingTable(id, 1));
    const rateBlock = g ? (ratingTable(g, 40) ? chart(`${GAMES[g]} ratings`, rt?.teams?.[g]?.[0]?.w != null ? 'Elo, bigger events count more' : 'Finishes by tier and place, newer counts more', ratingTable(g, 40, false, 10)) : '')
      : rateIds.length ? tabbed('Ratings', rateIds, id => teamRows(id).length, id => ratingTable(id, 40, true, 8),
        id => teamRows(id).map(r => `<tr>${tagCell(id)}<td>${teamCell(r.org)}</td><td class="n">${r.r}</td><td class="n">${arrow(r.d)}</td></tr>`).join('')) : '';
    $('[data-charts]').innerHTML = [
      rateBlock,
      achievers(g),
      !g || g === 'valorant' ? players() : '',
      chart('Trophy points', tierNote, pts.length ? hbar(pts.map(([s, v], i) => ({ label: nameOf(s), value: Math.round(v), note: wins[s] ? `${wins[s]} title${wins[s] > 1 ? 's' : ''}` : '', href: orgHref(s), color: colorOf(s, i) })), v => v) : empty('No finishes.')),
      chart('Win rate', `Min. ${min} matches`, recs.length ? hbar(recs.map((x, i) => ({ label: x.o.short || x.o.name, value: Math.round(x.r.rate * 100), note: `${x.r.w}-${x.r.l}`, href: orgHref(x.o.slug), color: colorOf(x.o.slug, i) })), v => v + '%', 100) : empty('Not enough matches.')),
      chart('Prize money', `USD, ${tierNote.toLowerCase()}`, prize.length ? hbar(prize.map(([s, v], i) => ({ label: nameOf(s), value: Math.round(v), href: orgHref(s), color: colorOf(s, i) })), money) : empty('No prize money.')),
      chart('Podiums', tierNote, pod.length ? hbar(pod.map(([s, v], i) => ({ label: nameOf(s), value: v, note: wins[s] ? `${wins[s]} won` : '', href: orgHref(s), color: colorOf(s, i) })), v => v) : empty('No podiums.')),
      chart('Transfers', 'Players per month', series.length ? stacked(ms.map(m => new Date(m + '-01').toLocaleDateString('en-IN', { month: 'short' })), series) : empty('No moves.')),
      chart('Most moves', 'Out / in', flow.length ? diverging(flow.map(([s, f]) => ({ label: nameOf(s), a: f.out, b: f.in })), 'Out', 'In') : empty('No moves.')),
      chart('Matches played', '', per.length ? hbar(per, v => v) : empty('No matches.')),
    ].join('');
    paint($('[data-charts]'));
  };
  const game = gameChips(Object.keys(GAMES), draw);
  const period = seg('p', draw);
  minSel.value = params.get('min') || '5';
  minSel.addEventListener('change', () => { setParam('min', minSel.value); smooth(draw)(); });
  tierSel.addEventListener('change', () => { setParam('tier', tierSel.value === '5' ? '' : tierSel.value); smooth(draw)(); });
  gone.addEventListener('change', () => { setParam('gone', gone.checked ? '1' : ''); smooth(draw)(); });
  $('[data-charts]').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) $(`[data-games] [data-g="${b.dataset.go}"]`)?.click(); });
  draw();
}

async function comparePage() {
  const [orgs, matches, stats, rt] = await Promise.all([load('orgs'), Matches.get(), get('/data/stats.json'), get('/data/ratings.json')]);
  const gone = $('[data-gone]'), tierSel = $('[data-tier]');
  tierSel.value = qp('tier') || '5';
  tierSel.addEventListener('change', () => { setParam('tier', tierSel.value === '5' ? '' : tierSel.value); draw(); });
  gone.checked = !!qp('gone');
  let act = [];
  const pool = () => { act = orgs.filter(o => gone.checked || o.active || picks.includes(o.slug)).sort((a, b) => a.name.localeCompare(b.name)); };
  let picks = (params.get('o') || 'godlike,s8ul').split(',').filter(s => ORGS[s]).slice(0, 3);
  pool();
  if (picks.length < 2) picks = act.filter(o => o.active).slice(0, 2).map(o => o.slug);
  gone.addEventListener('change', () => { setParam('gone', gone.checked ? '1' : ''); pool(); drawPick(); });
  const pickEl = $('[data-pick]');
  const drawPick = () => {
    pickEl.innerHTML = picks.map((p, i) => `<select data-slot="${i}" aria-label="Team ${i + 1}">${act.map(o => `<option value="${o.slug}"${o.slug === p ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select>${picks.length > 2 ? `<button class="rm" type="button" data-rm="${i}">Remove</button>` : ''}`).join('')
      + (picks.length < 3 ? '<button class="add" type="button" data-add>Add a third team</button>' : '');
  };
  pickEl.addEventListener('change', e => { const s = e.target.closest('[data-slot]'); if (!s) return; picks[+s.dataset.slot] = s.value; setParam('o', picks.join(',')); draw(); });
  pickEl.addEventListener('click', e => {
    if (e.target.closest('[data-add]')) picks.push(act.find(o => o.active && !picks.includes(o.slug)).slug);
    else if (e.target.closest('[data-rm]')) picks.splice(+e.target.closest('[data-rm]').dataset.rm, 1);
    else return;
    setParam('o', picks.join(',')); drawPick(); draw();
  });
  const draw = () => {
    const g = game(), months = +period(), since = monthsBack(months);
    const span = months === 24 ? 'two years' : months + ' months';
    const recs = picks.map(s => record(matches, s, g, since));
    const tier = +tierSel.value;
    const fins = picks.map(s => finsOf(rt?.fin, { g, since, tier, slug: s }));
    const rating = s => (rt?.teams?.[g] || []).find(r => r.org === s)?.r || 0;
    const rows = [
      ...(g && rt?.teams?.[g] ? [['Rating', picks.map(rating), 1]] : []),
      ['Trophy points', fins.map(f => Math.round(f.reduce((a, x) => a + TIER_W[x[4]] * placeW(x[3]) * 100, 0))), 1],
      ['Titles won', fins.map(f => f.filter(x => x[3] === 1).length), 1],
      ...(g ? [] : [['Games', picks.map(s => ORGS[s].games.length), 1]]),
      ['Matches played', recs.map(r => r.n), 0],
      ['Wins', recs.map(r => r.w), 1],
      ['Win rate', recs.map(r => r.n ? Math.round(r.rate * 100) : 0), 1, '%'],
      ['Top three finishes', fins.map(f => f.filter(x => x[3] >= 1 && x[3] <= 3).length), 1],
      ['Prize money', fins.map(f => Math.round(f.reduce((a, x) => a + x[5], 0))), 1, '$'],
      ['Players signed', picks.map(s => flowOf(stats, s, g, since).in), 0],
      ['Players left', picks.map(s => flowOf(stats, s, g, since).out), 0],
    ];
    const fmt = (v, u) => u === '$' ? money(v) : v + (u || '');
    const shared = Object.keys(GAMES).filter(x => (!g || x === g) && picks.every(s => ORGS[s].games.includes(x)) && picks.some(s => record(matches, s, x, since).n));
    const meet = matches.filter(m => m.done && !m.ffa && (!g || m.game === g) && dayKey(m.time).slice(0, 7) >= since && m.teams.every(t => picks.includes(t.org)) && m.teams[0].org !== m.teams[1].org);
    const prizeRows = Object.keys(GAMES).filter(x => !g || x === g)
      .filter(x => picks.some(s => sumMonths(stats?.prize?.[s]?.[x], since) > 0))
      .flatMap(x => picks.map((s, i) => ({ label: i ? '' : GAMES[x], value: Math.round(sumMonths(stats?.prize?.[s]?.[x], since)), note: nameOf(s), color: colorOf(s, i) })));
    $('[data-compare]').innerHTML = `<div class="cmp-names">${picks.map((s, i) => `<a href="${orgHref(s)}" data-c="${colorOf(s, i)}">${logo(s, '', 'l')}<h3>${esc(ORGS[s].name)}</h3></a>`).join('')}</div>
      <div class="table-wrap"><table class="t cmp"><thead><tr><th>Last ${span}${g ? ', ' + esc(GAMES[g]) : ''}</th>${picks.map(s => `<th>${esc(nameOf(s))}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(([k, vals, more, u]) => { const best = Math.max(...vals); return `<tr><td>${k}</td>${vals.map(v => `<td class="${more && v === best && vals.filter(x => x === best).length === 1 ? 'best' : ''}">${fmt(v, u)}</td>`).join('')}</tr>`; }).join('')}
      <tr><td>Form</td>${recs.map(r => `<td>${formStrip(r.form)}</td>`).join('')}</tr></tbody></table></div>
      ${(() => {
        // one card with a tab each, so a short list never leaves half a card empty beside a long one
        const panes = [
          shared.length && ['Win rate', hbar(shared.flatMap(x => picks.map((s, i) => { const r = record(matches, s, x, since); return { label: i ? '' : GAMES[x], value: Math.round(r.rate * 100), note: `${nameOf(s)} ${r.w}-${r.l}`, color: colorOf(s, i) }; })), v => v + '%', 100)],
          prizeRows.length && ['Prize money', hbar(prizeRows, money)],
        ].filter(Boolean);
        return panes.length ? `<section class="chart tabbed fit mt16"><h2>By title</h2>
          <div class="gtabs" role="tablist">${panes.map(([n], i) => `<button type="button" role="tab" data-tab="${i}" class="${i ? '' : 'on'}">${n}</button>`).join('')}</div>
          <div class="gpanes">${panes.map(([, html], i) => `<div class="gpane${i ? ' hide' : ''}">${html}</div>`).join('')}</div></section>` : '';
      })()}
      <section class="mt16"><h2 class="h2">When they met</h2>${meet.length ? `<div class="fixtures">${meet.slice().reverse().map(fixture).join('')}</div>` : empty('No meetings.')}</section>`;
    paint($('[data-compare]'));
  };
  drawPick();
  const game = gameChips(Object.keys(GAMES), draw);
  const period = seg('p', draw);
  draw();
}

// ----- India at international events -----

async function intlPage() {
  const [data, rt] = await Promise.all([get('/data/intl.json'), get('/data/ratings.json')]);
  const box = $('[data-intl]');
  if (!data?.games) { box.innerHTML = empty('Nothing yet.'); return; }
  const ids = Object.keys(GAMES).filter(id => data.games[id]?.finishes?.length || Object.keys(data.games[id]?.record || {}).length);
  const cls = p => !p ? 'na' : p === 1 ? 'p1' : p <= 3 ? 'p3' : p <= 8 ? 'p8' : p <= 16 ? 'p16' : 'pout';
  const draw = () => {
    const g = game(), sc = scopeSel(), yrs = +period();
    const from = new Date(Date.now() - yrs * 365.25 * 86400000).toISOString().slice(0, 10);
    const gs = g ? [g] : ids;
    const fins = gs.flatMap(id => (data.games[id]?.finishes || []).map(f => ({ ...f, game: id })))
      .filter(f => f.date >= from && (sc === 'all' || f.scope === sc) && ORGS[f.org]);
    const rec = {};
    gs.forEach(id => Object.entries(data.games[id]?.record || {}).forEach(([o, [w, l]]) => { const r = rec[o] ||= [0, 0]; r[0] += w; r[1] += l; }));
    const byOrg = {};
    for (const f of fins) {
      const o = byOrg[f.org] ||= { org: f.org, pts: 0, list: [], wins: 0, pods: 0, good: 0, out: 0, usd: 0 };
      o.pts += TIER_W[f.tier] * placeW(f.place) * 100;
      o.list.push(f);
      o.wins += f.place === 1; o.pods += f.place >= 1 && f.place <= 3; o.usd += f.usd || 0;
      o.good += f.place >= 1 && f.place <= 8; o.out += f.place > 16;
    }
    const teams = Object.values(byOrg).sort((a, b) => b.pts - a.pts);
    const W = Object.values(rec).reduce((a, r) => a + r[0], 0), L = Object.values(rec).reduce((a, r) => a + r[1], 0);
    const tot = { ev: fins.length, wins: fins.filter(f => f.place === 1).length, pods: fins.filter(f => f.place >= 1 && f.place <= 3).length, usd: fins.reduce((a, f) => a + (f.usd || 0), 0) };
    const tile = (n, label, tip) => `<div class="itile"${tip ? ` data-tip="${esc(tip)}"` : ''}><b data-count="${n}">${n}</b><span>${esc(label)}</span></div>`;
    const wall = teams.map((t, i) => `<div class="wrow${i >= 15 ? ' extra' : ''}"><a class="wteam" href="${orgHref(t.org)}"${tint(t.org)}>${logo(t.org, '')}<span>${esc(nameOf(t.org))}</span></a>
      <div class="dots">${t.list.slice().sort((a, b) => a.date.localeCompare(b.date)).map(f => `<i class="${cls(f.place)} t${f.tier}" data-tip="${esc(`${f.event} · ${f.label || ord(f.place)} · ${isoDay(f.date)} · ${TIERS[f.tier]}${f.usd ? ' · ' + money(f.usd) : ''}${g ? '' : ' · ' + GAMES[f.game]}`)}"></i>`).join('')}</div>
      <b class="wpts" data-tip="Points: tier and place, newer and bigger events count more">${Math.round(t.pts)}</b></div>`).join('');
    const stars = (data.players?.valorant || []).filter(p => !g || g === 'valorant');
    // players get credit for every finish abroad their team had while they were on it
    const carriers = (data.carriers || []).filter(c => !g || c.game === g);
    const rated = carriers.some(c => c.rating);
    const carry = carriers.length ? `<section class="chart wide"><h2>Players who carried India</h2><div class="table-wrap"><table class="t ps"><thead><tr><th></th><th>Player</th>${g ? '' : '<th>Title</th>'}<th>Team</th><th data-tip="Whole career at B-tier and bigger events abroad, world events count double">Points</th><th>Events</th><th>Won</th><th>Podiums</th><th>Best</th><th>Prize share</th>${rated ? '<th>Rating</th>' : ''}</tr></thead><tbody>
      ${carriers.map((c, i) => `<tr class="${i >= 15 ? 'extra' : ''}"><td class="rk">${i + 1}</td><td><a href="${pHref(c.game, c.id)}"><b>${esc(c.id)}</b></a></td>${g ? '' : `<td>${gameTag(c.game)}</td>`}<td>${ORGS[c.org] ? `<a class="tm" href="${orgHref(c.org)}">${logo(c.org, '')}<span>${esc(nameOf(c.org))}</span></a>` : `<span class="dim">${esc(wikiName(c.team) || 'No team')}</span>`}</td>
        <td class="n hi"${c.teams > 1 ? ` data-tip="${c.teams} different teams abroad"` : ''}>${c.abroad}</td><td class="n">${c.events}</td><td class="n">${c.wins || ''}</td><td class="n">${c.pods || ''}</td><td class="n"${c.big ? ` data-tip="${esc(c.big)}"` : ''}>${c.best ? ord(c.best) : ''}</td><td class="n">${c.usd ? money(c.usd) : ''}</td>${rated ? `<td class="n">${c.rating ? c.rating.toFixed(2) : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>
      ${pager(carriers.length, 15)}</section>` : '';
    box.innerHTML = `
      <div class="itiles">${tile(tot.ev, 'Finishes abroad')}${tile(tot.wins, 'Titles')}${tile(tot.pods, 'Podiums')}<div class="itile"><b>${money(Math.round(tot.usd))}</b><span>Prize money</span></div>${W + L ? `<div class="itile" data-tip="Matches at international events against foreign teams"><b>${W}<i>-</i>${L}</b><span>vs foreign teams, ${Math.round(100 * W / (W + L))}%</span></div>` : ''}</div>
      ${carry}
      <section class="chart wide"><h2>Every finish abroad</h2>
        <div class="wkey"><span><i class="p1"></i>Won</span><span><i class="p3"></i>Podium</span><span><i class="p8"></i>Top 8</span><span><i class="p16"></i>Top 16</span><span><i class="pout"></i>Out early</span><span><i class="p1 t1 big"></i>Bigger dot, bigger event</span></div>
        <div class="wall">${wall || empty('No finishes abroad in this period.')}</div>${pager(teams.length, 15)}</section>
      <div class="charts mt16">
        <section class="chart"><h2>Who carried India</h2><p class="note">Points from finishes abroad</p>${teams.length ? hbar(teams.map((t, i) => ({ label: nameOf(t.org), value: Math.round(t.pts), note: [t.wins && `${t.wins} won`, t.pods && `${t.pods} podium${t.pods > 1 ? 's' : ''}`].filter(Boolean).join(', '), href: orgHref(t.org), color: colorOf(t.org, i) })), v => v) : empty('Nothing yet.')}</section>
        <section class="chart"><h2>Deep runs and early exits</h2><p class="note">Top 8 / out before top 16</p>${teams.length ? diverging(teams.filter(t => t.good + t.out).sort((a, b) => (b.good - b.out) - (a.good - a.out)).map(t => ({ label: nameOf(t.org), a: t.out, b: t.good })), 'Out early', 'Top 8') : empty('Nothing yet.')}</section>
        <section class="chart"><h2>Against foreign teams</h2><p class="note">Wins / losses at international events</p>${Object.keys(rec).length ? diverging(Object.entries(rec).filter(([o]) => ORGS[o]).sort((a, b) => (b[1][0] - b[1][1]) - (a[1][0] - a[1][1])).map(([o, [w, l]]) => ({ label: nameOf(o), a: l, b: w })), 'Lost', 'Won') : empty('No matches.')}</section>
        ${!g ? `<section class="chart"><h2>By title</h2><p class="note">Points abroad</p>${hbar(ids.map(id => ({ label: GAMES[id], value: Math.round(fins.filter(f => f.game === id).reduce((a, f) => a + TIER_W[f.tier] * placeW(f.place) * 100, 0)), note: (() => { const w = fins.filter(f => f.game === id && f.place === 1).length; return w ? `${w} won` : ''; })(), color: 'var(--gold)' })).filter(x => x.value).sort((a, b) => b.value - a.value), v => v)}</section>` : ''}
        ${stars.length ? `<section class="chart wide"><h2>Valorant players abroad</h2><div class="table-wrap"><table class="t ps"><thead><tr><th></th><th>Player</th><th>Team</th><th>Rating</th><th>Maps abroad</th><th>R</th><th>ACS</th><th>K/D</th><th>KAST</th><th>ADR</th></tr></thead><tbody>
          ${stars.map((p, i) => `<tr><td class="rk">${i + 1}</td><td><a href="${pHref('valorant', p.name)}">${esc(p.name)}</a></td><td>${ORGS[p.org] ? `<a class="tm" href="${orgHref(p.org)}">${logo(p.org, '')}<span>${esc(nameOf(p.org))}</span></a>` : `<span class="dim">${esc(p.team || '')}</span>`}</td><td class="n hi">${p.rating.toFixed(2)}</td><td class="n">${p.abroad}</td><td class="n">${p.r.toFixed(2)}</td><td class="n">${p.acs}</td><td class="n">${p.kd.toFixed(2)}</td><td class="n">${p.kast}%</td><td class="n">${p.adr}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
      </div>`;
    paint(box);
  };
  const game = gameChips(ids, draw);
  const scopeSel = seg('s', draw);
  const period = seg('y', draw);
  draw();
}

// ----- one Valorant match, from VLR -----

// what both sides bring into a match: last five results and past meetings, from the matches on file
async function before(teams, game, time, same) {
  const all = await Matches.get();
  const key = t => t?.org || orgByName(t?.name) || slugOf(t?.name);
  const pair = ts => ts.map(key).sort().join('|');
  const done = all.filter(x => x.done && !x.ffa && x.game === game && x.teams?.length === 2 && x.time <= time && !same(x));
  const meets = done.filter(x => pair(x.teams) === pair(teams)).reverse().slice(0, 6);
  const formOf = k => done.filter(x => x.teams.some(y => key(y) === k)).slice(-5)
    .map(x => x.teams.find(y => key(y) === k).won ? 'W' : x.teams.every(y => !y.won) ? 'D' : 'L');
  const who = t => { const org = key(t); return `<span class="tm"${tint(ORGS[org] ? org : '')}>${logo(ORGS[org] ? org : '', t?.name)}<b>${esc(ORGS[org]?.short || t?.short || t?.name || 'TBD')}</b></span>`; };
  return `<div class="two-col mt16">
      <section><h2 class="h2">Form</h2><div class="form-pair">${teams.map(t => `<div>${who(t)}${formStrip(formOf(key(t)))}</div>`).join('')}</div></section>
      <section><h2 class="h2">Last meetings</h2>${meets.length ? `<div class="fixtures">${meets.map(fixture).join('')}</div>` : empty('First time they meet.')}</section>
    </div>`;
}

// any head-to-head match on file: score, maps if known, past meetings and both teams' form
async function plainMatch(k, headEl, bodyEl) {
  const all = await Matches.get();
  const m = all.find(x => !x.ffa && x.teams?.length === 2 && mKey(x) === k);
  if (!m) { headEl.innerHTML = `<div class="wrap page-head"><h1>Match</h1><p>This match isn't on file any more.</p></div>`; return; }
  if (m.vlr) { location.replace('/match?id=' + m.vlr); return; }
  const [a, b] = m.teams;
  const live = isLive(m);
  const side = (t, right) => {
    const org = t.org || orgByName(t.name);
    const bits = [logo(org, t.name, 'l'), `<span class="nm">${named(org, t.name)}</span>`];
    return `<div class="ms-team${right ? ' r' : ''}"${tint(org)}>${(right ? bits.reverse() : bits).join('')}</div>`;
  };
  document.title = `${a.name} vs ${b.name} · IGC HQ`;
  headEl.innerHTML = `<section class="slab mslab"><div class="ms-in">${side(a)}
    <div class="ms-mid"><div class="ms-score">${m.done || live ? `${esc(a.score || 0)}<span>:</span>${esc(b.score || 0)}` : 'vs'}</div>
      <div class="ms-state">${live ? '<span class="live-tag">Live</span>' : m.done ? 'Final' : `${day(m.time)}, ${clock(m.time)} IST`}</div></div>
    ${side(b, true)}</div>
    <div class="ms-facts facts">${gameTag(m.game)}<span>${eventLink(m)}</span>${m.stage ? `<span>${esc(m.stage)}</span>` : ''}${m.format ? `<span>${esc(m.format)}</span>` : ''}${m.done || live ? `<span>${day(m.time)}, ${clock(m.time)} IST</span>` : ''}</div></section>`;
  paint(headEl);
  const maps = (m.maps || []).length ? `<section class="map-sum"><div class="maps-list">${m.maps.map(mp => `<div><b>${esc(mp.map)}</b><span>${esc(mp.score.join(' - '))}</span></div>`).join('')}</div></section>` : '';
  bodyEl.innerHTML = maps + await before(m.teams, m.game, m.time, x => x === m);
  paint(bodyEl);
}

// VLR pages lag: a map that never started still lists at 0-0, the header score can sit at 0:0
// after the maps are done, and benched players show with empty stat lines
const mapDone = sc => Math.max(...sc) >= 13 && Math.abs(sc[0] - sc[1]) >= 2;
const statted = p => p && (p.r || p.acs || p.k);
function tidyVal(m) {
  const maps = (m.maps || []).map(mp => ({ ...mp, map: String(mp.map || '').replace(/\s+(-\s|\d).*$/, '').trim(), players: (mp.players || []).filter(statted) }))
    .filter(mp => mp.map && !/^tbd$/i.test(mp.map) && ((mp.score || []).some(x => +x) || mp.rounds?.some(r => r.win >= 0) || mp.players.length));
  const wins = [0, 1].map(k => maps.filter(mp => mapDone(mp.score.map(Number)) && +mp.score[k] > +mp.score[1 - k]).length);
  const bo = +(String(m.format || '').match(/bo(\d)/i) || [])[1] || 0;
  const teams = (m.teams || []).map((t, k) => ({ ...t, score: String(Math.max(+t.score || 0, wins[k])) }));
  const state = m.state !== 'final' && bo && Math.max(...wins) > bo / 2 ? 'final' : m.state;
  return { ...m, maps, teams, state, players: (m.players || []).filter(statted) };
}

async function matchPage() {
  const id = params.get('id') || '';
  const headEl = $('[data-m-head]'), bodyEl = $('[data-m-body]');
  if (params.get('k')) return plainMatch(params.get('k'), headEl, bodyEl);
  if (!/^\d+$/.test(id)) { headEl.innerHTML = `<div class="wrap page-head"><h1>Match</h1><p>No match picked.</p></div>`; return; }
  let cur = qp('map') || 'all', last = null;
  const pct = v => parseFloat(v) || 0;
  const teamSide = (t, right) => {
    const org = orgByName(t.name);
    const bits = [logo(org, t.name, 'l'), `<span class="nm">${named(org, t.name)}</span>`];
    return `<div class="ms-team${right ? ' r' : ''}"${tint(org)}>${(right ? bits.reverse() : bits).join('')}</div>`;
  };
  const table = (rows, tag) => `<div class="table-wrap"><table class="t ps"><thead><tr><th class="who">${tag}</th><th>Agent</th><th>R</th><th>ACS</th><th>K</th><th>D</th><th>A</th><th>KAST</th><th>ADR</th><th>HS%</th><th>FK</th><th>FD</th></tr></thead><tbody>
    ${rows.map(p => `<tr><td><a href="${pHref('valorant', p.name)}">${esc(p.name)}</a></td><td class="ag">${esc(p.agents.map(a => a[0].toUpperCase() + a.slice(1)).join(', '))}</td>
      <td class="n${pct(p.r) >= 1.1 ? ' hi' : ''}">${esc(p.r)}</td><td class="n">${esc(p.acs)}</td><td class="n">${esc(p.k)}</td><td class="n">${esc(p.d)}</td><td class="n">${esc(p.a)}</td>
      <td class="n">${esc(p.kast)}</td><td class="n">${esc(p.adr)}</td><td class="n">${esc(p.hs)}</td><td class="n">${esc(p.fk)}</td><td class="n">${esc(p.fd)}</td></tr>`).join('')}</tbody></table></div>`;
  const split = (players, m) => {
    const tags = [...new Set(players.map(p => p.team))];
    // the header already names both teams, so each table just carries the logo and tag
    return tags.map((tag, i) => `<section>${table(players.filter(p => p.team === tag), crestTag(m.teams[i], tag))}</section>`).join('');
  };
  const crestTag = (t, tag) => { const org = orgByName(t?.name); return `<span class="tm"${tint(org)}>${logo(org, t?.name)}<b>${esc(ORGS[org]?.short || tag || t?.name || '')}</b></span>`; };
  // before the match: both lineups under their side of the header, nothing more
  const lineups = m => {
    const all = m.players?.length ? m.players : (m.maps || []).flatMap(mp => mp.players || []);
    const tags = [...new Set(all.map(p => p.team))].slice(0, 2);
    if (!tags.length) return '';
    const side = (tag, i) => {
      const org = orgByName(m.teams[i]?.name);
      const ppl = [...new Set(all.filter(p => p.team === tag).map(p => p.name))].map(n => `<a href="${pHref('valorant', n)}">${esc(n)}</a>`);
      return `<div class="lu${i ? ' r' : ''}"${tint(org)}>${logo(org, m.teams[i]?.name)}${ppl.join('')}</div>`;
    };
    return `<section class="lineups">${side(tags[0], 0)}<span class="lu-mid">Lineups</span>${tags[1] ? side(tags[1], 1) : '<div></div>'}</section>`;
  };
  // round by round: one lane per team, the winner's lane gets the round, the icon says how
  const HOW = {
    elim: ['Elimination', '<circle cx="8" cy="8" r="4.3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.6 1.2 1.2 2.6 13.4 14.8 14.8 13.4zM13.4 1.2 14.8 2.6 2.6 14.8 1.2 13.4z"/>', 'fill'],
    defuse: ['Spike defused', '<path fill-rule="evenodd" d="M5.3 1 7 1 7.1 5.5 9 5.5 9 1 10.7 1 11.4 2.8 10.6 6.2 9.9 7.4 12.3 14.8 10.6 14.8 8.4 9.2 7.6 9.2 5.4 14.8 3.7 14.8 6.1 7.4 5.4 6.2 4.6 2.8zM8 6.6a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6z"/>', 'fill'],
    boom: ['Spike detonated', '<path d="M8 .6 9.7 5.6 12.6 3.4 11.9 8 15.2 6.6 13 11 15.4 15.4H11L9.4 11.8 8 15.4 6.6 11.8 5 15.4H.6L3 11 .8 6.6 4.1 8 3.4 3.4 6.3 5.6z"/>', 'fill'],
    time: ['Time ran out', '<path fill-rule="evenodd" d="M2 1.2h12L8.7 7.8H7.3zM5.3 3.1h5.4L8 6.4z"/><path d="M7.3 8.2h1.4L14 14.8H2z"/>', 'fill'],
  };
  const SWAP = '<svg class="line" viewBox="0 0 16 16" aria-hidden="true"><path d="M12.6 6A4.9 4.9 0 0 0 3.9 4.5M3.4 10a4.9 4.9 0 0 0 8.7 1.5M3.9 1.9v2.8h2.8M12.1 14.1v-2.8H9.3"/></svg>';
  const icon = how => HOW[how] ? `<svg class="${HOW[how][2]}" viewBox="0 0 16 16" aria-hidden="true">${HOW[how][1]}</svg>` : '';
  const rounds = (mp, m) => {
    if (!mp.rounds.length) return '';
    // sides swap after round 12 and after every overtime pair
    const swap = i => i === 12 || (i >= 24 && i % 2 === 0);
    const cells = k => mp.rounds.map((r, i) => {
      const won = r.win === k;
      const tip = won ? ` title="Round ${i + 1}: ${esc(HOW[r.how]?.[0] || 'Won')}${r.side ? r.side === 't' ? ' on attack' : ' on defence' : ''} (${esc(r.at)})"` : '';
      return `${swap(i) ? '<b class="sp"></b>' : ''}<i class="${won ? `w ${r.side || 't'}` : ''}"${tip}>${won ? icon(r.how) : ''}</i>`;
    }).join('');
    const tags = [...new Set(mp.players.map(p => p.team))];
    const who = k => { const t = m.teams[k] || {}; const org = orgByName(t.name); return `<span class="rl-team" title="${esc(t.name)}">${logo(org, t.name)}<b>${esc(tags[k] || ORGS[org]?.short || t.name)}</b></span>`; };
    const used = [...new Set(mp.rounds.map(r => r.how).filter(h => HOW[h]))];
    return `<div class="rlanes">
      <div class="rl">${who(0)}<div class="rl-row">${cells(0)}</div></div>
      <div class="rl">${who(1)}<div class="rl-row">${cells(1)}</div></div>
      <div class="rl nums"><span class="rl-team"></span><div class="rl-row">${mp.rounds.map((_, i) => `${swap(i) ? `<b class="sp">${SWAP}</b>` : ''}<i>${i + 1}</i>`).join('')}</div></div>
    </div>
    <div class="rl-key">${used.map(h => `<span>${icon(h)}${esc(HOW[h][0])}</span>`).join('')}<span><i class="sw t"></i>Attack</span><span><i class="sw ct"></i>Defence</span></div>`;
  };
  const draw = async m => {
    const [a, b] = m.teams;
    const live = m.state === 'live';
    document.title = `${a?.name || 'TBD'} vs ${b?.name || 'TBD'} · IGC HQ`;
    headEl.innerHTML = `<section class="slab mslab"><div class="ms-in">
      ${teamSide(a || { name: 'TBD' })}
      <div class="ms-mid"><div class="ms-score">${m.state === 'upcoming' ? 'vs' : `${esc(a?.score || 0)}<span>:</span>${esc(b?.score || 0)}`}</div>
        <div class="ms-state">${live ? '<span class="live-tag">Live</span>' : m.state === 'final' ? 'Final' : `${day(m.time)}, ${clock(m.time)} IST<span class="cd" data-at="${m.time}">${until(m.time)}</span>`}</div></div>
      ${teamSide(b || { name: 'TBD' }, true)}</div>
      <div class="ms-facts facts"><span>${esc(m.event)}</span>${m.stage ? `<span>${esc(m.stage)}</span>` : ''}${m.format ? `<span>${esc(m.format)}</span>` : ''}${m.state !== 'upcoming' ? `<span>${day(m.time)}, ${clock(m.time)} IST</span>` : ''}${m.patch ? `<span>${esc(m.patch)}</span>` : ''}</div>
      ${m.veto ? `<p class="ms-veto">${esc(m.veto)}</p>` : ''}</section>`;
    paint(headEl);
    const maps = m.state === 'upcoming' ? [] : m.maps;
    if (!maps.length) {
      const lu = lineups(m);
      const ctx = m.teams?.length === 2 ? await before(m.teams, 'valorant', m.time, x => String(x.vlr) === id) : '';
      bodyEl.innerHTML = lu + (live ? empty('Stats show up once the first map starts.') : lu || ctx ? '' : empty('Stats show up once the match is played.')) + ctx;
      paint(bodyEl);
      return;
    }
    const list = [['all', 'All maps'], ...maps.map(mp => [String(mp.id), `${mp.map} ${mp.score.join('-')}`])];
    if (!list.some(t => t[0] === cur)) cur = 'all';
    const show = () => {
      const mp = maps.find(x => String(x.id) === cur);
      const body = mp
        ? `<section class="map-sum"><div class="map-line facts"><span><b>${esc(mp.map)}</b></span><span>${esc(mp.score.join(' - '))}</span>${mp.length ? `<span>${esc(mp.length)}</span>` : ''}${mp.picked ? `<span>${esc((m.teams[mp.picked - 1] || {}).name || '')} pick</span>` : '<span>Decider</span>'}</div>${rounds(mp, m)}</section>${split(mp.players, m)}`
        : split(m.players, m);
      $('[data-m-maps]').innerHTML = body;
      paint($('[data-m-maps]'));
      $$('.map-tabs button').forEach(x => x.classList.toggle('on', x.dataset.map === cur));
    };
    bodyEl.innerHTML = `<div class="tabs map-tabs">${list.map(([k, n]) => `<button type="button" data-map="${k}">${esc(n)}</button>`).join('')}</div><div data-m-maps></div>`;
    $('.map-tabs').addEventListener('click', e => { const x = e.target.closest('[data-map]'); if (!x) return; cur = x.dataset.map; setParam('map', cur === 'all' ? '' : cur); smooth(show)(); });
    show();
  };
  const pull = async () => {
    const m = await fetch('/api/valo/match/' + id + '?v=2').then(r => r.ok ? r.json() : null).catch(() => null);
    if (!m || m.error) { if (!last) headEl.innerHTML = `<div class="wrap page-head"><h1>Match</h1><p>VLR isn't answering right now, try again in a bit.</p></div>`; return; }
    last = tidyVal(m);
    await draw(last);
  };
  await pull();
  if (last?.state !== 'final') every(last?.state === 'live' ? 15000 : 60000, pull);
}

// the tapped team's logo flies into its page header
document.addEventListener('click', e => {
  const a = e.target.closest('a.crest, .cmp-names > a');
  const l = a && $('.logo', a);
  if (l) l.style.viewTransitionName = 'org-logo';
});
addEventListener('pageshow', () => $$('.logo').forEach(l => { if (l.style.viewTransitionName) l.style.viewTransitionName = ''; }));
const header = $('.top');
if (header) addEventListener('scroll', () => header.classList.toggle('scrolled', scrollY > 8), { passive: true });

(async () => {
  const [titles, orgs, ts] = await Promise.all([load('titles'), load('orgs'), load('tournaments')]);
  GAMES = Object.fromEntries(titles.map(t => [t.id, t.name]));
  ORGS = Object.fromEntries(orgs.map(o => [o.slug, o]));
  TIDS = new Set(ts.map(t => t.id));
  wire();
  // a whole match row opens it; links inside the row still work on their own
  const open = e => {
    const row = e.target.closest('[data-href]');
    if (!row || e.target.closest('a, button, input, select')) return;
    if (e.type === 'keydown' && e.key !== 'Enter') return;
    if (e.ctrlKey || e.metaKey || e.button === 1) { window.open(row.dataset.href, '_blank'); return; }
    location.href = row.dataset.href;
  };
  document.addEventListener('click', open);
  document.addEventListener('keydown', open);
  const run = { international: intlPage, index: home, matches: matchesPage, tournaments: tournamentsPage, tournament: tournamentPage,
    orgs: orgsPage, org: orgPage, players: playersPage, player: playerPage, match: matchPage, transfers: transfersPage, stats: statsPage, compare: comparePage }[page];
  // the loader shows only if this takes a while (css waits before showing it)
  try { if (run) await run(); } finally { document.body.classList.remove('loading'); }
})();
