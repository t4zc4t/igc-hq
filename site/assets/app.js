// every page reads the same few json files and draws its lists from them
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const cache = {};
const load = name => cache[name] ??= fetch('/data/' + name + '.json').then(r => r.ok ? r.json() : []).catch(() => []);

const params = new URLSearchParams(location.search);
const page = document.body.dataset.page;
let GAMES = {};
let ORGS = {};

const IST = { timeZone: 'Asia/Kolkata' };
const day = ts => new Date(ts * 1000).toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short' });
const clock = ts => new Date(ts * 1000).toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hour12: false });
const isoDay = s => s ? new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
const now = () => Date.now() / 1000;
const year = s => (String(s || '').match(/(19|20)\d\d/) || [''])[0];

const gameTag = id => `<span class="game">${esc(GAMES[id] || id)}</span>`;
const initials = (name, short) => short || name.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
function mark(o, cls = '') {
  if (o?.logo) {
    const dark = o.logo_dark ? `<img class="lg-dark" src="${esc(o.logo_dark)}" alt="" loading="lazy">` : '';
    return `<span class="mark logo${o.logo_dark ? ' two' : ''}${o.logo_plate ? ' plate' : ''} ${cls}"><img class="lg-light" src="${esc(o.logo)}" alt="" loading="lazy">${dark}</span>`;
  }
  return `<span class="mark ${cls}">${esc(initials(o?.name || '?', o?.short))}</span>`;
}
const orgLink = (slug, name) => slug ? `<a class="org" href="/org?o=${encodeURIComponent(slug)}">${esc(name)}</a>` : esc(name);
const empty = text => `<p class="empty">${esc(text)}</p>`;

// ----- rows -----

function matchRow(m) {
  const [a, b] = m.teams;
  const live = !m.done && m.time <= now();
  const scored = a.score !== '' || b.score !== '';
  const mid = scored ? `${esc(a.score || 0)} : ${esc(b.score || 0)}` : 'vs';
  const side = (t, right) => {
    const logo = ORGS[t.org] ? mark(ORGS[t.org], 'tiny') : '';
    return `<span class="m-team${right ? ' r' : ''}${m.done ? (t.won ? ' won' : ' beaten') : ''}">${right ? '' : logo}<span>${orgLink(t.org, t.name)}</span>${right ? logo : ''}</span>`;
  };
  return `<div class="row m-row${a.org || b.org ? ' ind' : ''}">
    <span class="when">${day(m.time)} <span class="clock">${clock(m.time)}</span></span>
    <div class="m-vs">${side(a, true)}<span class="m-score${live ? ' live' : ''}">${live && !scored ? 'Live' : mid}</span>${side(b)}</div>
    <div class="m-right">${gameTag(m.game)}<span class="sub">${m.event_url ? `<a href="${esc(m.event_url)}" target="_blank" rel="noopener">${esc(m.event)}</a>` : esc(m.event)}${m.format ? ' · ' + esc(m.format) : ''}</span></div>
  </div>`;
}

function moveRow(t) {
  const who = t.players.map(p => esc(p.name) + (p.flag === 'in' ? '<span class="flag">IN</span>' : '')).join(', ');
  const side = (team, org, role) => team ? orgLink(org, team) + (role ? ` <span class="sub">(${esc(role)})</span>` : '') : `<span class="none">${role ? esc(role) : 'No team'}</span>`;
  return `<div class="row t-row${t.from_org || t.to_org ? ' ind' : ''}">
    <span class="when">${isoDay(t.date)}</span>
    <div><div class="t-who">${who}</div><div class="t-move">${side(t.from, t.from_org, t.from_role)}<span class="arrow">→</span>${side(t.to, t.to_org, t.to_role)}</div></div>
    <div class="m-right">${gameTag(t.game)}${t.source ? `<a class="sub" href="${esc(t.source)}" target="_blank" rel="noopener">Source</a>` : ''}</div>
  </div>`;
}

function eventRow(e) {
  const dates = [isoDay(e.start), isoDay(e.end)].filter(Boolean).join(' – ');
  return `<div class="row e-row${e.india ? ' ind' : ''}">
    <span class="when">${dates}</span>
    <div><a class="e-name" href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.name)}</a>
      <div class="sub">${[/^\d$/.test(e.tier) ? 'Tier ' + e.tier : e.tier, e.country, Number(e.prize) ? '$' + Number(e.prize).toLocaleString('en-US') : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
    <div class="m-right"><div class="tags">${e.india ? '<span class="tag in">India</span>' : ''}${e.state === 'ongoing' ? '<span class="tag on">Live</span>' : ''}${gameTag(e.game)}</div></div>
  </div>`;
}

function orgCard(o) {
  return `<a class="org-card${o.active ? '' : ' gone'}" href="/org?o=${encodeURIComponent(o.slug)}">
    <div class="org-top">${mark(o)}<span class="org-name">${esc(o.name)}${o.short && o.short !== o.name ? ` <span class="dim">${esc(o.short)}</span>` : ''}</span></div>
    <div class="org-games">${o.games.map(gameTag).join('')}</div>
  </a>`;
}

// ----- shared controls -----

function gameChips(ids, onChange) {
  const box = $('[data-games]');
  if (!box) return () => '';
  let pick = params.get('g') || '';
  if (pick && !ids.includes(pick)) pick = '';
  box.innerHTML = [['', 'All'], ...ids.map(id => [id, GAMES[id] || id])]
    .map(([id, n]) => `<button class="chip${id === pick ? ' on' : ''}" type="button" data-g="${id}">${esc(n)}</button>`).join('');
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    pick = b.dataset.g;
    $$('.chip', box).forEach(c => c.classList.toggle('on', c === b));
    const u = new URL(location);
    pick ? u.searchParams.set('g', pick) : u.searchParams.delete('g');
    history.replaceState(null, '', u);
    onChange();
  });
  return () => pick;
}

function seg(attr, onChange) {
  const btns = $$(`[data-${attr}]`);
  let val = btns.find(b => b.classList.contains('on'))?.dataset[attr];
  btns.forEach(b => b.addEventListener('click', () => {
    val = b.dataset[attr];
    btns.forEach(x => x.classList.toggle('on', x === b));
    onChange();
  }));
  return () => val;
}

const fill = (key, html) => { const el = $(`[data-list="${key}"]`); if (el) el.innerHTML = html; };
const usedGames = list => Object.keys(GAMES).filter(id => list.some(x => x.game === id || x.games?.includes(id)));

// ----- pages -----

async function home() {
  const [matches, moves, events, orgs] = await Promise.all([load('matches'), load('transfers'), load('events'), load('orgs')]);
  const next = matches.filter(m => !m.done).slice(0, 6);
  fill('next', next.length ? next.map(matchRow).join('') : empty('No matches lined up right now.'));
  fill('moves', moves.slice(0, 6).map(moveRow).join('') || empty('No transfers yet.'));
  const rank = e => e.state === 'ongoing' ? 0 : 1;
  const live = events.filter(e => e.state !== 'completed').sort((a, b) => (b.india - a.india) || (rank(a) - rank(b)) || a.start.localeCompare(b.start));
  fill('events', live.slice(0, 6).map(eventRow).join('') || empty('No events right now.'));
  fill('orgs', orgs.filter(o => o.active).slice(0, 12).map(orgCard).join(''));
  const month = new Date().toISOString().slice(0, 7);
  $('[data-stats]').innerHTML = [
    [orgs.filter(o => o.active).length, 'Indian orgs'],
    [Object.keys(GAMES).length, 'Titles'],
    [moves.filter(t => t.date.startsWith(month)).length, 'Moves this month'],
    [matches.filter(m => !m.done).length, 'Matches lined up'],
  ].map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('');
}

async function matchesPage() {
  const all = await load('matches');
  const draw = () => {
    const g = game(), done = when() === 'done';
    let list = all.filter(m => (!g || m.game === g) && m.done === done);
    if (done) list = list.reverse();
    fill('matches', list.map(matchRow).join('') || empty(done ? 'No results yet.' : 'No matches lined up right now.'));
  };
  const game = gameChips(usedGames(all), draw);
  const when = seg('when', draw);
  draw();
}

async function transfersPage() {
  const all = await load('transfers');
  const draw = () => {
    const g = game();
    fill('transfers', all.filter(t => !g || t.game === g).map(moveRow).join('') || empty('No transfers here yet.'));
  };
  const game = gameChips(usedGames(all), draw);
  draw();
}

async function eventsPage() {
  const all = await load('events');
  const draw = () => {
    const g = game(), s = state();
    const list = all.filter(e => (!g || e.game === g) && e.state === s)
      .sort((a, b) => (b.india - a.india) || (s === 'completed' ? b.end.localeCompare(a.end) : a.start.localeCompare(b.start)));
    fill('events-all', list.map(eventRow).join('') || empty('Nothing here right now.'));
  };
  const game = gameChips(usedGames(all), draw);
  const state = seg('state', draw);
  draw();
}

async function orgsPage() {
  const all = await load('orgs');
  const search = $('[data-search]'), gone = $('[data-gone]');
  const draw = () => {
    const g = game(), q = search.value.trim().toLowerCase();
    const list = all.filter(o => (gone.checked || o.active) && (!g || o.games.includes(g)) &&
      (!q || o.name.toLowerCase().includes(q) || o.short?.toLowerCase() === q || o.teams.some(t => t.name.toLowerCase().includes(q))));
    fill('orgs-all', list.map(orgCard).join('') || empty('No org matches that.'));
  };
  const game = gameChips(usedGames(all), draw);
  search.addEventListener('input', draw);
  gone.addEventListener('change', draw);
  draw();
}

const LINKS = {
  website: v => v,
  twitter: v => 'https://x.com/' + v,
  instagram: v => 'https://instagram.com/' + v,
  youtube: v => v.startsWith('http') ? v : 'https://youtube.com/' + v,
  discord: v => 'https://discord.gg/' + v,
};
const LINK_NAMES = { website: 'Website', twitter: 'X', instagram: 'Instagram', youtube: 'YouTube', discord: 'Discord' };

async function orgPage() {
  const [orgs, matches, moves] = await Promise.all([load('orgs'), load('matches'), load('transfers')]);
  const o = orgs.find(x => x.slug === params.get('o'));
  if (!o) {
    $('[data-name]').textContent = 'Org not found';
    fill('squads', empty('This org is not in our list. Try the orgs page.'));
    return;
  }
  document.title = o.name + ' · IGC HQ';
  $('[data-name]').textContent = o.name;
  $('[data-mark]').outerHTML = mark(o, 'big');
  $('[data-short]').textContent = o.short || (o.active ? 'Indian org' : 'Disbanded');
  $('[data-org-games]').innerHTML = o.games.map(gameTag).join('');
  fill('squads', o.teams.map(t => {
    const links = Object.entries(t.links || {}).filter(([k]) => LINKS[k])
      .map(([k, v]) => `<a class="text-link" href="${esc(LINKS[k](v))}" target="_blank" rel="noopener">${LINK_NAMES[k]}</a>`).join('');
    return `<div class="fact">
      <p class="label">${esc(GAMES[t.game] || t.game)}${year(t.disbanded) ? ' · disbanded ' + year(t.disbanded) : ''}</p>
      ${t.url ? `<a class="org-name" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.name)}</a>` : `<span class="org-name">${esc(t.name)}</span>`}
      ${year(t.created) ? `<p class="label">Since ${year(t.created)}</p>` : ''}
      ${t.roster?.length ? `<ul class="roster">${t.roster.map(p => `<li>${esc(p.name)}${p.role ? ` <span class="dim">${esc(p.role)}</span>` : ''}</li>`).join('')}</ul>` : ''}
      ${links ? `<div class="links">${links}</div>` : ''}
    </div>`;
  }).join(''));
  const mine = matches.filter(m => m.teams.some(t => t.org === o.slug));
  const players = new Set(o.teams.flatMap(t => (t.roster || []).map(p => p.name.toLowerCase())));
  $('[data-org-stats]').innerHTML = [[o.games.length, 'Titles'], [players.size, 'Players'], [mine.filter(m => m.done).length, 'Recent matches']]
    .map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('');
  const up = mine.filter(m => !m.done), done = mine.filter(m => m.done).reverse();
  fill('org-matches', [...up.slice(0, 5), ...done.slice(0, 8)].map(matchRow).join('') || empty('No recent or upcoming matches.'));
  fill('org-moves', moves.filter(t => t.from_org === o.slug || t.to_org === o.slug).map(moveRow).join('') || empty('No moves in the last two months.'));
}

(async () => {
  const [titles, orgs] = await Promise.all([load('titles'), load('orgs')]);
  GAMES = Object.fromEntries(titles.map(t => [t.id, t.name]));
  ORGS = Object.fromEntries(orgs.map(o => [o.slug, o]));
  const run = { index: home, matches: matchesPage, transfers: transfersPage, events: eventsPage, orgs: orgsPage, org: orgPage }[page];
  if (run) run();
})();
