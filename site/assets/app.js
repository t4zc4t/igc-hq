// every page reads the same json files and draws from them
import { hbar, stacked, diverging, PALETTE } from './charts.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cache = {};
const get = path => cache[path] ??= fetch(path).then(r => r.ok ? r.json() : null).catch(() => null);
const load = name => get('/data/' + name + '.json').then(d => d || []);
const fid = (game, page) => game + '--' + page.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const params = new URLSearchParams(location.search);
const page = document.body.dataset.page;
let GAMES = {}, ORGS = {}, TIDS = new Set();

const IST = { timeZone: 'Asia/Kolkata' };
const day = ts => new Date(ts * 1000).toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short' });
const clock = ts => new Date(ts * 1000).toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hour12: false });
const dayKey = ts => new Date(ts * 1000).toLocaleDateString('en-CA', IST);
const isoDay = s => s && /^\d{4}-\d\d-\d\d$/.test(s) ? new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : (s || '');
const now = () => Date.now() / 1000;
const ago = ts => { const m = Math.round((now() - ts) / 60); return m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const empty = t => `<p class="empty">${esc(t)}</p>`;
const fill = (key, html) => { const el = $(`[data-list="${key}"]`); if (el) el.innerHTML = html; };

const gameTag = id => `<span class="game">${esc(GAMES[id] || id)}</span>`;
const initials = (name, short) => short || String(name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

function logo(slug, name = '', size = '') {
  const o = ORGS[slug];
  if (o?.logo) {
    const dark = o.logo_dark ? `<img class="l-dark" src="${esc(o.logo_dark)}" alt="" loading="lazy">` : '';
    return `<span class="logo has ${size}${o.logo_dark ? ' two' : ''}${o.logo_plate ? ' plate' : ''}"><img class="l-light" src="${esc(o.logo)}" alt="" loading="lazy">${dark}</span>`;
  }
  return `<span class="logo ${size}">${esc(initials(o?.name || name, o?.short))}</span>`;
}
const orgHref = slug => '/org?o=' + encodeURIComponent(slug);
const named = (slug, name) => slug && ORGS[slug] ? `<a href="${orgHref(slug)}">${esc(name || ORGS[slug].name)}</a>` : esc(name);
const eventLink = m => {
  const pg = (m.event_url || '').split('#')[0].split('liquipedia.net/')[1]?.split('/').slice(1).join('/');
  const id = pg ? fid(m.game, decodeURIComponent(pg)) : '';
  return TIDS.has(id) ? `<a href="/tournament?id=${encodeURIComponent(id)}">${esc(m.event)}</a>` : esc(m.event);
};

// ----- matches -----

const isLive = m => !m.done && m.time <= now() && now() - m.time < 6 * 3600;
const sideOf = (m, slug) => m.teams.findIndex(t => t.org === slug);

function matchCard(m) {
  const live = isLive(m);
  const side = t => {
    const cls = m.done ? (t.won ? ' won' : ' lost') : '';
    return `<div class="mc-side${cls}">${logo(t.org, t.name, 'm')}<span class="nm">${named(t.org, t.name)}</span><span class="sc">${esc(t.score)}</span></div>`;
  };
  return `<div class="mc${live ? ' live' : ''}">
    <div class="mc-top"><span>${live ? '<span class="dot"></span>LIVE' : `${day(m.time)} · ${clock(m.time)}`} · ${esc(GAMES[m.game] || m.game)}</span><span>${esc(m.format)}</span></div>
    ${side(m.teams[0])}${side(m.teams[1])}
    <div class="mc-foot">${eventLink(m)}</div>
  </div>`;
}

function miniMatch(m) {
  const live = isLive(m);
  const s = t => `<div class="side">${logo(t.org, t.name)}<span>${named(t.org, t.short || t.name)}</span></div>`;
  const sc = t => `<span class="sc ${m.done ? (t.won ? 'won' : 'lost') : ''}">${esc(m.done || live ? t.score : '')}</span>`;
  return `<div class="mini">${s(m.teams[0])}${sc(m.teams[0])}${s(m.teams[1])}${sc(m.teams[1])}
    <div class="meta"><span>${live ? '<span class="dot"></span>Live' : m.done ? day(m.time) : `${day(m.time)} ${clock(m.time)}`}</span><span>${esc(GAMES[m.game] || '')} · ${esc(m.event)}</span></div></div>`;
}

async function rail() {
  const matches = await load('matches');
  const next = matches.filter(m => !m.done).slice(0, 10);
  const done = matches.filter(m => m.done).slice(-10).reverse();
  const r = $('[data-rail]');
  if (r) r.innerHTML = `
    <section class="box"><div class="box-head"><h2>Live & upcoming</h2><a class="more" href="/schedule">Schedule</a></div>
      <div>${next.map(miniMatch).join('') || '<p class="empty" style="margin:10px">Nothing lined up</p>'}</div></section>
    <section class="box"><div class="box-head"><h2>Results</h2><a class="more" href="/matches?v=done">All</a></div>
      <div>${done.map(miniMatch).join('')}</div></section>`;
  const t = $('[data-ticker]');
  if (t) t.innerHTML = next.slice(0, 12).map(m => `<div class="tick${isLive(m) ? ' live' : ''}"><span class="when">${isLive(m) ? 'LIVE' : day(m.time) + ' ' + clock(m.time)} · ${esc(GAMES[m.game] || '')}</span><b>${esc(m.teams[0].short || m.teams[0].name)}</b><b>${esc(m.teams[1].short || m.teams[1].name)}</b></div>`).join('') || '';
}

// ----- shared controls -----

function gameChips(ids, onChange) {
  const el = $('[data-games]');
  if (!el) return () => '';
  let pick = params.get('g') || '';
  if (pick && !ids.includes(pick)) pick = '';
  el.innerHTML = [['', 'All'], ...ids.map(id => [id, GAMES[id] || id])]
    .map(([id, n]) => `<button class="chip${id === pick ? ' on' : ''}" type="button" data-g="${id}">${esc(n)}</button>`).join('');
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    pick = b.dataset.g;
    $$('.chip', el).forEach(c => c.classList.toggle('on', c === b));
    setParam('g', pick);
    onChange();
  });
  return () => pick;
}

function seg(name, onChange) {
  const box = $(`[data-seg="${name}"]`);
  if (!box) return () => '';
  const btns = $$('button', box);
  let val = params.get(name) && btns.some(b => b.dataset[name] === params.get(name)) ? params.get(name) : btns[0].dataset[name];
  const sync = () => btns.forEach(b => b.classList.toggle('on', b.dataset[name] === val));
  btns.forEach(b => b.addEventListener('click', () => { val = b.dataset[name]; sync(); setParam(name, val); onChange(); }));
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
    cur = b.dataset.tab; sync(); setParam('tab', cur); onPick(cur);
  });
  sync();
  onPick(cur);
}

function setParam(k, v) {
  const u = new URL(location);
  v ? u.searchParams.set(k, v) : u.searchParams.delete(k);
  history.replaceState(null, '', u);
}
const used = list => Object.keys(GAMES).filter(id => list.some(x => x.game === id || x.games?.includes(id)));

// ----- transfers and orgs -----

function moveRow(t) {
  const who = t.players.map(p => `<a href="/player?g=${t.game}&id=${encodeURIComponent(p.name)}">${esc(p.name)}</a>`).join(', ');
  const side = (team, org, role) => team ? `${named(org, team)}${role ? ` <span class="dim">(${esc(role)})</span>` : ''}` : `<span class="dim">${role ? esc(role) : 'No team'}</span>`;
  return `<div class="row move">${logo(t.to_org || t.from_org, t.to || t.from, 'm')}
    <div class="grow"><div class="t1">${who}</div><div class="t2">${side(t.from, t.from_org, t.from_role)}<span class="arrow">→</span>${side(t.to, t.to_org, t.to_role)}</div></div>
    <div class="right">${gameTag(t.game)}<span>${isoDay(t.date)}</span></div></div>`;
}

function orgCard(o) {
  return `<a class="oc${o.active ? '' : ' gone'}" href="${orgHref(o.slug)}">${logo(o.slug, o.name, 'm')}
    <div style="min-width:0"><div class="nm">${esc(o.name)}${o.short && o.short !== o.name ? ` <span class="dim">${esc(o.short)}</span>` : ''}</div>
    <div class="gm2">${o.games.map(g => esc(GAMES[g] || g)).join(' · ')}</div></div></a>`;
}

// win/loss of an org from our match list
function record(matches, slug, game) {
  let w = 0, l = 0;
  const form = [];
  for (const m of matches) {
    if (!m.done || (game && m.game !== game)) continue;
    const i = sideOf(m, slug);
    if (i < 0 || sideOf(m, slug) === -1) continue;
    const other = m.teams[1 - i];
    if (other.org === slug) continue;
    const won = m.teams[i].won;
    if (!won && !other.won) continue;
    won ? w++ : l++;
    form.push(won ? 'W' : 'L');
  }
  return { w, l, n: w + l, rate: w + l ? w / (w + l) : 0, form: form.slice(-10) };
}
const formStrip = f => `<span class="form">${f.map(x => `<i class="${x}">${x}</i>`).join('')}</span>`;

// ----- tournaments -----

function tCard(t) {
  const dates = [isoDay(t.start), isoDay(t.end)].filter(Boolean).join(' – ');
  return `<a class="tc" href="/tournament?id=${encodeURIComponent(t.id)}">
    <div style="display:flex;gap:6px;align-items:center">${gameTag(t.game)}${t.state === 'ongoing' ? '<span class="tag live">Live</span>' : ''}${t.tier ? `<span class="tag">Tier ${esc(t.tier)}</span>` : ''}</div>
    <h3>${esc(t.full || t.name)}</h3>
    <div class="facts"><span>${esc(dates)}</span>${t.prize ? `<span>${money(+t.prize)}</span>` : ''}${t.location ? `<span>${esc(t.location)}</span>` : ''}${t.teams ? `<span>${t.teams} teams</span>` : ''}</div>
    <div class="logos">${(t.orgs || []).slice(0, 12).map(s => logo(s)).join('')}</div></a>`;
}

const STAND = s => s.kind === 'br' || (s.kind === 'table' && s.rows.some(r => r.some(c => c.team)) && s.heads.some(h => /^(#|rank|place|pts|points|total points)$/i.test(h)));

function tableHtml(s) {
  const heads = s.heads;
  const rankCol = heads.findIndex(h => /^(#|place|rank)$/i.test(h));
  const rows = s.rows.map(r => {
    const mine = r.some(c => c.org);
    const tds = r.map((c, i) => {
      if (c.team) return `<td><span class="tm">${logo(c.org, c.team)}${named(c.org, c.team)}</span></td>`;
      const v = esc(c.v);
      if (i === rankCol) { const n = parseInt(c.v); return `<td class="rk ${n <= 3 ? 'p' + n : ''}">${v}</td>`; }
      return `<td class="${/^[-+$₹\d,.: ]+$/.test(c.v) && c.v ? 'n' : ''}">${v}</td>`;
    }).join('');
    return `<tr${mine ? ' class="mine"' : ''}>${tds}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="t"><thead><tr>${heads.map((h, i) => `<th>${esc(h || (/place points/i.test(heads[i + 1] || '') ? 'WWCD' : ''))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function brHtml(s) {
  const played = s.games.map((_, i) => s.rows.some(r => r.games[i] && (r.games[i][0] || r.games[i][1]))).map((v, i) => v ? i : -1).filter(i => i >= 0);
  const rows = s.rows.map(r => {
    const wwcd = r.games.filter(g => /^1(st)?$/.test(g[0])).length;
    const kills = r.games.reduce((a, g) => a + (parseInt(g[1]) || 0), 0);
    const n = parseInt(r.rank);
    return `<tr${r.org ? ' class="mine"' : ''}><td class="rk ${n <= 3 ? 'p' + n : ''}">${esc(r.rank)}</td>
      <td><span class="tm">${logo(r.org, r.team)}${named(r.org, r.team)}</span></td>
      <td class="n"><b>${esc(r.pts)}</b></td><td class="n">${wwcd}</td><td class="n">${kills}</td>
      <td><div class="games">${played.map(i => `<span class="gm${/^1(st)?$/.test(r.games[i][0]) ? ' w' : ''}" title="Game ${i + 1}: place ${esc(r.games[i][0])}, ${esc(r.games[i][1])} kills">${esc(r.games[i][0] || '-')}/${esc(r.games[i][1] || 0)}</span>`).join('')}</div></td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="t"><thead><tr><th>#</th><th>Team</th><th>Pts</th><th>WWCD</th><th>Kills</th><th>Games (place/kills)</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function bracketHtml(s) {
  const side = p => `<div class="mc-side${p.won ? ' won' : (p.score && !p.won ? ' lost' : '')}">${logo(p.org, p.team)}<span class="nm">${named(p.org, p.team)}</span><span class="sc">${esc(p.score)}</span></div>`;
  return `<div class="pad bracket">${s.games.map(g => `<div class="bm">${side(g[0])}${side(g[1])}</div>`).join('')}</div>`;
}

const sectionHtml = s => s.kind === 'br' ? brHtml(s) : s.kind === 'bracket' ? bracketHtml(s) : tableHtml(s);
const sectionBox = s => `<section class="box"><div class="box-head"><h2>${esc(s.title || 'Table')}</h2></div>${sectionHtml(s)}</section>`;

// best standings table to feature: the latest one that has scores
const scored = s => s.kind === 'br' ? s.rows.some(r => parseFloat(r.pts) > 0)
  : s.rows.some(r => r.some((c, i) => /^(pts|points|total points|match|w|wins)$/i.test(s.heads[i] || '') && /[1-9]/.test(c.v)));
function featureStanding(t) {
  const st = (t.sections || []).filter(STAND);
  const done = st.filter(scored);
  return (done.length ? done : st).slice(-1)[0];
}

// ----- pages -----

async function home() {
  const [matches, moves, ts, orgs] = await Promise.all([load('matches'), load('transfers'), load('tournaments'), load('orgs')]);
  const live = ts.filter(t => t.state === 'ongoing').sort((a, b) => (b.orgs?.length || 0) - (a.orgs?.length || 0));
  const top = live[0];
  if (top) {
    const t = await get('/data/t/' + top.id + '.json');
    const s = t && featureStanding(t);
    let tbl = '';
    if (s) {
      const short = { ...s, rows: s.rows.slice(0, 8) };
      tbl = s.kind === 'br' ? brHtml(short) : s.kind === 'bracket' ? bracketHtml(short) : tableHtml(short);
    }
    $('[data-feature]').innerHTML = `<section class="feature">
      <div class="feature-info"><div style="display:flex;gap:6px">${gameTag(top.game)}<span class="tag live">Live</span></div>
        <h2>${esc(top.full || top.name)}</h2>
        <div class="facts"><span>${esc(isoDay(top.start))} – ${esc(isoDay(top.end))}</span>${top.prize ? `<span>${money(+top.prize)}</span>` : ''}${top.location ? `<span>${esc(top.location)}</span>` : ''}<span>${top.orgs?.length || 0} Indian orgs</span></div>
        <div class="tc" style="padding:0;background:none;border:0"><div class="logos">${(top.orgs || []).slice(0, 14).map(o => logo(o, '', 'm')).join('')}</div></div>
        <a class="btn" href="/tournament?id=${encodeURIComponent(top.id)}">Full standings</a></div>
      <div class="feature-table">${tbl ? `<div class="box-head"><h2>${esc(s.title || 'Standings')}</h2></div>${tbl}` : '<p class="empty" style="margin:16px">Standings once games start</p>'}</div></section>`;
  }
  fill('t-now', live.slice(0, 6).map(t => `<a class="row" href="/tournament?id=${encodeURIComponent(t.id)}">${gameTag(t.game)}<div class="grow"><div class="t1">${esc(t.full || t.name)}</div><div class="t2">${esc(isoDay(t.start))} – ${esc(isoDay(t.end))} · ${t.orgs?.length || 0} Indian orgs</div></div><div class="right"><span class="tag live">Live</span></div></a>`).join('') || empty('No live tournaments right now.'));
  fill('moves', moves.slice(0, 7).map(moveRow).join('') || empty('No transfers yet.'));
  fill('results', matches.filter(m => m.done).slice(-6).reverse().map(matchCard).join('') || empty('No results yet.'));
  fill('orgs', orgs.filter(o => o.active).slice(0, 16).map(orgCard).join(''));
}

async function matchesPage() {
  const all = await load('matches');
  const draw = () => {
    const g = game(), done = when() === 'done';
    let list = all.filter(m => (!g || m.game === g) && !!m.done === done);
    if (done) list = list.reverse().slice(0, 150);
    fill('matches', list.map(matchCard).join('') || empty(done ? 'No results yet.' : 'Nothing lined up right now.'));
  };
  const game = gameChips(used(all), draw);
  const when = seg('v', draw);
  draw();
}

async function schedulePage() {
  const [all, ts] = await Promise.all([load('matches'), load('tournaments')]);
  const draw = () => {
    const g = game();
    const from = now() - 86400;
    const days = {};
    for (const m of all) {
      if ((g && m.game !== g) || m.time < from || m.time > now() + 21 * 86400) continue;
      (days[dayKey(m.time)] ??= { m: [], t: [] }).m.push(m);
    }
    for (const t of ts) {
      if (g && t.game !== g) continue;
      for (const [k, label] of [[t.start, 'Starts'], [t.end, 'Ends']]) {
        if (k && new Date(k) >= new Date(Date.now() - 86400000) && new Date(k) <= new Date(Date.now() + 21 * 86400000))
          (days[k] ??= { m: [], t: [] }).t.push([label, t]);
      }
    }
    const keys = Object.keys(days).sort();
    $('[data-list="days"]').innerHTML = keys.map(k => {
      const d = new Date(k + 'T00:00:00');
      const name = d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
      const tt = days[k].t.map(([l, t]) => `<a class="row" href="/tournament?id=${encodeURIComponent(t.id)}">${gameTag(t.game)}<div class="grow"><div class="t1">${esc(t.full || t.name)}</div></div><div class="right"><span class="tag">${l}</span></div></a>`).join('');
      return `<section class="day"><h2>${esc(name)} <span>${days[k].m.length} matches</span></h2>${tt ? `<div class="list" style="margin-bottom:8px">${tt}</div>` : ''}<div class="cards">${days[k].m.map(matchCard).join('')}</div></section>`;
    }).join('') || empty('Nothing on the calendar for the next three weeks.');
  };
  const game = gameChips(used(all), draw);
  draw();
}

async function tournamentsPage() {
  const [ts, events] = await Promise.all([load('tournaments'), load('events')]);
  const draw = () => {
    const g = game(), s = state();
    const list = ts.filter(t => (!g || t.game === g) && t.state === s)
      .sort((a, b) => s === 'completed' ? (b.end || '').localeCompare(a.end || '') : (b.orgs?.length || 0) - (a.orgs?.length || 0));
    fill('tournaments', list.map(tCard).join('') || empty('Nothing here right now.'));
    const copied = new Set(ts.flatMap(t => [t.full, t.name]));
    const more = events.filter(e => (!g || e.game === g) && e.state === s && !copied.has(e.name))
      .sort((a, b) => (b.india - a.india) || (a.start || '').localeCompare(b.start || '')).slice(0, 40);
    fill('events', more.map(e => `<div class="row">${gameTag(e.game)}<div class="grow"><div class="t1">${esc(e.name)}</div><div class="t2">${[isoDay(e.start) + ' – ' + isoDay(e.end), /^\d$/.test(e.tier) ? 'Tier ' + e.tier : e.tier, e.country, +e.prize ? money(+e.prize) : ''].filter(Boolean).map(esc).join(' · ')}</div></div><div class="right">${e.india ? '<span class="tag in">India</span>' : ''}</div></div>`).join('') || empty('No other events.'));
  };
  const game = gameChips(used([...ts, ...events]), draw);
  const state = seg('s', draw);
  draw();
}

async function tournamentPage() {
  const id = params.get('id') || '';
  const t = await get('/data/t/' + id + '.json');
  if (!t) { $('[data-t-head]').innerHTML = `<div class="page-head"><div><h1>Not found</h1><p class="sub">We don't keep a copy of this one.</p></div></div>`; return; }
  document.title = (t.full || t.name) + ' · IGC HQ';
  const ts = await load('tournaments');
  const meta = ts.find(x => x.id === id) || t;
  const dates = [isoDay(t.start), isoDay(t.end)].filter(Boolean).join(' – ');
  const kv = [[dates, 'Dates'], [t.prize ? money(+t.prize) : '', 'Prize pool'], [t.tier ? 'Tier ' + t.tier : '', 'Tier'],
    [t.location, 'Location'], [t.organizer, 'Organizer'], [t.teams?.length || '', 'Teams'], [meta.orgs?.length || '', 'Indian orgs']].filter(x => x[0]);
  $('[data-t-head]').innerHTML = `<section class="t-head"><div>
      <div style="display:flex;gap:6px">${gameTag(t.game)}${meta.state === 'ongoing' ? '<span class="tag live">Live</span>' : `<span class="tag">${esc(meta.state)}</span>`}</div>
      <h1 style="margin-top:8px">${esc(t.full || t.name)}</h1>
      <div class="kv">${kv.map(([v, k]) => `<div><b>${esc(v)}</b><span>${k}</span></div>`).join('')}</div></div>
      <div class="src">Updated ${ago(t.fetched)}<br>Source: <a href="${esc(t.url)}" rel="noopener" target="_blank">Liquipedia</a></div></section>`;
  const secs = t.sections || [];
  const stand = secs.filter(STAND), br = secs.filter(s => s.kind === 'bracket');
  const prize = secs.filter(s => s.kind === 'prize' || /prize/i.test(s.title));
  const other = secs.filter(s => !stand.includes(s) && !br.includes(s) && !prize.includes(s));
  const list = [];
  if (stand.length) list.push(['standings', 'Standings']);
  if (br.length) list.push(['bracket', 'Bracket']);
  if (t.teams?.length) list.push(['teams', 'Teams']);
  if (prize.length) list.push(['prize', 'Prize pool']);
  if (other.length) list.push(['more', 'More']);
  if (!list.length) list.push(['teams', 'Teams']);
  const body = $('[data-t-body]');
  tabs(list, tab => {
    if (tab === 'standings') {
      const pick = stand.indexOf(featureStanding(t));
      body.innerHTML = `${stand.length > 1 ? `<div class="chips" data-stage style="margin-bottom:12px">${stand.map((s, i) => `<button class="chip${i === pick ? ' on' : ''}" type="button" data-i="${i}">${esc(s.title || 'Stage ' + (i + 1))}</button>`).join('')}</div>` : ''}<div data-stage-body>${sectionBox(stand[pick] || stand[0])}</div>`;
      $('[data-stage]')?.addEventListener('click', e => {
        const b = e.target.closest('[data-i]');
        if (!b) return;
        $$('[data-stage] .chip').forEach(c => c.classList.toggle('on', c === b));
        $('[data-stage-body]').innerHTML = sectionBox(stand[+b.dataset.i]);
      });
      return;
    }
    else if (tab === 'bracket') body.innerHTML = br.map(sectionBox).join('');
    else if (tab === 'prize') body.innerHTML = prize.map(sectionBox).join('');
    else if (tab === 'more') body.innerHTML = other.map(sectionBox).join('');
    else body.innerHTML = `<section class="box"><div class="box-head"><h2>Teams</h2></div><div class="pad teamcards">${(t.teams || []).slice().sort((a, b) => !!b.org - !!a.org).map(c => `<div class="teamcard"><div class="tm">${logo(c.org, c.team, 'm')}${named(c.org, c.team)}</div>${c.label ? `<span class="tag" style="width:fit-content">${esc(c.label)}</span>` : ''}<div class="ppl">${c.roster.map(p => `<a href="/player?g=${t.game}&id=${encodeURIComponent(p)}">${esc(p)}</a>`).join(', ')}</div></div>`).join('') || empty('Teams not announced yet.')}</div></section>`;
    $$('.box', body).forEach(b => b.style.marginBottom = '16px');
  });
}

async function orgsPage() {
  const all = await load('orgs');
  const search = $('[data-search]'), gone = $('[data-gone]');
  search.value = params.get('q') || '';
  const draw = () => {
    const g = game(), q = search.value.trim().toLowerCase();
    const list = all.filter(o => (gone.checked || o.active) && (!g || o.games.includes(g)) &&
      (!q || o.name.toLowerCase().includes(q) || o.short?.toLowerCase() === q || o.teams.some(t => t.name.toLowerCase().includes(q))));
    fill('orgs-all', list.map(orgCard).join('') || empty('No team matches that.'));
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
  const slug = params.get('o');
  const [orgs, matches, moves, stats, ts] = await Promise.all([load('orgs'), load('matches'), load('transfers'), get('/data/stats.json'), load('tournaments')]);
  const o = orgs.find(x => x.slug === slug);
  if (!o) { $('[data-o-head]').innerHTML = `<div class="page-head"><div><h1>Team not found</h1></div></div>`; return; }
  document.title = o.name + ' · IGC HQ';
  const docs = await Promise.all(o.teams.map(t => t.page ? get('/data/teams/' + fid(t.game, t.page) + '.json') : null));
  const rec = record(matches, slug);
  const players = new Set();
  o.teams.forEach((t, i) => (docs[i]?.roster || t.roster || []).forEach(p => players.add((p.id || p.name || '').toLowerCase())));
  const year = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const results = o.teams.flatMap((t, i) => (docs[i]?.results || []).map(r => ({ ...r, game: t.game }))).sort((a, b) => b.date.localeCompare(a.date));
  const prize = Object.values(stats?.prize?.[slug] || {}).reduce((a, b) => a + b, 0);
  $('[data-o-head]').innerHTML = `<section class="o-head">${logo(slug, o.name, 'xl')}
    <div><h1>${esc(o.name)}</h1><div class="sub">${o.short ? esc(o.short) + ' · ' : ''}${o.active ? 'Indian org' : 'Disbanded'}</div>
      <div class="chips">${o.games.map(gameTag).join('')}</div></div>
    <div class="stat-row"><div class="stat"><b>${o.games.length}</b><span>Titles</span></div><div class="stat"><b>${players.size}</b><span>Players</span></div>
      <div class="stat"><b>${rec.n ? Math.round(rec.rate * 100) + '%' : '-'}</b><span>Win rate</span></div><div class="stat"><b>${prize ? money(prize) : '-'}</b><span>Prize, 12 mo</span></div></div></section>`;
  const mine = matches.filter(m => sideOf(m, slug) >= 0);
  const body = $('[data-o-body]');
  const live = ts.filter(t => t.state !== 'completed' && t.orgs?.includes(slug));
  tabs([['overview', 'Overview'], ['rosters', 'Rosters'], ['matches', 'Matches'], ['results', 'Results'], ['transfers', 'Transfers']], tab => {
    if (tab === 'overview') {
      const per = o.games.map(g => ({ g, r: record(matches, slug, g) })).filter(x => x.r.n);
      body.innerHTML = `<div class="grid-2">
        <section class="box"><div class="box-head"><h2>Form</h2><span class="more">${rec.w}W ${rec.l}L</span></div><div class="pad">${rec.form.length ? formStrip(rec.form) : '<span class="dim">No finished matches yet</span>'}</div>
          ${per.length ? `<div class="chart">${hbar(per.map(x => ({ label: GAMES[x.g], value: Math.round(x.r.rate * 100), note: `${x.r.w}-${x.r.l}` })), v => v + '%', 100)}</div>` : ''}</section>
        <section class="box"><div class="box-head"><h2>Playing now</h2></div><div class="list">${live.map(t => `<a class="row" href="/tournament?id=${encodeURIComponent(t.id)}">${gameTag(t.game)}<div class="grow"><div class="t1">${esc(t.full || t.name)}</div><div class="t2">${esc(isoDay(t.start))} – ${esc(isoDay(t.end))}</div></div>${t.state === 'ongoing' ? '<span class="tag live">Live</span>' : ''}</a>`).join('') || empty('Not in a tournament we follow right now.')}</div></section>
      </div>
      <section class="box" style="margin-top:16px"><div class="box-head"><h2>Next and last matches</h2></div><div class="pad cards">${[...mine.filter(m => !m.done).slice(0, 3), ...mine.filter(m => m.done).slice(-6).reverse()].map(matchCard).join('') || empty('No matches yet.')}</div></section>
      <section class="box" style="margin-top:16px"><div class="box-head"><h2>Best recent finishes</h2></div>${resultsTable(results.filter(r => r.date >= year).sort((a, b) => (parseInt(a.place) || 99) - (parseInt(b.place) || 99)).slice(0, 6))}</section>`;
    } else if (tab === 'rosters') {
      body.innerHTML = `<div class="squads">${o.teams.map((t, i) => {
        const d = docs[i];
        const roster = d?.roster?.length ? d.roster : (t.roster || []).map(p => ({ id: p.name, role: p.role, joined: p.since }));
        const staff = d?.staff || [];
        const links = Object.entries(t.links || {}).filter(([k]) => LINKS[k]).map(([k, v]) => `<a href="${esc(LINKS[k](v))}" target="_blank" rel="noopener">${LINK_NAMES[k]}</a>`).join('');
        return `<section class="box"><div class="box-head">${gameTag(t.game)}<h2>${esc(t.name)}</h2>${t.disbanded ? '<span class="more">Disbanded</span>' : ''}</div>
          <div class="pad"><div class="ppl-list">${roster.map(p => `<a href="/player?g=${t.game}&id=${encodeURIComponent(p.id)}"><b>${esc(p.id)}</b><span class="dim">${esc(p.role || '')} ${p.joined ? 'since ' + esc(p.joined.slice(0, 7)) : ''}</span></a>`).join('') || '<div class="dim">No roster on record</div>'}</div>
          ${staff.length ? `<div class="ppl-list" style="margin-top:10px">${staff.slice(0, 6).map(p => `<div><span>${esc(p.id)}</span><span class="dim">${esc(p.role)}</span></div>`).join('')}</div>` : ''}
          ${links ? `<div class="links" style="margin-top:10px">${links}</div>` : ''}</div></section>`;
      }).join('')}</div>`;
    } else if (tab === 'matches') {
      body.innerHTML = `<div class="cards">${[...mine.filter(m => !m.done), ...mine.filter(m => m.done).reverse()].map(matchCard).join('') || empty('No matches yet.')}</div>`;
    } else if (tab === 'results') {
      body.innerHTML = `<section class="box">${resultsTable(results)}</section>`;
    } else {
      body.innerHTML = `<div class="list">${moves.filter(t => t.from_org === slug || t.to_org === slug).map(moveRow).join('') || empty('No moves in the last two months.')}</div>`;
    }
  });
}

function resultsTable(rows) {
  if (!rows.length) return empty('No results on record yet.');
  return `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Title</th><th>Place</th><th>Tournament</th><th>Tier</th><th>Result</th><th>Prize</th></tr></thead><tbody>${rows.map(r => {
    const n = parseInt(r.place);
    return `<tr><td>${esc(r.date)}</td><td>${gameTag(r.game)}</td><td class="rk ${n <= 3 ? 'p' + n : ''}">${esc(r.place)}</td><td>${esc(r.event)}</td><td>${esc(r.tier)}</td><td>${esc(r.result)}</td><td class="n">${esc(r.prize)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

async function playersPage() {
  const all = await load('players');
  const search = $('[data-search]');
  search.value = params.get('q') || '';
  const draw = () => {
    const g = game(), q = search.value.trim().toLowerCase();
    const list = all.filter(p => (!g || p.game === g) && (!q || p.id.toLowerCase().includes(q) || p.team.toLowerCase().includes(q)))
      .sort((a, b) => (!!b.org - !!a.org) || a.id.localeCompare(b.id)).slice(0, 400);
    fill('players', list.map(p => `<a class="pc" href="/player?g=${p.game}&id=${encodeURIComponent(p.id)}"><b>${esc(p.id)}</b><span>${p.team ? esc(p.team) : 'Free agent'} · ${esc(GAMES[p.game] || p.game)}</span>${p.role ? `<span>${esc(p.role)}</span>` : ''}</a>`).join('') || empty('No player matches that.'));
  };
  const game = gameChips(used(all), draw);
  search.addEventListener('input', draw);
  draw();
}

async function playerPage() {
  const all = await load('players');
  const g = params.get('g'), id = (params.get('id') || '').toLowerCase();
  const p = all.find(x => x.game === g && x.id.toLowerCase() === id) || all.find(x => x.id.toLowerCase() === id);
  if (!p) { $('[data-p-head]').innerHTML = `<div class="page-head"><div><h1>${esc(params.get('id') || 'Player')}</h1><p class="sub">Not on an Indian roster we follow.</p></div></div>`; return; }
  document.title = p.id + ' · IGC HQ';
  const others = all.filter(x => x.id.toLowerCase() === p.id.toLowerCase() && x !== p);
  $('[data-p-head]').innerHTML = `<section class="o-head">${logo(p.org, p.team, 'xl')}
    <div><h1>${esc(p.id)}</h1><div class="sub">${p.team ? named(p.org, p.team) : 'Free agent'}${p.role ? ' · ' + esc(p.role) : ''}</div><div class="chips">${gameTag(p.game)}${others.map(x => gameTag(x.game)).join('')}</div></div>
    <div class="stat-row"><div class="stat"><b>${p.joined ? esc(p.joined.slice(0, 7)) : '-'}</b><span>Joined team</span></div><div class="stat"><b>${p.moves.length}</b><span>Moves logged</span></div></div></section>`;
  $('[data-p-body]').innerHTML = `<section class="box"><div class="box-head"><h2>Moves</h2><span class="more">Last two years</span></div><div class="list">${p.moves.map(([date, from, fo, to, too, role]) => `<div class="row move">${logo(too || fo, to || from, 'm')}<div class="grow"><div class="t1">${from ? named(fo, from) : '<span class="dim">No team</span>'}<span class="arrow">→</span>${to ? named(too, to) : '<span class="dim">No team</span>'}</div>${role ? `<div class="t2">${esc(role)}</div>` : ''}</div><div class="right"><span>${isoDay(date)}</span></div></div>`).join('') || empty('No moves logged.')}</div></section>`;
}

async function transfersPage() {
  const all = await load('transfers');
  const draw = () => {
    const g = game();
    fill('transfers', all.filter(t => !g || t.game === g).map(moveRow).join('') || empty('No transfers here yet.'));
  };
  const game = gameChips(used(all), draw);
  draw();
}

async function statsPage() {
  const [stats, matches, orgs] = await Promise.all([get('/data/stats.json'), load('matches'), load('orgs')]);
  const box = (title, inner, note = '') => `<section class="box"><div class="box-head"><h2>${esc(title)}</h2>${note ? `<span class="more">${esc(note)}</span>` : ''}</div>${inner}</section>`;
  const name = s => ORGS[s]?.short || ORGS[s]?.name || s;
  const draw = () => {
    const g = game();
    const ids = Object.keys(GAMES).filter(id => !g || id === g);
    const months = stats?.months || [];
    const series = ids.map((id, i) => ({ label: GAMES[id], color: PALETTE[Object.keys(GAMES).indexOf(id) % PALETTE.length], values: months.map(m => stats.moves_by_month?.[m]?.[id] || 0) })).filter(s => s.values.some(Boolean));
    const recs = orgs.filter(o => o.active).map(o => ({ o, r: record(matches, o.slug, g) })).filter(x => x.r.n >= 5).sort((a, b) => b.r.rate - a.r.rate).slice(0, 12);
    const prize = Object.entries(stats?.prize || {}).map(([s, by]) => [s, Object.entries(by).filter(([gg]) => !g || gg === g).reduce((a, [, v]) => a + v, 0)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 12);
    const flow = Object.entries(stats?.flow || {}).filter(([s]) => !g || ORGS[s]?.games.includes(g)).sort((a, b) => (b[1].in + b[1].out) - (a[1].in + a[1].out)).slice(0, 12);
    const pod = Object.entries(stats?.podiums || {}).sort((a, b) => b[1] - a[1]).slice(0, 12);
    const per = ids.map(id => ({ label: GAMES[id], value: matches.filter(m => m.game === id && m.done).length })).filter(x => x.value).sort((a, b) => b.value - a.value);
    $('[data-charts]').innerHTML = [
      box('Transfer market by month', series.length ? `<div class="chart">${stacked(months.map(m => new Date(m + '-01').toLocaleDateString('en-IN', { month: 'short' })), series)}</div><div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}</div>` : empty('No moves yet.'), 'Players moved'),
      box('Best win rates', recs.length ? `<div class="chart">${hbar(recs.map(x => ({ label: x.o.short || x.o.name, value: Math.round(x.r.rate * 100), note: `${x.r.w}-${x.r.l}`, href: orgHref(x.o.slug) })), v => v + '%', 100)}</div>` : empty('Not enough matches yet.'), 'Min. 5 matches'),
      box('Prize money, last 12 months', prize.length ? `<div class="chart">${hbar(prize.map(([s, v]) => ({ label: name(s), value: Math.round(v), href: orgHref(s) })), money)}</div>` : empty('Prize data fills in as team pages are copied.'), 'USD'),
      box('Busiest in the market', flow.length ? `<div class="chart">${diverging(flow.map(([s, f]) => ({ label: name(s), a: f.out, b: f.in })), 'Out', 'In')}</div>` : empty('No moves yet.'), 'Last 6 months'),
      box('Most podiums', pod.length ? `<div class="chart">${hbar(pod.map(([s, v]) => ({ label: name(s), value: v, href: orgHref(s) })), v => v)}</div>` : empty('Fills in as team pages are copied.'), 'Top 3 finishes, 12 months'),
      box('Matches played by title', per.length ? `<div class="chart">${hbar(per, v => v)}</div>` : empty('No matches yet.'), 'In our data'),
    ].join('');
  };
  const game = gameChips(Object.keys(GAMES), draw);
  draw();
}

async function comparePage() {
  const [orgs, matches, stats, moves] = await Promise.all([load('orgs'), load('matches'), get('/data/stats.json'), load('transfers')]);
  const act = orgs.filter(o => o.active).sort((a, b) => a.name.localeCompare(b.name));
  let a = params.get('a') || 'godlike', b = params.get('b') || 's8ul';
  const opts = cur => act.map(o => `<option value="${o.slug}"${o.slug === cur ? ' selected' : ''}>${esc(o.name)}</option>`).join('');
  $('[data-pick]').innerHTML = `<select data-a aria-label="First team">${opts(a)}</select><span class="vs">VS</span><select data-b aria-label="Second team">${opts(b)}</select>`;
  const draw = () => {
    const A = ORGS[a], B = ORGS[b];
    if (!A || !B) return;
    const ra = record(matches, a), rb = record(matches, b);
    const prize = s => Object.values(stats?.prize?.[s] || {}).reduce((x, y) => x + y, 0);
    const flow = s => stats?.flow?.[s] || { in: 0, out: 0 };
    const h2h = matches.filter(m => m.done && sideOf(m, a) >= 0 && sideOf(m, b) >= 0);
    const h2hW = s => h2h.filter(m => m.teams[sideOf(m, s)].won).length;
    const rows = [
      ['Titles', A.games.length, B.games.length, 1],
      ['Matches played', ra.n, rb.n, 0],
      ['Win rate', ra.n ? Math.round(ra.rate * 100) : 0, rb.n ? Math.round(rb.rate * 100) : 0, 1, '%'],
      ['Wins', ra.w, rb.w, 1],
      ['Podiums, 12 mo', stats?.podiums?.[a] || 0, stats?.podiums?.[b] || 0, 1],
      ['Prize, 12 mo', Math.round(prize(a)), Math.round(prize(b)), 1, '$'],
      ['Signed, 6 mo', flow(a).in, flow(b).in, 0],
      ['Left, 6 mo', flow(a).out, flow(b).out, 0],
      ['Head to head', h2hW(a), h2hW(b), 1],
    ];
    const fmt = (v, u) => u === '$' ? money(v) : v + (u || '');
    const shared = A.games.filter(g => B.games.includes(g));
    const both = shared.filter(g => record(matches, a, g).n || record(matches, b, g).n);
    const rec2 = (s, g) => { const r = record(matches, s, g); return r.n ? `${r.w}-${r.l}` : 'no games'; };
    $('[data-compare]').innerHTML = `<section class="box">
      <div class="cmp-head"><div><h2>${esc(A.name)}</h2>${logo(a, '', 'l')}</div><span class="vs dim">VS</span><div>${logo(b, '', 'l')}<h2>${esc(B.name)}</h2></div></div>
      <div class="cmp">${rows.map(([k, x, y, more, u]) => `<div class="a num ${more && x > y ? 'best' : ''}">${fmt(x, u)}</div><div class="k">${k}</div><div class="num ${more && y > x ? 'best' : ''}">${fmt(y, u)}</div>`).join('')}
        <div class="a">${formStrip(ra.form)}</div><div class="k">Form</div><div>${formStrip(rb.form)}</div></div></section>
      ${both.length ? `<section class="box" style="margin-top:16px"><div class="box-head"><h2>Win rate by shared title</h2></div><div class="chart">${hbar(both.flatMap(g => [
        { label: GAMES[g], value: Math.round(record(matches, a, g).rate * 100), note: rec2(a, g), color: 'var(--red)' },
        { label: '', value: Math.round(record(matches, b, g).rate * 100), note: rec2(b, g), color: 'var(--teal)' }]), v => v + '%', 100)}</div>
        <div class="legend"><span><i style="background:var(--red)"></i>${esc(A.name)}</span><span><i style="background:var(--teal)"></i>${esc(B.name)}</span></div></section>` : ''}
      <section class="box" style="margin-top:16px"><div class="box-head"><h2>Meetings</h2></div><div class="pad cards">${h2h.slice().reverse().map(matchCard).join('') || empty('They haven\'t met in our data yet.')}</div></section>`;
  };
  $('[data-a]').addEventListener('change', e => { a = e.target.value; setParam('a', a); draw(); });
  $('[data-b]').addEventListener('change', e => { b = e.target.value; setParam('b', b); draw(); });
  draw();
}

(async () => {
  const [titles, orgs, ts] = await Promise.all([load('titles'), load('orgs'), load('tournaments')]);
  GAMES = Object.fromEntries(titles.map(t => [t.id, t.name]));
  ORGS = Object.fromEntries(orgs.map(o => [o.slug, o]));
  TIDS = new Set(ts.map(t => t.id));
  rail();
  const run = { index: home, matches: matchesPage, schedule: schedulePage, tournaments: tournamentsPage, tournament: tournamentPage,
    orgs: orgsPage, org: orgPage, players: playersPage, player: playerPage, transfers: transfersPage, stats: statsPage, compare: comparePage }[page];
  if (run) run();
})();
