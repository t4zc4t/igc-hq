// every page reads the same json files and draws from them
import { hbar, stacked, diverging, PALETTE, wire, size, pager } from './charts.js?v=3aa01409';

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
// one short tag per team everywhere: the org's own tag, else the tag the match feeds use most for it
let TAGS = {};
const learnTags = list => {
  const n = {};
  for (const m of list) for (const t of m.teams || []) {
    const s = String(t.short || '').trim();
    if (t.org && s && s.length <= 6 && s !== t.name) ((n[t.org] ??= {})[s] = (n[t.org][s] || 0) + 1);
  }
  TAGS = Object.fromEntries(Object.entries(n).map(([o, c]) => [o, Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]]));
};
const tagOf = t => {
  if (t.org && ORGS[t.org]) return ORGS[t.org].short || TAGS[t.org] || t.short || bare(ORGS[t.org].name);
  if (t.short && t.short.length <= 6) return t.short;
  const w = String(t.name || '').split(/\s+/).filter(x => !FILLER.has(x.toLowerCase()));
  return bare(w.join(' ') || t.name);
};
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
// the live feed answers on the site's own address, so no outside host shows up in the page
const FEED = location.origin + '/live';
const Matches = (() => {
  let base = null, win = null, list = null, sig = '', ws = null, tries = 0, poll = null, started = false;
  const subs = new Set();
  const stamp = l => l.length + ':' + l.reduce((a, m) => a + (m.done ? 1 : 0) + (+(m.teams?.[0]?.score) || 0) + (+(m.teams?.[1]?.score) || 0) + (m.live ? 7 : 0) + (m.games || 0), 0) + ':' + (l.at(-1)?.time || 0);
  // a team the site no longer follows keeps its name but loses its org, so its matches drop off the boards
  const known = l => l.map(m => m.teams?.some(t => t.org && !ORGS[t.org]) ? { ...m, teams: m.teams.map(t => t.org && !ORGS[t.org] ? { ...t, org: '' } : t) } : m);
  const join = () => known(collapse(win ? [...base.filter(m => m.time < win.from || m.time > win.to), ...win.rows] : base));
  function set(next, tell) {
    const s2 = stamp(next);
    const changed = s2 !== sig;
    list = next; sig = s2;
    learnTags(next);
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
  let first = null, wantAll = false;
  return {
    get(full) {
      if (full && !wantAll) { wantAll = true; first = null; }
      return first ??= (async () => { base = await load(wantAll ? 'matches' : 'matches-recent') || []; if (!base.length && !wantAll) base = await load('matches') || []; return pull(false); })();
    },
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

const TIERS = { 1: 'S-tier', 2: 'A-tier', 3: 'B-tier', 4: 'C-tier', 5: 'Qualifier' };
// finishes as [org, game, month, place, tier, usd] rows, filtered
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
every(30000, () => $$('.cd[data-at], .spot-k [data-at]').forEach(el => { el.textContent = until(+el.dataset.at); }));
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
    const bits = [logo(t.org, t.name), `<span class="${m.done ? (t.won ? 'won' : 'lost') : ''}" title="${esc(bare(t.org && ORGS[t.org] ? ORGS[t.org].name : t.name))}">${named(t.org, tagOf(t))}</span>`];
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
  let at = Math.min(+(el.dataset.pg || 0), pages - 1);
  const draw = () => {
    const rows = list.slice(at * per, (at + 1) * per);
    const bar = pages > 1 ? `<div class="pager" data-bpg><button type="button" data-bstep="-1" aria-label="Previous"${at ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button><span class="pg-at">${at * per + 1}–${Math.min(list.length, (at + 1) * per)}</span><span class="pg-of">of ${list.length}</span><button type="button" data-bstep="1" aria-label="Next"${at < pages - 1 ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button></div>` : '';
    mountBoard(el, (rows.length ? board(rows, { byDay, inside }) : `<p class="empty">${esc(none)}</p>`) + bar);
    el.dataset.pg = at;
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
  let at = Math.min(+(el.dataset.pg || 0), pages - 1);
  const draw = () => {
    const bar = pages > 1 ? `<div class="pager" data-bpg><button type="button" data-bstep="-1" aria-label="Previous"${at ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button><span class="pg-at">${at * per + 1}–${Math.min(rows.length, (at + 1) * per)}</span><span class="pg-of">of ${rows.length}</span><button type="button" data-bstep="1" aria-label="Next"${at < pages - 1 ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button></div>` : '';
    el.innerHTML = (rows.length ? rows.slice(at * per, (at + 1) * per).join('') : empty(none)) + bar;
    el.dataset.pg = at;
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

// one title choice for the whole site: picked on any page, every other page opens on it
const prefG = () => params.has('g') ? params.get('g') || '' : (() => { try { return localStorage.getItem('igc-g') || ''; } catch { return ''; } })();
function keepG(g) {
  try { g ? localStorage.setItem('igc-g', g) : localStorage.removeItem('igc-g'); } catch { /* private mode */ }
  tpLabel(g);
}
// pages that can redraw for another title in place register here; the rest reload
let G_ON = null;
function setG(g) {
  keepG(g);
  setParam('g', g);
  if (G_ON) smooth(G_ON)(); else location.reload();
}
// the header picker is the only title filter; a page asks it for the current title
function gameChips(ids, onChange) {
  G_ON = onChange;
  return () => prefG();
}
const TCOL = id => PALETTE[Object.keys(GAMES).indexOf(id) % PALETTE.length];
function tpLabel(g) {
  const box = $('[data-tp]');
  if (!box) return;
  $('.tp-dot', box).dataset.c = g ? TCOL(g) : 'var(--gold)';
  $('.tp-dot', box).classList.toggle('all', !g);
  $('.tp-n', box).textContent = g ? GAMES[g] || g : 'All titles';
  $$('.tp-o', box).forEach(o => o.setAttribute('aria-selected', o.dataset.g === g));
  paint(box);
}
function titlePicker(titles, orgs, ts) {
  const box = $('[data-tp]');
  if (!box) return;
  const btn = $('.tp-btn', box), menu = $('.tp-menu', box);
  // what each title has right now: Indian teams on it and whether something is live
  const teams = id => orgs.filter(o => o.active && o.games.includes(id)).length;
  const live = new Set(topLevel(ts).filter(t => t.state === 'ongoing' && t.orgs?.length).map(t => t.game));
  const opt = (id, name, note) => `<button type="button" role="option" class="tp-o${id ? '' : ' all'}" data-g="${id}"><span class="tp-dot${id ? '' : ' all'}" data-c="${id ? TCOL(id) : 'var(--gold)'}"></span><span class="tp-on">${esc(name)}</span><span class="tp-x">${live.has(id) || (!id && live.size) ? '<i class="tp-live"></i>' : ''}${esc(note)}</span></button>`;
  const list = titles.filter(t => teams(t.id)).sort((a, b) => teams(b.id) - teams(a.id));
  menu.innerHTML = `<p class="tp-h">Show the site for</p>${opt('', 'All titles', `${list.length} titles`)}<div class="tp-grid">${list.map(t => opt(t.id, t.name, `${teams(t.id)} teams`)).join('')}</div>`;
  // a title in the link wins and is remembered for the next page too
  if (params.has('g')) keepG(prefG()); else tpLabel(prefG());
  const open = on => { menu.hidden = !on; btn.setAttribute('aria-expanded', on); box.classList.toggle('open', on); if (on) ($('[aria-selected="true"]', menu) || $('.tp-o', menu)).focus(); };
  btn.addEventListener('click', () => open(menu.hidden));
  menu.addEventListener('click', e => { const o = e.target.closest('.tp-o'); if (!o) return; open(false); btn.focus(); if (o.dataset.g !== prefG()) setG(o.dataset.g); });
  document.addEventListener('click', e => { if (!box.contains(e.target)) open(false); });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !menu.hidden) { open(false); btn.focus(); return; }
    if (menu.hidden || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const all = $$('.tp-o', menu), i = all.indexOf(document.activeElement);
    const step = { ArrowDown: 2, ArrowUp: -2, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    all[Math.min(all.length - 1, Math.max(0, i < 0 ? 0 : i === 0 && step > 0 ? 1 : i + step))].focus();
  });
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
  const card = g => `<div class="fx">${side(g[0])}${side(g[1])}</div>`;
  const paths = s.paths && s.paths.length === s.games.length && s.paths.every(Boolean) ? s.paths : null;
  // a match list or an older copy without the tree: a plain grid
  if (!paths) return `<div class="bracket">${s.games.map(card).join('')}</div>`;
  const rows = s.games.map((g, i) => ({ g, p: paths[i].split('.') }));
  const depthOf = list => Math.max(0, ...list.map(r => r.p.length));
  const under = pre => rows.filter(r => r.p.slice(0, pre.length).join('.') === pre.join('.'));
  const up = under(['0', '0']), low = under(['0', '1']), root = rows.filter(r => r.p.length === 1);
  const heads = s.heads || [];
  // double elimination: the lower half runs longer than the upper half
  const double = root.length === 1 && up.length && low.length && depthOf(low) > depthOf(up);
  // columns from the earliest round on the left to the last on the right, games in tree order
  const cols = (list, base) => {
    const deep = depthOf(list);
    return Array.from({ length: deep - base + 1 }, (_, i) => list.filter(r => r.p.length === deep - i).sort((a, b) => a.p.join('.').localeCompare(b.p.join('.'), 'en', { numeric: true })));
  };
  const grid = (columns, names) => `<div class="brk" data-n="${columns.length}">${columns.map((c, i) => `<div class="brk-col"><div class="brk-h">${esc(names[i] || '')}</div><div class="brk-games">${c.map(r => card(r.g)).join('')}</div></div>`).join('')}</div>`;
  if (double) {
    const u = cols(up, 2), l = cols(low, 2);
    // the upper bracket heading already says where we are, so its columns drop the UB tag
    const uNames = u.map((_, i) => (heads[i] || '').replace(/^(UB|Upper Bracket|Upper)\s+/i, '') || (i === u.length - 1 ? 'Final' : i === u.length - 2 ? 'Semifinals' : `Round ${i + 1}`));
    const lNames = l.map((_, i) => i === l.length - 1 ? 'Lower final' : `Lower round ${i + 1}`);
    const gf = 'Grand final';
    return `<div class="brk-wrap"><h3 class="brk-t">Upper bracket</h3>${grid([...u, root], [...uNames, gf])}<h3 class="brk-t">Lower bracket</h3>${grid(l, lNames)}</div>`;
  }
  // a second game at the root is the third place match: it sits under the final, not beside it
  const third = root.slice(1);
  const all = cols(rows.filter(r => !third.includes(r)), 1);
  const names = all.map((_, i) => heads[i] || (i === all.length - 1 ? 'Final' : i === all.length - 2 ? 'Semifinals' : `Round ${i + 1}`));
  const under3 = third.length ? grid(all.map((_, i) => i === all.length - 1 ? third : []), all.map((_, i) => i === all.length - 1 ? 'Third place' : '')).replace('class="brk"', 'class="brk brk-more"') : '';
  return `<div class="brk-wrap">${grid(all, names)}${under3}</div>`;
}
const sectionHtml = (s, limit, game) => s.kind === 'br' ? brHtml(s, limit, game) : s.kind === 'bracket' ? bracketHtml(s) : tableHtml(s, limit);
const panel = (s, game) => `<section class="panel"><h2>${esc(s.title || 'Table')}</h2>${sectionHtml(s, 0, game)}</section>`;


// ----- official rankings -----
// only what the publisher puts out: Krafton India Esports (BGMI), VLR (Valorant), Valve (CS2)
const RANKED = ['bgmi', 'valorant', 'cs2'];
const SRC = { bgmi: 'Krafton India Esports', valorant: 'VLR.gg', cs2: 'Valve' };
const num = v => Math.round(Number(v || 0)).toLocaleString('en-IN');
const teamName = t => t.org && ORGS[t.org] ? ORGS[t.org].name : t.name;
// a team row: India position, crest and name, the source's own number and one short fact
function rankTeam(g, t, i) {
  const href = t.org ? orgHref(t.org) : '';
  const extra = g === 'bgmi' ? `${t.wwcd} WWCD` : g === 'valorant' ? `#${t.rank} APAC, ${esc(t.record)}` : `#${t.rank} Asia`;
  return `<${href ? `a href="${href}"` : 'div'} class="rrow"${tint(t.org)}><span class="rk ${i < 3 ? 'p' + (i + 1) : ''}">${i + 1}</span><span class="tm">${logo(t.org, t.name)}<span>${esc(bare(teamName(t)))}</span></span><b>${num(t.pts)}</b><em>${extra}</em></${href ? 'a' : 'div'}>`;
}
// a ranked player's page: Krafton's name carries sponsor tags, so BGMI links go by the roster id matched to it
const plink = (g, p) => { const pid = g === 'bgmi' ? p.id : p.name; return pid ? ` href="${pHref(g, pid)}"` : ''; };
function rankPlayer(g, p) {
  const team = p.org && ORGS[p.org] ? ORGS[p.org].short || ORGS[p.org].name : p.team;
  const val = g === 'valorant' ? p.r.toFixed(2) : num(p.pts);
  const extra = g === 'valorant' ? `${p.acs} ACS, ${p.maps} maps` : `${p.finishes} finishes`;
  return `<a class="rrow" ${plink(g, p)}${tint(p.org)}><span class="rk ${p.rank <= 3 ? 'p' + p.rank : ''}">${p.rank}</span><span class="tm">${logo(p.org, team)}<span>${esc(p.name)}<i>${esc(bare(team || 'No team'))}</i></span></span><b>${val}</b><em>${extra}</em></a>`;
}
const rankIndia = (rk, g) => (rk?.[g]?.teams || []).slice().sort((a, b) => a.rank - b.rank);

// ----- pages -----

async function home() {
  const [saved, moves, ts, orgs, vev, rk] = await Promise.all([Matches.get(), load('transfers'), load('tournaments'), load('org-index'), get('/data/vlr-events.json'), get(LIVE + 'rankings.json').then(d => d || get('/data/rankings.json'))]);
  // the title picked anywhere on the site narrows the whole page
  const g = GAMES[prefG()] ? prefG() : '';
  const mine = m => !g || m.game === g;
  const live = topLevel(ts).filter(t => t.state === 'ongoing' && mine(t)).sort((a, b) => (b.orgs?.length || 0) - (a.orgs?.length || 0));
  const week = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const recentMoves = moves.filter(t => mine(t));
  const rowsOf = all => {
    const matches = tagEvents(all, ts).filter(mine);
    const next = matches.filter(m => !over(m) && m.time < now() + 10 * 86400);

    // events with Indian teams that run without a match schedule (battle royale points tables) still get a live row
    const placed = new Set(matches.map(m => m.tid).filter(Boolean));
    const running = live.filter(t => t.orgs?.length && ![...placed].some(i => inEvent(i, t)))
      .map(t => ({ ffa: true, tid: t.id, event: t.name || t.full, game: t.game, stage: '', games: 0, done: false, allDay: true, time: Math.floor(now() / 3600) * 3600 }));
    const soon = (vev || []).filter(() => mine({ game: 'valorant' })).filter(e => e.start && e.start > now() - 3600 && e.start < now() + 7 * 86400).filter(e => {
      const os = e.teams.map(orgByName).filter(Boolean);
      return !matches.some(m => m.game === 'valorant' && Math.abs(m.time - e.start) < 8 * 86400 && m.teams?.some(t => os.includes(t.org)));
    }).map(e => {
      const t = ts.find(t => t.game === 'valorant' && vkey(t.full || t.name).startsWith(vkey(e.name)));
      return { ffa: true, tid: t?.id, event: t?.name || e.name, game: 'valorant', stage: e.teams.map(n => ORGS[orgByName(n)]?.short || n).join(', '), games: 0, done: false, time: e.start };
    });
    // results from the last day and a half, more of them when little is coming up so the card stays full
    // never older than a week, so the card doesn't open on results from weeks ago
    const past = matches.filter(over).filter(m => m.time > now() - 7 * 86400), ahead = next.length + running.length + soon.length;
    const keep = Math.max(Math.min(4, past.filter(m => m.time > now() - 36 * 3600).length), 7 - ahead);
    const recent = keep > 0 ? past.slice(-keep) : [];
    return { matches, rows: [...recent, ...next, ...running, ...soon].sort((a, b) => a.time - b.time) };
  };
  // the running event with a table to show, else the biggest one with its teams
  // every running event with a scored table gets a tab in one card; with none, the biggest event shows its teams
  const docs = await Promise.all(live.slice(0, 8).map(t => get('/data/t/' + t.id + '.json')));
  const tables = live.slice(0, 8).map((t, i) => ({ t, st: docs[i] && featureStanding(docs[i]) })).filter(x => x.st && scored(x.st));
  const featured = tables.length ? tables.map(x => x.t) : live.slice(0, 1);
  const top = featured[0];
  const nextUp = topLevel(ts).filter(t => t.state === 'upcoming' && mine(t)).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  let spotEv = null;
  // the spotlight: a live match first, else the next one with its countdown
  const spot = ({ matches }) => {
    const pair = matches.filter(m => !m.ffa && m.teams?.length === 2);
    const m = pair.find(isLive) || pair.filter(x => !over(x)).sort((a, b) => a.time - b.time)[0];
    // the featured event has its own card, so the spotlight takes another one, live or next
    const ev = live.find(t => !featured.includes(t) && t.orgs?.length) || nextUp.find(t => t.orgs?.length);
    spotEv = !m && ev;
    if (!m && !ev) return `<div class="spot-in"><p class="spot-k">IGC HQ</p><h1 class="spot-h">Indian esports in one place</h1></div>`;
    if (!m) return `<a class="spot-in" href="${tHref(ev.id)}"><p class="spot-k">${ev.state === 'ongoing' ? '<span class="live-tag">Live</span>' : `Starts ${esc(isoDay(ev.start))}`} ${esc(GAMES[ev.game])}</p><h1 class="spot-h">${esc(ev.name || ev.full)}</h1><div class="crowd">${(ev.orgs || []).slice(0, 12).map(s => logo(s, '', 'm')).join('')}</div></a>`;
    const side = t => `<div class="spot-t"${tint(t.org)}>${logo(t.org, t.name, 'xl')}<span>${esc(bare(t.org && ORGS[t.org] ? ORGS[t.org].name : t.name))}</span></div>`;
    const go = mHref(m);
    return `<${go ? `a href="${go}"` : 'div'} class="spot-in">
      <p class="spot-k">${isLive(m) ? '<span class="live-tag">Live</span>' : `<span data-at="${m.time}">${until(m.time)}</span>`} ${esc(GAMES[m.game] || m.game)}, ${esc(evShort(m.event))}</p>
      <div class="spot-vs">${side(m.teams[0])}<div class="spot-sc">${isLive(m) || m.done ? `<b>${esc(m.teams[0].score)}</b><i>:</i><b>${esc(m.teams[1].score)}</b>` : `<em>${clock(m.time)}</em><small>${day(m.time)}</small>`}</div>${side(m.teams[1])}</div></${go ? 'a' : 'div'}>`;
  };
  const tiles = ({ matches }) => {
    const today = dayKey(now());
    const n = { live: matches.filter(isLive).length, today: matches.filter(m => dayKey(m.time) === today).length, ev: live.length, mv: recentMoves.filter(t => t.date >= week).length };
    const tile = (v, l, href) => `<a class="itile" href="${href}"><b>${v}</b><span>${esc(l)}</span></a>`;
    return tile(n.live, 'Live matches', '/matches' + (g ? '?g=' + g : '')) + tile(n.today, 'Matches today', '/matches' + (g ? '?g=' + g : '')) + tile(n.ev, 'Events running', '/tournaments' + (g ? '?g=' + g : '')) + tile(n.mv, 'Transfers this week', '/transfers' + (g ? '?g=' + g : ''));
  };
  const draw = all => {
    const d = rowsOf(all);
    $('[data-spot]').innerHTML = spot(d);
    $('[data-tiles]').innerHTML = tiles(d);
    pagedBoard($('[data-board]'), d.rows, { per: 6, byDay: true, empty: 'Nothing on right now.' });
    // too little on the board: the rankings card takes the row on its own
    const thin = d.rows.length < 4, row = $('[data-board]').closest('.two-col');
    row.classList.toggle('solo', thin);
    $('[data-board]').closest('.chart, .card').classList.toggle('gone', thin);
    paint($('.hh'));
  };
  draw(saved);
  Matches.watch(draw);

  // official rankings beside the board, a tab per ranked title
  const rankEl = $('[data-hrank]');
  const lists = RANKED.filter(x => (!g || x === g) && rankIndia(rk, x).some(t => t.org));
  if (lists.length) {
    rankEl.innerHTML = `<h2>Rankings</h2><div class="gtabs" role="tablist">${lists.map((x, i) => `<button type="button" role="tab" data-tab="${i}" class="${i ? '' : 'on'}" >${esc(SHORT[x] || GAMES[x])}</button>`).join('')}</div>
      <div class="gpanes">${lists.map((x, i) => `<div class="gpane${i ? ' hide' : ''}"><div class="rlist fill">${rankIndia(rk, x).slice(0, 12).map((t, j) => rankTeam(x, t, j)).join('')}</div><a class="more" href="/rankings?g=${x}">Full ranking</a></div>`).join('')}</div>`;
  } else {
    // no official list for this title: its prize money leaders over the last 12 months instead
    const fins = finsOf((await get('/data/ratings.json'))?.fin, { g, since: monthsBack(12) }).filter(f => ORGS[f[0]]);
    const top = Object.entries(sumBy(fins, f => f[5])).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 14);
    rankEl.innerHTML = `<h2>Prize money</h2><p class="note">Last 12 months, no official ranking</p><div class="rlist fill">${top.map(([o, v], i) => `<a class="rrow" href="${orgHref(o)}"${tint(o)}><span class="rk ${i < 3 ? 'p' + (i + 1) : ''}">${i + 1}</span><span class="tm">${logo(o, '')}<span>${esc(ORGS[o].name)}</span></span><b>${money(Math.round(v))}</b><em></em></a>`).join('') || empty('No prize money yet.')}</div>`;
  }
  paint(rankEl);

  const feat = $('[data-feature]');
  const facts = t => `<div class="facts">${gameTag(t.game)}<span>${esc(isoDay(t.start))} to ${esc(isoDay(t.end))}</span>${+t.prize ? `<span><b>${money(+t.prize)}</b></span>` : ''}<span>${t.orgs?.length || 0} Indian teams</span></div>`;
  if (tables.length > 1) {
    feat.classList.add('tabbed');
    feat.innerHTML = `<h2>Live standings</h2><div class="gtabs" role="tablist">${tables.map(({ t }, i) => `<button type="button" role="tab" data-tab="${i}" class="${i ? '' : 'on'}" title="${esc(t.full || t.name)}">${esc(evShort(t.name || t.full))}</button>`).join('')}</div>
      <div class="gpanes">${tables.map(({ t, st }, i) => `<div class="gpane${i ? ' hide' : ''}">${facts(t)}<div class="f-body">${sectionHtml(st, 7, t.game)}</div><a class="more" href="${tHref(t.id)}">Full standings</a></div>`).join('')}</div>`;
    // the tabs turn by themselves until the visitor picks one or points at the card
    let held = false;
    feat.addEventListener('pointerenter', () => { held = true; });
    feat.addEventListener('pointerleave', () => { held = false; });
    feat.addEventListener('focusin', () => { held = true; });
    feat.addEventListener('click', e => { if (e.isTrusted && e.target.closest('[data-tab]')) clearInterval(turn); });
    const turn = setInterval(() => {
      if (held || document.hidden) return;
      const tabs = $$('[data-tab]', feat), on = tabs.findIndex(b => b.classList.contains('on'));
      tabs[(on + 1) % tabs.length]?.click();
    }, 9000);
  } else if (top) {
    const st = tables[0]?.st;
    const body = st ? sectionHtml(st, 7, top.game)
      : `<div class="f-teams">${(top.orgs || []).slice(0, 12).map(o => `<a href="${orgHref(o)}"${tint(o)} title="${esc(ORGS[o]?.name || o)}">${logo(o, '', 'm')}<span>${esc(ORGS[o]?.short || TAGS[o] || ORGS[o]?.name || o)}</span></a>`).join('')}</div><div class="board f-games" data-fgames></div>`;
    feat.innerHTML = `<h2><a href="${tHref(top.id)}">${esc(top.name || top.full)}</a></h2>${facts(top).replace('</div>', '<span class="live-tag">Live</span></div>')}
      <div class="f-body">${body}</div><a class="more" href="${tHref(top.id)}">${st ? 'Full standings' : 'Event page'}</a>`;
    // no table yet: the event's own matches fill the card under its teams
    const fg = $('[data-fgames]', feat);
    if (fg) {
      const eg = tagEvents(Matches.cur(), ts).filter(m => m.tid && inEvent(m.tid, top) && !m.ffa);
      if (eg.length) pagedBoard(fg, [...eg.filter(m => !over(m)), ...eg.filter(over).reverse()], { per: 4, inside: true });
      else fg.remove();
    }
  } else feat.innerHTML = `<h2>Events</h2>${empty('Nothing running right now.')}`;
  paint(feat);
  const fresh = recentMoves.filter(t => t.date >= week);
  fill('moves', (fresh.length >= 5 ? fresh : recentMoves).slice(0, 5).map(moveRow).join('') || empty('No transfers yet.'));
  // the featured event has its own card above, so this grid carries the others and what's next
  const evs = [...live, ...nextUp].filter(t => !featured.includes(t) && t !== spotEv);
  pagedList($('[data-list="t-now"]'), evs.map(t => evRow(t)), 3, 'Nothing running.');
  // nothing else running: the events card drops out and the teams take the whole row
  const evCard = $('[data-list="t-now"]').closest('.chart'), orgEl = $('[data-list="orgs"]');
  evCard.classList.toggle('gone', !evs.length);
  evCard.closest('.two-col').classList.toggle('solo', !evs.length);
  orgEl.classList.toggle('half', !!evs.length);
  // teams of the chosen title, in official order where there is one
  const order = g && RANKED.includes(g) ? rankIndia(rk, g).map(t => t.org).filter(Boolean) : RANKED.flatMap(x => rankIndia(rk, x).map(t => t.org)).filter(Boolean);
  const rankOf = s => { const i = order.indexOf(s); return i < 0 ? 999 : i; };
  fill('orgs', orgs.filter(o => o.active && (!g || o.games.includes(g))).sort((a, b) => rankOf(a.slug) - rankOf(b.slug)).slice(0, evs.length ? 9 : 12).map(crest).join(''));
  fitRows($('[data-list="orgs"]'));
}

async function matchesPage() {
  const ts = await load('tournaments');
  let all = tagEvents(await Matches.get(true), ts);
  // what's next and what just happened on one page, so a quiet title still has its results to show
  const draw = () => {
    const g = game(), list = all.filter(m => !g || m.game === g);
    const next = list.filter(m => !over(m)), done = list.filter(over).reverse();
    const at = q => { const el = $(`[data-list="${q}"]`); if (el._key !== g) { el._key = g; el.dataset.pg = 0; el.style.minHeight = ''; } return el; };
    $('[data-next]').classList.toggle('gone', !next.length);
    pagedBoard(at('matches'), next, { per: 10, empty: 'Nothing coming up.' });
    pagedBoard(at('results'), done, { per: next.length ? 10 : 14, empty: 'No results yet.' });
  };
  const game = gameChips(used(all), draw);
  draw();
  Matches.watch(l => { all = tagEvents(l, ts); draw(); });
}

async function tournamentsPage() {
  const [ts, events] = await Promise.all([load('tournaments'), load('events')]);
  // running, coming up and finished all on one page, so a quiet title still fills it
  const draw = () => {
    const g = game();
    const mine = topLevel(ts).filter(t => !g || t.game === g);
    const by = st => mine.filter(t => t.state === st);
    const run = by('ongoing').sort((a, b) => (b.orgs?.length || 0) - (a.orgs?.length || 0));
    const up = by('upcoming').sort((a, b) => (a.start || '').localeCompare(b.start || ''));
    const done = by('completed').sort((a, b) => (b.end || '').localeCompare(a.end || ''));
    const at = q => { const el = $(`[data-list="${q}"]`); if (el._key !== g) { el.dataset.pg = 0; el.style.minHeight = ''; el._key = g; } return el; };
    $('[data-run]').classList.toggle('gone', !run.length);
    pagedList(at('tournaments'), run.map(t => evRow(t)), 4);
    const pair = $('[data-pair]');
    pair.classList.toggle('solo', !up.length || !done.length);
    $('[data-list="t-up"]').closest('.chart').classList.toggle('gone', !up.length && done.length > 0);
    $('[data-list="t-done"]').closest('.chart').classList.toggle('gone', !done.length);
    pagedList(at('t-up'), up.map(t => evRow(t)), 5, 'Nothing announced yet.');
    pagedList(at('t-done'), done.map(t => evRow(t)), 5, 'Nothing finished yet.');
    const copied = new Set(ts.flatMap(t => [t.full, t.name]));
    const order = { ongoing: 0, upcoming: 1, completed: 2 };
    const more = events.filter(e => (!g || e.game === g) && !copied.has(e.name))
      .sort((a, b) => (order[a.state] ?? 3) - (order[b.state] ?? 3) || (b.india - a.india) || (a.start || '').localeCompare(b.start || ''));
    pagedList(at('events'), more.map(e => evRow(e, false)), 8, 'No other events.');
  };
  const game = gameChips(used([...ts, ...events]), draw);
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
  await Matches.get(meta.state === 'completed');
  const games = () => tagEvents(Matches.cur(), ts).filter(m => m.tid && inEvent(m.tid, meta) && !m.ffa);
  let mine = games();
  // the copied bracket lags behind; fill its scores from the feed when the same pair has played
  const scoreBracket = s => ({ ...s, games: s.games.map(g => {
    const m = mine.find(m => m.done || isLive(m) ? [0, 1].every(i => m.teams.some(t => sameTeam(t, { name: g[i].team, org: g[i].org }))) : false);
    if (!m || (g[0].score && g[1].score)) return g;
    return g.map(p => { const t = m.teams.find(t => sameTeam(t, { name: p.team, org: p.org })); return { ...p, score: t?.score ?? p.score, won: m.done ? !!t?.won : false }; });
  }) });
  // the same event on VLR, for Valorant: its player stats come from there
  const words = n => new Set(String(n || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !['vct', 'the', 'qualifier', 'qualifiers', 'playoffs', 'open', 'swiss', 'stage', 'main', 'event'].includes(w)));
  const alike = (a, b) => { const x = words(a), y = words(b); const n = [...x].filter(w => y.has(w)).length; return Math.min(x.size, y.size) >= 3 && n / Math.min(x.size, y.size) >= 0.9; };
  const vev = t.game === 'valorant' ? ((await get('/data/vlr/events.json')) || []).find(e => alike(e.name, t.full) || alike(e.name, t.name)) : null;
  const board = vev ? await get(`/data/vlr/leaderboard-${vev.id}.json`) : null;
  const overview = () => {
    const brs = secs.filter(s => s.kind === 'br'), feat = featureStanding(t);
    const lead = feat ? (feat.kind === 'br' ? feat.rows.map(r => ({ org: r.org, name: r.team, v: r.pts, x: (n => `${n} ${n === 1 ? (WINS[t.game] || 'wins').replace(/s$/, '') : WINS[t.game] || 'wins'}`)(r.games.filter(g => /^1(st)?$/.test(g[0])).length) }))
      : feat.rows.filter(r => r.some(c => c.team)).map(r => { const tm = r.find(c => c.team); const pts = r.map((c, i) => [c, feat.heads[i]]).find(([c, h]) => /^(pts|points|total points|w|wins|match)$/i.test(h || '') && c.v); return { org: tm.org, name: tm.team, v: pts ? pts[0].v : '', x: '' }; })) : [];
    const played = mine.filter(m => m.done).length;
    const tile = (b, l) => `<div class="itile"><b>${b}</b><span>${esc(l)}</span></div>`;
    const pool = +t.prize ? money(+t.prize) : t.prize_local ? (t.currency === 'INR' ? '₹' : '') + esc(t.prize_local) : '';
    const tiles = [pool && tile(pool, 'Prize pool'), tile((t.teams || []).length, 'Teams'), tile(crowd.length, 'Indian teams'), mine.length && tile(`${played}<i>/</i>${mine.length}`, 'Matches played'), t.start && tile(esc(isoDay(t.start)), t.end && t.end !== t.start ? 'to ' + isoDay(t.end) : 'Date')].filter(Boolean);
    const row = (r, i) => `<${r.org ? `a href="${orgHref(r.org)}"` : 'div'} class="rrow"${tint(r.org)}><span class="rk ${i < 3 ? 'p' + (i + 1) : ''}">${i + 1}</span><span class="tm">${logo(r.org, r.name)}<span>${esc(bare(r.org && ORGS[r.org] ? ORGS[r.org].name : r.name))}</span></span><b>${esc(String(r.v))}</b><em>${esc(r.x)}</em></${r.org ? 'a' : 'div'}>`;
    const left = lead.length ? `<section class="chart"><h2>${esc(feat.title || 'Standings')}</h2><div class="rlist" data-o-lead></div></section>` : '';
    const lobbies = !mine.length && tagEvents(Matches.cur(), ts).some(m => m.tid && inEvent(m.tid, meta) && m.ffa && !over(m));
    const right = `<section class="chart"><h2>${mine.some(m => !over(m)) || lobbies ? 'Matches' : 'Latest results'}</h2><div class="board" data-o-next></div></section>`;
    const kills = brs.length ? brs[brs.length - 1].rows.map(r => ({ org: r.org, name: r.team, v: r.games.reduce((a, g) => a + (parseInt(g[1]) || 0), 0) })).sort((a, b) => b.v - a.v) : [];
    const ps = (board?.players || []).map(p => ({ ...p, n: +p.stats.maps, r: +p.stats.rating })).filter(p => p.n).sort((a, b) => b.r - a.r);
    const prow = (p, i) => `<a class="rrow${p.country === 'in' ? ' in' : ''}" href="${pHref('valorant', p.name)}"><span class="rk ${i < 3 ? 'p' + (i + 1) : ''}">${i + 1}</span><span class="tm"><span>${esc(p.name)}<i>${esc(p.team_tag || '')}${p.country === 'in' ? ', India' : ''}</i></span></span><b>${p.r.toFixed(2)}</b><em>${esc(p.stats.acs)} ACS, ${esc(p.stats.kd)} K/D, ${p.n} maps</em></a>`;
    // a couple of fixtures don't fill a card beside the standings; they sit full width under them instead
    const few = (mine.length ? mine : tagEvents(Matches.cur(), ts).filter(m => m.tid && inEvent(m.tid, meta) && m.ffa)).filter(m => !over(m)).length < 4;
    const third = ps.length ? `<section class="chart"><h2>Top players</h2><p class="note">Rating, ${esc(vev.name)}</p><div class="rlist" data-o-ps></div></section>`
      : kills.length ? `<section class="chart"><h2>Most kills</h2><div class="rlist${left ? ' cols2' : ''}" data-o-kills></div></section>` : '';
    // two cards side by side, a third full width below; with no standings the third moves up beside the matches
    out.innerHTML = `<div class="itiles">${tiles.join('')}</div>
      ${left && third && few ? `<div class="two-col level">${left}${third.replace(' cols2', '')}</div>${right}` : left ? `<div class="two-col level">${left}${right}</div>${third}` : third ? `<div class="two-col level">${right}${third}</div>` : right}`;
    if (left) pagedList($('[data-o-lead]', out), lead.map(row), 8);
    // battle royale events play in lobbies, so those stand in for head-to-head matches
    const games2 = mine.length ? mine : tagEvents(Matches.cur(), ts).filter(m => m.tid && inEvent(m.tid, meta) && m.ffa);
    const next = games2.filter(m => !over(m)).sort((a, b) => a.time - b.time), last = games2.filter(m => over(m)).sort((a, b) => b.time - a.time);
    // what's next first, then the latest results, so the card is never left half empty
    pagedBoard($('[data-o-next]', out), [...next, ...last], { per: few && left && third ? 5 : 7, inside: true, empty: 'No matches listed.' });
    // a short event leaves room in the card: its teams fill it, Indian teams first
    const roomFor = Math.max(0, 6 - next.length - last.length);
    if (roomFor >= 2 && (t.teams || []).length) {
      const crew = (t.teams || []).slice().sort((a, b) => !!b.org - !!a.org).slice(0, roomFor + 2);
      $('[data-o-next]', out).closest('.chart').insertAdjacentHTML('beforeend', `<h3 class="sub-h">Teams</h3><div class="rlist">${crew.map(c => `<${c.org ? `a href="${orgHref(c.org)}"` : 'div'} class="rrow"${tint(c.org)}><span class="rk">${logo(c.org, c.team)}</span><span class="tm"><span>${esc(bare(c.org && ORGS[c.org] ? ORGS[c.org].name : c.team))}<i>${esc(c.label || '')}</i></span></span><b></b><em>${c.roster?.length ? c.roster.length + ' players' : ''}</em></${c.org ? 'a' : 'div'}>`).join('')}</div>`);
    }
    if (ps.length) pagedList($('[data-o-ps]', out), ps.map(prow), 8);
    else if (kills.length) pagedList($('[data-o-kills]', out), kills.map((r, i) => row({ ...r, x: '' }, i)), few ? 8 : 10);
  };
  const list = [['overview', 'Overview']];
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
  Matches.watch(() => { mine = games(); if (tabNow === 'matches') drawGames(); else if (tabNow === 'overview') { overview(); paint(out); } });
  tabs(list, tab => {
    tabNow = tab;
    out.style.minHeight = '';
    if (tab === 'overview') { overview(); paint(out); return; }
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
  const [all, rt, moves] = await Promise.all([load('org-index'), get('/data/ratings.json'), load('transfers')]);
  const pair = $('[data-ocards]');
  const cards = g => {
    const fins = finsOf(rt?.fin, { g, since: monthsBack(12) }).filter(f => ORGS[f[0]]);
    const wins = sumBy(fins, f => f[3] === 1 ? 1 : 0);
    const pods = Object.entries(sumBy(fins, f => f[3] >= 1 && f[3] <= 3 ? 1 : 0)).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const recent = moves.filter(t => (t.to_org || t.from_org) && (!g || t.game === g));
    pair.innerHTML = `<section class="chart"><h2>Most podiums</h2><p class="note">${esc(g ? GAMES[g] : 'All titles')}, last 12 months</p>${pods.length ? hbar(pods.map(([o, v], i) => ({ label: nameOf(o), value: v, note: wins[o] ? `${wins[o]} won` : '', href: orgHref(o), color: colorOf(o, i) })), v => v) : empty('No podiums in the last 12 months.')}</section>
      <section class="chart"><h2>Latest moves</h2><div class="moves fill" data-omoves></div></section>`;
    pagedList($('[data-omoves]', pair), recent.map(moveRow), 5, 'No moves yet.');
    paint(pair);
  };
  const search = $('[data-search]'), gone = $('[data-gone]');
  search.value = params.get('q') || '';
  const draw = () => {
    const g = game(), q = search.value.trim().toLowerCase();
    const list = all.filter(o => (gone.checked || o.active) && (!g || o.games.includes(g)) &&
      (!q || o.name.toLowerCase().includes(q) || o.short?.toLowerCase() === q || o.teams.some(t => t.name.toLowerCase().includes(q) || (t.joint || '').toLowerCase() === q)));
    if (pair._g !== g) { pair._g = g; cards(g); }
    const el = $('[data-list="orgs-all"]'), key = [g, q, gone.checked].join('|');
    if (el._key !== key) { el.dataset.pg = 0; el.style.minHeight = ''; el._key = key; }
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
  const [own, first, ts, rt, rk] = await Promise.all([get('/data/org/' + slug + '.json'), Matches.get(true), load('tournaments'), get('/data/ratings.json'), get('/data/rankings.json')]);
  // an older build without the per-team files falls back to the full lists
  const [orgs, moves, placed, stats] = own ? [[own.org], own.moves, own.results, { prize: { [slug]: own.prize } }]
    : await Promise.all([load('orgs'), load('transfers'), get('/data/results.json'), get('/data/stats.json')]);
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
  // the header's title choice narrows the page when this org plays that title
  const g = o.games.includes(prefG()) ? prefG() : '';
  const inG = x => !g || x.game === g;
  let mine = [];
  const mineOf = () => { mine = [...matches.filter(m => !m.ffa && sideOf(m, slug) >= 0), ...brFor(matches, ts, slug)].filter(inG).sort((a, b) => a.time - b.time); };
  mineOf();
  // where this org stands on the official lists, one line per ranked title
  const vstat = new Map((rt?.players?.valorant || []).map(p => [p.name.toLowerCase(), p]));
  const standing = () => {
    const rows = RANKED.filter(g => o.games.includes(g)).map(g => {
      const list = rankIndia(rk, g), i = list.findIndex(t => t.org === slug);
      return i < 0 ? null : { g, t: list[i], pos: i + 1, of: list.length };
    }).filter(Boolean);
    if (!rows.length) return '';
    return `<section class="chart"><h2>Standing</h2><div class="stand">${rows.map(x => `<a class="st-row" href="/rankings?g=${x.g}">
      <span class="st-g">${esc(GAMES[x.g])}</span><span class="st-r"><b>#${x.pos}</b><em>of ${x.of} in India</em></span>
      <span class="st-s">${num(x.t.pts)} ${x.g === 'bgmi' ? 'pts' : 'rating'}</span></a>`).join('')}</div></section>`;
  };
  const out = $('[data-o-body]');
  const live = topLevel(ts).filter(t => t.state !== 'completed' && t.orgs?.includes(slug) && inG(t));
  const myResults = results.filter(inG);
  out.addEventListener('change', e => {
    if (!e.target.matches('[data-old]')) return;
    setParam('old', e.target.checked ? '1' : '');
    $('[data-tab="rosters"]').click();
  });
  const render = tab => {
    if (tab === 'overview') {
      const per = o.games.filter(x => !g || x === g).map(g => ({ g, r: record(matches, slug, g) })).filter(x => x.r.n);
      const form = `<section class="chart"><h2>Form</h2>${formStrip(rec.form)}
          ${per.length ? `<div class="mt16">${hbar(per.map(x => ({ label: GAMES[x.g], value: Math.round(x.r.rate * 100), note: `${x.r.w}-${x.r.l}`, color: o.color || 'var(--gold)' })), v => v + '%', 100)}</div>` : ''}</section>`;
      const stand = standing();
      // with live events: form and standing on the left, the events on the right; without, form and standing side by side
      const top = live.length
        ? `<div class="two-col level"><div class="side-col">${form}${stand}</div><section class="chart"><h2>Playing now</h2><div class="events fill" data-o-live></div></section></div>`
        : stand ? `<div class="two-col level">${form}${stand}</div>` : form;
      // matches and best finishes side by side, each paging in place, so the page stays the same size as the rest
      out.innerHTML = `${top}
      <div class="two-col level"><section class="chart"><h2>Matches</h2><div class="board" data-o-games></div></section>
      <section class="chart"><h2>Best finishes</h2><p class="note">Last 12 months</p><div class="rlist fill" data-o-fins></div></section></div>`;
      if (live.length) pagedList($('[data-o-live]'), live.map(t => evRow(t, true, slug)), 2);
      // next ones first, then the latest results
      const games = [...mine.filter(m => !m.ffa && !over(m) && !m.done), ...mine.filter(m => !m.ffa && m.done).reverse()];
      pagedBoard($('[data-o-games]'), games, { per: 6, byDay: true, empty: 'No matches yet.' });
      const best = myResults.filter(r => r.date >= yr + '-01').sort((a, b) => (parseInt(a.place) || 99) - (parseInt(b.place) || 99) || (b.date || '').localeCompare(a.date || ''));
      const finRow = r => { const n = parseInt(r.place); return `<div class="rrow"><span class="rk ${n <= 3 ? 'p' + n : ''}">${esc(String(r.place || '').replace(/\s.*/, ''))}</span><span class="tm"><span title="${esc(r.event)}">${esc(evShort(r.event))}<i>${esc(GAMES[r.game] || r.game)}${r.tier ? ', ' + esc(r.tier) : ''}</i></span></span><b>${esc(r.prize === '-' ? '' : (r.prize || '').replace(/(\d)\.\d+$/, '$1'))}</b><em>${esc(isoDay(r.date))}</em></div>`; };
      pagedList($('[data-o-fins]'), best.map(finRow), 8, 'No finishes in the last 12 months.');
    } else if (tab === 'rosters') {
      const old = o.active ? o.teams.filter(t => t.disbanded).length : 0;
      out.innerHTML = `${old ? `<label class="check"><input type="checkbox" data-old${qp('old') ? ' checked' : ''}> Show disbanded squads (${old})</label>` : ''}<div class="squads">${o.teams.map((t, i) => {
        if (old && t.disbanded && !qp('old')) return '';
        const d = docs[i];
        const roster = d?.roster?.length ? d.roster : (t.roster || []).map(p => ({ id: p.name, role: p.role, joined: p.since }));
        const staff = d?.staff || [];
        const links = Object.entries(t.links || {}).filter(([k]) => LINKS[k]).map(([k, v]) => `<a href="${esc(LINKS[k](v))}" target="_blank" rel="noopener">${LINK_NAMES[k]}</a>`).join('');
        return `<section class="squad"><h3>${esc(t.name)}</h3><div class="tagline">${gameTag(t.game)}${t.joint ? `<span>Joint team, ${esc(t.joint)}</span>` : ''}${t.disbanded ? '<span>Disbanded</span>' : ''}</div>
          <div class="ppl">${roster.map(p => { const v = t.game === 'valorant' && vstat.get(String(p.id).toLowerCase()); return `<a href="${pHref(t.game, p.id)}"><b>${esc(p.id)}${v && v.maps >= 10 ? ` <em class="pr" data-tip="VLR rating over ${v.maps} maps">${v.r.toFixed(2)}</em>` : ''}</b><span>${esc(p.role || '')}${p.joined ? `${p.role ? ', ' : ''}since ${esc(p.joined.slice(0, 7))}` : ''}</span></a>`; }).join('') || '<div class="dim">Roster not listed</div>'}</div>
          ${staff.length ? `<div class="ppl mt16">${staff.slice(0, 6).map(p => `<div><span>${esc(p.id)}</span><span>${esc(p.role)}</span></div>`).join('')}</div>` : ''}
          ${links ? `<div class="links">${links}</div>` : ''}</section>`;
      }).join('')}</div>`;
    } else if (tab === 'matches') {
      out.innerHTML = `<div class="board"></div>`;
      mountBoard($('.board', out), board([...mine.filter(m => !over(m)), ...mine.filter(m => over(m)).reverse()], { byDay: true }));
    } else if (tab === 'results') {
      out.innerHTML = resultsTable(myResults);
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
  const [all, rk, rt, moves] = await Promise.all([load('players'), get('/data/rankings.json'), get('/data/ratings.json'), load('transfers')]);
  // the official top five for the chosen title sit above the list; all titles shows the top of each ranked list
  const ranked = $('[data-ranked]');
  const tops = g => {
    const lists = RANKED.filter(x => rk?.[x]?.players?.length && (!g || x === g));
    const picks = lists.length === 1 ? rk[lists[0]].players.slice(0, 5).map(p => [lists[0], p]) : lists.flatMap((x, i) => rk[x].players.slice(0, i ? 2 : 3).map(p => [x, p]));
    if (!ranked) return;
    ranked.hidden = !picks.length;
    ranked.innerHTML = picks.map(([x, p]) => {
      const team = p.org && ORGS[p.org] ? ORGS[p.org].name : p.team || 'No team';
      return `<a class="pod"${plink(x, p)}${tint(p.org)}><span class="pod-g">${esc(SHORT[x])} #${p.rank}</span>${logo(p.org, team, 'l')}<span class="pod-n">${esc(p.name)}</span><b>${x === 'valorant' ? p.r.toFixed(2) : num(p.pts)}</b><span class="pod-x">${esc(bare(team))}</span></a>`;
    }).join('');
    paint(ranked);
  };
  // newest signings beside the official stat leaders of the chosen title
  const pair = $('[data-pcards]');
  const cards = g => {
    const day = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    const news = moves.filter(t => t.to_org && ORGS[t.to_org] && (!g || t.game === g)).flatMap(t => t.players.map(pl => ({ ...t, pl: pl.name })))
      .sort((a, b) => b.date.localeCompare(a.date));
    const newRows = news.map(t => `<a class="rrow" href="${pHref(t.game, t.pl)}"${tint(t.to_org)}><span class="rk wide">${day(t.date)}</span><span class="tm">${logo(t.to_org, '')}<span>${esc(t.pl)}</span></span><b>${esc(SHORT[t.game] || t.game)}</b><em>${esc(nameOf(t.to_org))}${t.to_role ? ', ' + esc(t.to_role.toLowerCase()) : ''}</em></a>`);
    const vp = (rt?.players?.valorant || []).filter(x => x.maps >= 10), kp = rk?.bgmi?.players || [];
    const lead = (list, key, fmt, game) => list.slice().sort((a, b) => b[key] - a[key]).slice(0, 10).map((x, i) => `<a class="rrow"${plink(game, x)}${tint(x.org)}><span class="rk ${i < 3 ? 'p' + (i + 1) : ''}">${i + 1}</span><span class="tm">${logo(x.org, x.team || '')}<span>${esc(x.name)}</span></span><b>${fmt(x[key])}</b><em>${esc(x.org && ORGS[x.org] ? nameOf(x.org) : x.team || 'No team')}</em></a>`);
    const tabs = [
      (!g || g === 'bgmi') && kp.length && ['BGMI finishes', lead(kp, 'finishes', v => v, 'bgmi')],
      (!g || g === 'valorant') && vp.length && ['VAL ACS', lead(vp, 'acs', v => v, 'valorant')],
      g === 'valorant' && vp.length && ['VAL ADR', lead(vp, 'adr', v => v, 'valorant')],
      (!g || g === 'valorant') && vp.length && ['VAL KAST', lead(vp, 'kast', v => v + '%', 'valorant')],
    ].filter(Boolean);
    pair.classList.toggle('solo', !tabs.length);
    pair.innerHTML = `<section class="chart"><h2>New on rosters</h2><div class="rlist fill" data-news></div></section>`
      + (tabs.length ? `<section class="chart tabbed"><h2>Stat leaders</h2><div class="gtabs" role="tablist">${tabs.map(([n], i) => `<button type="button" role="tab" data-tab="${i}" class="${i ? '' : 'on'}">${esc(n)}</button>`).join('')}</div>
        <div class="gpanes">${tabs.map(([, rows], i) => `<div class="gpane${i ? ' hide' : ''}"><div class="rlist fill">${rows.join('')}</div></div>`).join('')}</div></section>` : '');
    pagedList($('[data-news]', pair), newRows, tabs.length ? 10 : 12, 'No signings yet.');
    paint(pair);
  };
  const search = $('[data-search]');
  search.value = params.get('q') || '';
  const draw = () => {
    const g = game(), q = search.value.trim().toLowerCase();
    const list = all.filter(p => (!g || p.game === g) && (!q || p.id.toLowerCase().includes(q) || p.team.toLowerCase().includes(q)))
      .sort((a, b) => (!!b.org - !!a.org) || a.id.localeCompare(b.id));
    tops(g);
    cards(g);
    const el = $('[data-list="players"]'), key = g + '|' + q;
    if (el._key !== key) { el.dataset.pg = 0; el.style.minHeight = ''; el._key = key; }
    pagedList(el, list.map(p => `<a class="pl" href="${pHref(p.game, p.id)}">${logo(p.org, p.team, 'm')}<span class="min0"><b>${esc(p.id)}</b><span>${p.team ? esc(p.team) : 'Free agent'}, ${esc(GAMES[p.game] || p.game)}</span></span></a>`), 30, 'No player matches that search.');
  };
  const game = gameChips(used(all), draw);
  search.addEventListener('input', draw);
  draw();
}

async function playerPage() {
  const g0 = params.get('g'), id = (params.get('id') || '').toLowerCase();
  const pf = (g, pid) => `/data/player/${g}~${pid.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.json`;
  const [all, rt, rk, career] = await Promise.all([load('players'), get('/data/ratings.json'), get('/data/rankings.json'), g0 ? get(pf(g0, id)) : null]);
  let p = all.find(x => x.game === g0 && x.id.toLowerCase() === id) || all.find(x => x.id.toLowerCase() === id);
  // an old link by Krafton's ranked name goes to the roster player it belongs to
  const kn = !p && (rk?.bgmi?.players || []).find(x => x.id && x.name.toLowerCase() === id);
  if (kn) { location.replace(pHref('bgmi', kn.id)); return; }
  // a ranked player whose team's roster isn't on file still gets a full page from the ranking itself
  if (!p) {
    const rv = [...(rk?.valorant?.players || []), ...(rt?.players?.valorant || [])].find(x => x.name.toLowerCase() === id);
    const rb = (rk?.bgmi?.players || []).find(x => x.name.toLowerCase() === id || (x.id || '').toLowerCase() === id);
    const r = (g0 !== 'bgmi' && rv) || rb || rv;
    if (r) p = { id: r === rb ? (r.id || r.name) : r.name, game: r === rb ? 'bgmi' : 'valorant', org: ORGS[r.org] ? r.org : '', team: r.team || ORGS[r.org]?.name || '', role: '', joined: '', moves: [] };
  }
  if (!p) { $('[data-p-head]').innerHTML = `<div class="wrap page-head"><h1>${esc(params.get('id') || 'Player')}</h1><p>Not on an Indian roster right now.</p></div>`; return; }
  document.title = p.id + ' · IGC HQ';
  const others = all.filter(x => x.id.toLowerCase() === p.id.toLowerCase() && x !== p);
  const team = p.org && ORGS[p.org] ? `<a href="${orgHref(p.org)}">${esc(ORGS[p.org].name)}</a>` : p.team ? esc(p.team) : 'No team';
  const since = p.joined ? new Date(p.joined).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '';
  $('[data-p-head]').innerHTML = `<section class="slab"${tint(p.org)}><div class="slab-in">${logo(p.org, p.team, 'xl')}
    <div class="min0"><h1>${esc(p.id)}</h1><div class="facts">${gameTag(p.game)}${others.map(x => gameTag(x.game)).join('')}<span>${team}</span>${p.role ? `<span>${esc(p.role)}</span>` : ''}${since ? `<span>On the team since ${esc(since)}</span>` : ''}</div></div></div></section>`;
  paint($('[data-p-head]'));

  // the numbers that matter for this title first, then what the career adds up to
  const low = p.id.toLowerCase();
  const kp = p.game === 'bgmi' ? (rk?.bgmi?.players || []).find(x => (x.id || '').toLowerCase() === low || x.name.toLowerCase() === low) : null;
  const v = p.game === 'valorant' ? [...(rk?.valorant?.players || []), ...(rt?.players?.valorant || [])].find(x => x.name.toLowerCase() === low) : null;
  const rows = (career?.rows || []).filter(r => !/showmatch|scrim/i.test(r[3]));
  const year = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const place = r => parseInt(r[1]) || 99;
  const lastYear = rows.filter(r => r[0] >= year);
  const tile = (b, label, href) => `<${href ? `a href="${href}"` : 'div'} class="ptile"><b>${b}</b><span>${esc(label)}</span></${href ? 'a' : 'div'}>`;
  const tiles = [
    kp && tile('#' + kp.rank, 'Player ranking, India', '/rankings?g=bgmi&v=players'),
    kp && tile(num(kp.pts), 'Ranking points'),
    kp && tile(kp.finishes, 'Finishes'),
    v && v.rank && tile('#' + v.rank, 'Player ranking, India', '/rankings?g=valorant&v=players'),
    v && tile(v.r.toFixed(2), `Rating over ${v.maps} maps`, '/rankings?g=valorant&v=players'),
    v && tile(v.acs, 'Average combat score'),
    v && tile(v.kd.toFixed(2), 'Kills per death'),
    v && tile(v.kast + '%', 'Rounds with impact'),
    rows.length && tile(lastYear.length, 'Events in the last year'),
    rows.length && tile(rows.filter(r => place(r) === 1).length, 'Titles won'),
    rows.length && tile(rows.filter(r => place(r) <= 3).length, 'Top three finishes'),
    rows.length && tile(money(Math.round(rows.reduce((a, r) => a + (+r[5] || 0), 0))), 'Team prize money'),
  ].filter(Boolean).slice(0, 4);
  const ranked = p.game === 'valorant' ? (rk?.valorant?.players || []) : p.game === 'bgmi' ? (rk?.bgmi?.players || []) : [];
  const onFile = p.org ? all.filter(x => x.org === p.org && x.game === p.game && x.id.toLowerCase() !== p.id.toLowerCase()) : [];
  const extra = p.org ? ranked.filter(x => x.org === p.org).map(x => ({ id: p.game === 'bgmi' ? (x.id || x.name) : x.name, game: p.game, org: p.org, team: p.team, role: '' }))
    .filter(x => x.id.toLowerCase() !== p.id.toLowerCase() && !onFile.some(y => y.id.toLowerCase() === x.id.toLowerCase())) : [];
  const mates = [...onFile, ...extra].sort((a, b) => (a.role ? 1 : 0) - (b.role ? 1 : 0) || a.id.localeCompare(b.id));
  const day = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const resRow = r => `<div class="rrow"><span class="rk ${place(r) <= 3 ? 'p' + place(r) : ''}">${esc(r[1].replace(/\s.*/, ''))}</span><span class="tm"><span title="${esc(r[3])}">${esc(evShort(r[3]))}</span></span><b>${+r[5] ? money(Math.round(+r[5])) : ''}</b><em>${esc(day(r[0]))}</em></div>`;
  // each teammate's own official number beside them, where there is one
  const statOf = x => {
    const l = x.id.toLowerCase();
    const k = x.game === 'bgmi' && (rk?.bgmi?.players || []).find(y => (y.id || '').toLowerCase() === l);
    const r = x.game === 'valorant' && [...(rk?.valorant?.players || []), ...(rt?.players?.valorant || [])].find(y => y.name.toLowerCase() === l && y.maps >= 10);
    return k ? `#${k.rank}, ${num(k.pts)} pts` : r ? `${r.r.toFixed(2)} rating` : '';
  };
  const mateRow = x => `<a class="rrow" href="${pHref(x.game, x.id)}"${tint(x.org)}><span class="rk">${logo(x.org, x.team)}</span><span class="tm"><span>${esc(x.id)}</span></span><b>${esc(statOf(x))}</b><em>${esc(x.role || 'Player')}</em></a>`;
  const moveRow2 = ([date, from, fo, to, too, role]) => `<div class="mv"><span class="when">${isoDay(date)}</span><div class="min0"><div class="path">${from ? `<span class="side-tag">${logo(fo, from)}${named(fo, from)}</span>` : '<span class="dim">no team</span>'}<span class="arrow">to</span>${to ? `<span class="side-tag to">${logo(too, to)}${named(too, to)}</span>` : '<span class="dim">no team</span>'}${role ? `<span class="dim">${esc(role.toLowerCase())}</span>` : ''}</div></div><span></span></div>`;
  const right = mates.length
    ? `<section class="chart"><h2>Teammates</h2><p class="note">${esc(ORGS[p.org]?.name || p.team)}, ${esc(GAMES[p.game] || p.game)}</p><div class="rlist fill" data-mates></div></section>`
    : `<section class="chart"><h2>Moves</h2><div class="moves fill" data-pmoves></div></section>`;
  // no results on file: the team's matches in this title fill the other side instead
  const teamGames = !rows.length && p.org ? (await Matches.get(true)).filter(m => !m.ffa && m.game === p.game && sideOf(m, p.org) >= 0) : [];
  // with neither, a ranked player's numbers stand against the rest of India's ranked players
  const pool = p.game === 'valorant' ? (rk?.valorant?.players || []) : [];
  const vsIndia = v && pool.length ? [['Rating', 'r', x => x.toFixed(2)], ['Combat score', 'acs', x => x], ['Kills per death', 'kd', x => x.toFixed(2)], ['Rounds with impact', 'kast', x => x + '%'], ['Damage per round', 'adr', x => x], ['Maps', 'maps', x => x]]
    .filter(([, k]) => v[k] != null).map(([l, k, f]) => { const pos = pool.filter(x => +x[k] > +v[k]).length + 1; return `<div class="rrow"><span class="rk ${pos <= 3 ? 'p' + pos : ''}">${pos}</span><span class="tm"><span>${esc(l)}<i>of ${pool.length} ranked in India</i></span></span><b>${esc(String(f(+v[k])))}</b><em></em></div>`; }) : [];
  const left = rows.length ? `<section class="chart"><h2>Results</h2><p class="note">Newest first</p><div class="rlist fill" data-res></div></section>`
    : teamGames.length ? `<section class="chart"><h2>Matches</h2><div class="board" data-pm></div></section>`
    : vsIndia.length ? `<section class="chart"><h2>Against India's best</h2><div class="rlist fill">${vsIndia.join('')}</div></section>` : '';
  $('[data-p-body]').innerHTML = `${tiles.length ? `<div class="ptiles n${tiles.length}">${tiles.join('')}</div>` : ''}
    <div class="two-col level${left ? '' : ' solo'}">${left}${right}</div>
    ${mates.length && p.moves.length ? `<section><h2 class="h2">Moves</h2><div class="moves" data-pmoves></div></section>` : ''}`;
  if (rows.length) pagedList($('[data-res]'), rows.map(resRow), 8);
  else if (teamGames.length) pagedBoard($('[data-pm]'), [...teamGames.filter(m => !over(m)), ...teamGames.filter(over).reverse()], { per: 6, byDay: true });
  if (mates.length) pagedList($('[data-mates]'), mates.map(mateRow), 8);
  if ($('[data-pmoves]')) pagedList($('[data-pmoves]'), p.moves.map(moveRow2), 6, 'No moves on record.');
  paint($('[data-p-body]'));
}

async function transfersPage() {
  const all = await load('transfers');
  const draw = () => {
    const g = game();
    const el = $('[data-list="transfers"]');
    if (el._key !== g) { el.dataset.pg = 0; el.style.minHeight = ''; el._key = g; }
    pagedList(el, all.filter(t => !g || t.game === g).map(moveRow), 15, 'No transfers here yet.');
  };
  const game = gameChips(used(all), draw);
  draw();
}

const colorOf = (slug, i) => ORGS[slug]?.color || PALETTE[i % PALETTE.length];
const nameOf = s => ORGS[s]?.short || ORGS[s]?.name || s;

async function statsPage() {
  const [stats, orgs, rt] = await Promise.all([get('/data/stats.json'), load('org-index'), get('/data/ratings.json')]);
  // win-loss per month comes ready in stats.json; an older cached copy falls back to the match list
  const old = stats && !stats.record ? await Matches.get(true) : null;
  const rec = (slug, g, since) => {
    if (old) return record(old, slug, g, since);
    let w = 0, l = 0;
    for (const [id, months] of Object.entries(stats?.record?.[slug] || {}))
      if (!g || id === g) for (const [mo, [a, b]] of Object.entries(months)) if (mo >= since) { w += a; l += b; }
    return { w, l, n: w + l, rate: w + l ? w / (w + l) : 0 };
  };
  const gone = $('[data-gone]');
  gone.checked = !!qp('gone');
  const counts = s => ORGS[s] && (gone.checked || ORGS[s].active);
  const draw = () => {
    const g = game(), months = +period(), since = monthsBack(months), min = +minOf(), tier = +tierOf();
    const ids = Object.keys(GAMES).filter(id => !g || id === g);
    const ms = (stats?.months || []).filter(m => m >= since);
    const series = ids.map(id => ({ label: GAMES[id], color: PALETTE[Object.keys(GAMES).indexOf(id) % PALETTE.length], values: ms.map(m => stats.moves_by_month?.[m]?.[id] || 0) })).filter(s => s.values.some(Boolean));
    const recs = orgs.filter(o => counts(o.slug)).map(o => ({ o, r: rec(o.slug, g, since) })).filter(x => x.r.n >= min).sort((a, b) => b.r.rate - a.r.rate || b.r.n - a.r.n);
    const fins = finsOf(rt?.fin, { g, since, tier }).filter(f => counts(f[0]));
    const top = obj => Object.entries(obj).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const prize = top(sumBy(fins, f => f[5]));
    const podAll = sumBy(fins, f => f[3] >= 1 && f[3] <= 3 ? 1 : 0), pod = top(podAll);
    const wins = sumBy(fins, f => f[3] === 1 ? 1 : 0);
    const flow = Object.keys(stats?.flow || {}).filter(counts).map(s => [s, flowOf(stats, s, g, since)]).filter(([, f]) => f.in + f.out).sort((a, b) => (b[1].in + b[1].out) - (a[1].in + a[1].out));
    const per = ids.map(id => ({ label: GAMES[id], value: old ? old.filter(m => m.game === id && m.done && dayKey(m.time).slice(0, 7) >= since).length : Object.entries(stats?.played?.[id] || {}).reduce((n, [mo, c]) => n + (mo >= since ? c : 0), 0), color: 'var(--gold)' })).filter(x => x.value).sort((a, b) => b.value - a.value);
    const tierNote = tier < 5 ? `${TIERS[1]}${tier > 1 ? ' to ' + TIERS[tier] : ''}` : 'All tiers';
    const titles = top(wins);
    // a chart with nothing in it leaves the grid; one line says what's missing and a lone last chart takes the row
    const all = [
      ['Titles won', tierNote, titles.length && hbar(titles.map(([s, v], i) => ({ label: nameOf(s), value: v, href: orgHref(s), color: colorOf(s, i) })), v => v)],
      ['Win rate', `Min. ${min} matches`, recs.length && hbar(recs.map((x, i) => ({ label: x.o.short || x.o.name, value: Math.round(x.r.rate * 100), note: `${x.r.w}-${x.r.l}`, href: orgHref(x.o.slug), color: colorOf(x.o.slug, i) })), v => v + '%', 100)],
      ['Prize money', `USD, ${tierNote.toLowerCase()}`, prize.length && hbar(prize.map(([s, v], i) => ({ label: nameOf(s), value: Math.round(v), href: orgHref(s), color: colorOf(s, i) })), money)],
      ['Podiums', tierNote, pod.length && hbar(pod.map(([s, v], i) => ({ label: nameOf(s), value: v, note: wins[s] ? `${wins[s]} won` : '', href: orgHref(s), color: colorOf(s, i) })), v => v)],
      ['Transfers', 'Players per month', series.length && stacked(ms.map(m => new Date(m + '-01').toLocaleDateString('en-IN', { month: 'short' })), series)],
      ['Most moves', 'Out / in', flow.length && diverging(flow.map(([s, f]) => ({ label: nameOf(s), a: f.out, b: f.in })), 'Out', 'In')],
      ['Matches played', '', per.length && hbar(per, v => v)],
    ];
    const missing = all.filter(c => !c[2]).map(c => c[0].toLowerCase());
    const scope = `${g ? GAMES[g] + ', ' : ''}${tier < 5 ? tierNote + ', ' : ''}last ${months === 24 ? 'two years' : months + ' months'}`;
    // related charts share one card with a tab each, so the page stays the size of the others
    const by = Object.fromEntries(all.map(c => [c[0], c]));
    const groups = [['Results', [['Titles', 'Titles won'], ['Podiums', 'Podiums'], ['Prize money', 'Prize money']]],
      ['Form', [['Win rate', 'Win rate'], ['Matches played', 'Matches played']]],
      ['Transfers', [['By month', 'Transfers'], ['Most moves', 'Most moves']]]]
      .map(([h, tabs]) => [h, tabs.filter(([, k]) => by[k][2])]).filter(([, tabs]) => tabs.length);
    const card = ([h, tabs], wide) => `<section class="chart tabbed${wide ? ' wide' : ''}"><h2>${esc(h)}</h2>${tabs.length > 1 ? `<div class="gtabs" role="tablist">${tabs.map(([n], i) => `<button type="button" role="tab" data-tab="${i}" class="${i ? '' : 'on'}">${esc(n)}</button>`).join('')}</div>` : ''}
      <div class="gpanes">${tabs.map(([, k], i) => `<div class="gpane${i ? ' hide' : ''}">${by[k][1] ? `<p class="note">${esc(by[k][1])}</p>` : ''}${by[k][2]}</div>`).join('')}</div></section>`;
    $('[data-charts]').innerHTML = (missing.length ? `<p class="note none wide">No ${missing.join(', ').replace(/, ([^,]*)$/, ' or $1')} for ${esc(scope)}.</p>` : '')
      + groups.map((x, i) => card(x, i === groups.length - 1 && groups.length % 2 === 1)).join('')
      || empty('Nothing for this pick.');
    paint($('[data-charts]'));
  };
  const game = gameChips(Object.keys(GAMES), draw);
  const period = seg('p', draw);
  const tierOf = seg('tier', draw);
  const minOf = seg('min', draw);
  gone.addEventListener('change', () => { setParam('gone', gone.checked ? '1' : ''); smooth(draw)(); });
  $('[data-charts]').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) setG(b.dataset.go); });
  draw();
}

async function comparePage() {
  const [orgs, matches, stats, rt] = await Promise.all([load('org-index'), Matches.get(true), get('/data/stats.json'), get('/data/ratings.json')]);
  const gone = $('[data-gone]');
  gone.checked = !!qp('gone');
  let act = [];
  const pool = () => { act = orgs.filter(o => gone.checked || o.active || picks.includes(o.slug)).sort((a, b) => a.name.localeCompare(b.name)); };
  let picks = (params.get('o') || 'revenant-xspark,apex').split(',').filter(s => ORGS[s]).slice(0, 3);
  pool();
  if (picks.length < 2) picks = act.filter(o => o.active).slice(0, 2).map(o => o.slug);
  gone.addEventListener('change', () => { setParam('gone', gone.checked ? '1' : ''); pool(); drawPick(); });
  // each slot is a team picker: crest and name on the button, a searchable list of teams behind it
  const pickEl = $('[data-pick]');
  const chev = '<svg class="tp-ch" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';
  const drawPick = () => {
    pickEl.innerHTML = picks.map((p, i) => `${i ? '<span class="tpk-vs">vs</span>' : ''}<div class="tpk" data-slot="${i}"${tint(p)}>
      <button type="button" class="tpk-btn" aria-haspopup="listbox" aria-expanded="false">${logo(p, ORGS[p].name)}<span class="tpk-n">${esc(ORGS[p].name)}</span>${chev}</button>
      ${picks.length > 2 ? `<button class="tpk-rm" type="button" data-rm="${i}" aria-label="Remove ${esc(ORGS[p].name)}">×</button>` : ''}
      <div class="tpk-menu" hidden><input class="search tpk-q" type="search" placeholder="Search a team" aria-label="Search a team"><div class="tpk-list" role="listbox"></div></div></div>`).join('')
      + (picks.length < 3 ? '<button class="tpk-add" type="button" data-add>+ Add a team</button>' : '');
    paint(pickEl);
  };
  const fillList = (box, q = '') => {
    const g = game(), i = +box.dataset.slot, low = q.trim().toLowerCase();
    const list = act.filter(o => !picks.includes(o.slug) || picks[i] === o.slug)
      .filter(o => !low || o.name.toLowerCase().includes(low) || (o.short || '').toLowerCase().includes(low))
      .sort((a, b) => (g ? b.games.includes(g) - a.games.includes(g) : 0) || b.games.length - a.games.length || a.name.localeCompare(b.name));
    $('.tpk-list', box).innerHTML = list.map(o => `<button type="button" role="option" class="tpk-o" data-o="${o.slug}" aria-selected="${o.slug === picks[i]}">${logo(o.slug, o.name)}<span class="tpk-on">${esc(o.name)}</span><span class="tpk-x">${o.games.length} ${o.games.length === 1 ? 'title' : 'titles'}</span></button>`).join('') || '<p class="empty">No team by that name.</p>';
    paint($('.tpk-list', box));
  };
  const close = () => $$('.tpk', pickEl).forEach(t => { $('.tpk-menu', t).hidden = true; t.classList.remove('open'); $('.tpk-btn', t).setAttribute('aria-expanded', 'false'); });
  const openBox = box => { close(); box.classList.add('open'); $('.tpk-menu', box).hidden = false; $('.tpk-btn', box).setAttribute('aria-expanded', 'true'); $('.tpk-q', box).value = ''; fillList(box); $('.tpk-list', box).scrollTop = 0; $('.tpk-q', box).focus({ preventScroll: true }); };
  pickEl.addEventListener('click', e => {
    const box = e.target.closest('.tpk');
    if (e.target.closest('.tpk-btn')) { box.classList.contains('open') ? close() : openBox(box); return; }
    const o = e.target.closest('.tpk-o');
    if (o) { picks[+box.dataset.slot] = o.dataset.o; close(); setParam('o', picks.join(',')); drawPick(); draw(); return; }
    if (e.target.closest('[data-add]')) picks.push(act.find(x => x.active && !picks.includes(x.slug)).slug);
    else if (e.target.closest('[data-rm]')) picks.splice(+e.target.closest('[data-rm]').dataset.rm, 1);
    else return;
    setParam('o', picks.join(',')); drawPick(); draw();
  });
  pickEl.addEventListener('input', e => { const q = e.target.closest('.tpk-q'); if (q) fillList(q.closest('.tpk'), q.value); });
  pickEl.addEventListener('keydown', e => {
    const box = e.target.closest('.tpk');
    if (!box) return;
    if (e.key === 'Escape') { close(); $('.tpk-btn', box).focus(); return; }
    if (e.key === 'Enter' && e.target.closest('.tpk-q')) { e.preventDefault(); $('.tpk-o', box)?.click(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = $$('.tpk-o', box), i = all.indexOf(document.activeElement);
    all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  });
  document.addEventListener('click', e => { if (!pickEl.contains(e.target)) close(); });
  const draw = () => {
    const g = game(), months = +period(), since = monthsBack(months);
    const span = months === 24 ? 'two years' : months + ' months';
    const recs = picks.map(s => record(matches, s, g, since));
    const tier = +tierOf();
    const fins = picks.map(s => finsOf(rt?.fin, { g, since, tier, slug: s }));
    const rows = [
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
    $('[data-compare]').innerHTML = `<div class="table-wrap"><table class="t cmp"><thead><tr><th>Last ${span}${g ? ', ' + esc(GAMES[g]) : ''}</th>${picks.map(s => `<th><a class="cmp-th" href="${orgHref(s)}" title="${esc(ORGS[s].name)}">${logo(s, ORGS[s].name)}</a></th>`).join('')}</tr></thead><tbody>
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
  const tierOf = seg('tier', draw);
  draw();
}

async function rankingsPage() {
  const [rk, rt] = await Promise.all([get(LIVE + 'rankings.json').then(d => d || get('/data/rankings.json')), get('/data/ratings.json')]);
  const out = $('[data-rank]');
  const view = {};
  if (params.get('v') === 'players') RANKED.forEach(x => { view[x] = 'players'; });
  const podium = rows => rows.length ? `<div class="podium">${rows.slice(0, 3).map((r, i) => `<${r.href ? `a href="${r.href}"` : 'div'} class="pod p${i + 1}"${tint(r.org)}>${logo(r.org, r.name, 'l')}<span class="pod-n">${esc(bare(r.name))}</span><b>${r.val}</b><span class="pod-x">${r.x}</span></${r.href ? 'a' : 'div'}>`).join('')}</div>` : '';
  // a publisher's list only counts here when an Indian team is on it (Valve's Asia list has none right now)
  const listed = id => RANKED.includes(id) && rankIndia(rk, id).some(t => t.org);
  const ago = ts => { const m = Math.round((Date.now() - Date.parse(ts)) / 60000); return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  // one card per official list with its own teams/players switch; wide cards put rows in two columns
  const card = (g, wide) => {
    const src = rk[g], ps = src.players || [], pv = view[g] === 'players' && ps.length;
    const note = pv ? (g === 'bgmi' ? 'Global points' : 'Rating, 10+ maps') : g === 'bgmi' ? 'Global points' : g === 'valorant' ? `Indian teams, ${src.region}` : '';
    return `<section class="chart rank-card" data-card="${g}"><div class="rank-top"><div><h2>${esc(GAMES[g])} ${pv ? 'players' : 'teams'}</h2><p class="note">${esc(note)}</p></div>
      ${ps.length ? `<div class="seg" data-view><button type="button" data-v="teams" class="${pv ? '' : 'on'}">Teams</button><button type="button" data-v="players" class="${pv ? 'on' : ''}">Players</button></div>` : ''}</div>
      <div class="rlist${wide ? ' cols2' : ''}" data-rl></div>
      <div class="rank-foot"><span></span><span class="dim">Updated ${ago(rk.updated)}</span></div></section>`;
  };
  const fillCard = (g, wide) => {
    const el = $(`[data-card="${g}"] [data-rl]`, out), ps = rk[g].players || [], pv = view[g] === 'players' && ps.length;
    pagedList(el, pv ? ps.map(p => rankPlayer(g, p)) : rankIndia(rk, g).map((t, i) => rankTeam(g, t, i)), wide ? 12 : 10, 'Nothing listed.');
  };
  // what each title's teams won over the last 12 months, the same way for every title
  const results = g => {
    const fins = finsOf(rt?.fin, { g, since: monthsBack(12) }).filter(f => ORGS[f[0]]);
    const by = val => Object.entries(sumBy(fins, val)).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    return { prize: by(f => f[5]), titles: by(f => f[3] === 1 ? 1 : 0), pods: by(f => f[3] >= 1 && f[3] <= 3 ? 1 : 0) };
  };
  const bars = (list, fmt) => list.length ? hbar(list.map(([o, v], i) => ({ label: nameOf(o), value: Math.round(v), href: orgHref(o), color: colorOf(o, i) })), fmt) : empty('Nothing in the last 12 months.');
  const pair = (r, scope) => `<div class="two-col level">
    <section class="chart"><h2>Prize money</h2><p class="note">${esc(scope)}, last 12 months, USD</p>${bars(r.prize, money)}</section>
    <section class="chart"><h2>Titles won</h2><p class="note">${esc(scope)}, last 12 months</p>${bars(r.titles, v => v)}</section></div>`;
  const draw = () => {
    const g = prefG() && GAMES[prefG()] ? prefG() : '';
    if (!g) {
      // every title: the official lists side by side, then results across all titles
      const lists = RANKED.filter(listed);
      out.innerHTML = `<div class="${lists.length > 1 ? 'two-col level' : ''}">${lists.map(x => card(x, lists.length < 2)).join('')}</div>${pair(results(''), 'All titles')}`;
      lists.forEach(x => fillCard(x, lists.length < 2));
    } else if (listed(g)) {
      const src = rk[g], ps = src.players || [], pv = view[g] === 'players' && ps.length;
      const top = pv ? ps.slice(0, 3).map(p => ({ org: p.org, name: p.name, href: (plink(g, p).match(/href="([^"]+)/) || [])[1] || '', val: g === 'valorant' ? p.r.toFixed(2) : num(p.pts), x: p.org && ORGS[p.org] ? ORGS[p.org].name : p.team || 'No team' }))
        : rankIndia(rk, g).map(t => ({ org: t.org, name: teamName(t), href: t.org ? orgHref(t.org) : '', val: num(t.pts), x: g === 'bgmi' ? `${t.wwcd} WWCD` : g === 'valorant' ? `#${t.rank} in ${src.region}` : `#${t.rank} in Asia` }));
      out.innerHTML = `${podium(top)}${card(g, true)}${pair(results(g), GAMES[g])}`;
      fillCard(g, true);
    } else {
      // no publisher ranks this title, so it shows what its teams won instead
      const r = results(g), wins = Object.fromEntries(r.titles), pods = Object.fromEntries(r.pods);
      const why = RANKED.includes(g) && rk?.[g] ? `No Indian team in the official ${rk[g].region || ''} ranking`.replace('  ', ' ') : `No official ranking for ${GAMES[g]}`;
      const row = ([o, v], i) => `<a class="rrow" href="${orgHref(o)}"${tint(o)}><span class="rk ${i < 3 ? 'p' + (i + 1) : ''}">${i + 1}</span><span class="tm">${logo(o, '')}<span>${esc(ORGS[o].name)}</span></span><b>${money(Math.round(v))}</b><em>${wins[o] || 0} won, ${pods[o] || 0} podiums</em></a>`;
      out.innerHTML = `${podium(r.prize.map(([o, v]) => ({ org: o, name: ORGS[o].name, href: orgHref(o), val: money(Math.round(v)), x: `${wins[o] || 0} won, ${pods[o] || 0} podiums` })))}
        <section class="chart rank-card"><div class="rank-top"><div><h2>Prize money</h2><p class="note">${esc(why)}. Last 12 months, USD</p></div></div><div class="rlist cols2" data-rl></div></section>
        <div class="two-col level"><section class="chart"><h2>Titles won</h2><p class="note">Last 12 months</p>${bars(r.titles, v => v)}</section>
        <section class="chart"><h2>Podiums</h2><p class="note">Last 12 months</p>${bars(r.pods, v => v)}</section></div>`;
      pagedList($('[data-rl]', out), r.prize.map(row), 12, 'No prize money in the last 12 months.');
    }
    paint(out);
  };
  out.addEventListener('click', e => {
    const b = e.target.closest('[data-view] [data-v]');
    if (!b) return;
    const g = b.closest('[data-card]').dataset.card;
    if ((view[g] || 'teams') === b.dataset.v) return;
    view[g] = b.dataset.v;
    smooth(draw)();
  });
  G_ON = draw;
  draw();
}

// ----- one Valorant match, from VLR -----

// what both sides bring into a match: last five results and past meetings, from the matches on file
async function before(teams, game, time, same) {
  const all = await Matches.get(true);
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
// per-map rows for a match that isn't on VLR: Liquipedia's match popup from our copy of the event, else PandaScore's game winners
const nk = v => String(v || '').toLowerCase().replace(/esports|gaming|team/g, '').replace(/[^a-z0-9]/g, '');
async function mapsOf(m) {
  const [a, b] = m.teams;
  const orgA = a.org || orgByName(a.name), orgB = b.org || orgByName(b.name);
  const same = (p, t, org) => (org && p.org === org) || (nk(p.team) && nk(p.team) === nk(t.name)) || (nk(p.short) && nk(p.short) === nk(t.short || t.name));
  let rows = null, flip = false;
  if (m.tid) {
    const ids = [m.tid, ...[...TIDS].filter(id => id.startsWith(m.tid + '-'))].slice(0, 5);
    for (const doc of await Promise.all(ids.map(id => get('/data/t/' + id + '.json')))) {
      for (const sec of doc?.sections || []) {
        if (sec.kind !== 'bracket' || !sec.maps) continue;
        sec.games.forEach((g, i) => {
          if (!sec.maps[i]?.length) return;
          const straight = same(g[0], a, orgA) && same(g[1], b, orgB), crossed = same(g[0], b, orgB) && same(g[1], a, orgA);
          if (!straight && !crossed) return;
          const near = !sec.times?.[i] || Math.abs(sec.times[i] - m.time) < 18 * 3600;
          if (near && (!rows || sec.times?.[i])) { rows = sec.maps[i]; flip = crossed && !straight; }
        });
      }
    }
  }
  const name = t => named(t.org || orgByName(t.name), t.short || t.name);
  if (rows) {
    const list = rows.map(r => flip ? { ...r, a: r.b, b: r.a, w: r.w < 0 ? -1 : 1 - r.w } : r);
    return `<section class="chart maps-card"><h2>Maps</h2><div class="mp-list">${list.map((r, i) => `<div class="mp-row${r.w === 0 ? ' wl' : r.w === 1 ? ' wr' : ''}">
      <span class="mp-i">${i + 1}</span><span class="mp-s">${esc(r.a || (r.w === 0 ? 'W' : r.w === 1 ? 'L' : ''))}</span>
      <span class="mp-mid"><b>${esc(r.m || 'Map ' + (i + 1))}</b>${r.x || r.t ? `<span>${esc([r.x, r.t].filter(Boolean).join(', '))}</span>` : ''}</span>
      <span class="mp-s">${esc(r.b || (r.w === 1 ? 'W' : r.w === 0 ? 'L' : ''))}</span></div>`).join('')}</div>
      <div class="mp-key"><span>${name(a)}</span><span>${name(b)}</span></div></section>`;
  }
  if (m.games_won?.length) {
    return `<section class="chart maps-card"><h2>Games</h2><div class="mp-list">${m.games_won.map((g, i) => {
      const t = m.teams[g.w];
      return `<div class="mp-row${g.w === 0 ? ' wl' : g.w === 1 ? ' wr' : ''}"><span class="mp-i">${i + 1}</span><span class="mp-s">${g.w === 0 ? 'W' : 'L'}</span>
        <span class="mp-mid"><b>${t ? name(t) + ' won' : 'Game ' + (i + 1)}</b>${g.t ? `<span>${esc(g.t)}</span>` : ''}</span><span class="mp-s">${g.w === 1 ? 'W' : 'L'}</span></div>`;
    }).join('')}</div><div class="mp-key"><span>${name(a)}</span><span>${name(b)}</span></div></section>`;
  }
  if ((m.maps || []).length) return `<section class="map-sum"><div class="maps-list">${m.maps.map(mp => `<div><b>${esc(mp.map)}</b><span>${esc(mp.score.join(' - '))}</span></div>`).join('')}</div></section>`;
  return '';
}

async function plainMatch(k, headEl, bodyEl) {
  // tagged with our event copy, so the map rows can be found in it
  const all = tagEvents(await Matches.get(true), await load('tournaments'));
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
  const maps = await mapsOf(m);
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
    if (!m || m.error) { if (!last) headEl.innerHTML = `<div class="wrap page-head"><h1>Match</h1><p>Match details aren't loading right now, try again in a bit.</p></div>`; return; }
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
// no context menu, view-source or dev tools shortcuts outside text fields, and a warning in the console
// against pasting code there (people get talked into it)
const typing = e => e.target.closest?.('input, textarea, [contenteditable="true"]');
document.addEventListener('contextmenu', e => { if (!typing(e)) e.preventDefault(); });
document.addEventListener('keydown', e => {
  const k = (e.key || '').toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) || (mod && e.altKey && ['i', 'j', 'c'].includes(k)) || (mod && ['u', 's'].includes(k) && !typing(e))) e.preventDefault();
});
document.addEventListener('dragstart', e => { if (e.target.closest?.('img')) e.preventDefault(); });
console.log('%cStop', 'color:#E8475B;font:700 42px sans-serif');
console.log('%cThis is a browser tool for developers. If someone told you to paste something here, it is a scam and can take over your accounts.', 'font:16px sans-serif');
const header = $('.top');
if (header) addEventListener('scroll', () => header.classList.toggle('scrolled', scrollY > 8), { passive: true });

(async () => {
  const [titles, orgs, ts] = await Promise.all([load('titles'), load('org-index'), load('tournaments')]);
  GAMES = Object.fromEntries(titles.map(t => [t.id, t.name]));
  ORGS = Object.fromEntries(orgs.map(o => [o.slug, o]));
  TIDS = new Set(ts.map(t => t.id));
  titlePicker(titles, orgs, ts);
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
  const run = { rankings: rankingsPage, index: home, matches: matchesPage, tournaments: tournamentsPage, tournament: tournamentPage,
    orgs: orgsPage, org: orgPage, players: playersPage, player: playerPage, match: matchPage, transfers: transfersPage, stats: statsPage, compare: comparePage }[page];
  // the loader shows only if this takes a while (css waits before showing it)
  try { if (run) await run(); } finally { document.body.classList.remove('loading'); }
})();
