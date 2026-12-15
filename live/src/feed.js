// Feed: the one object that keeps the match board current.
// It holds the next three weeks of matches (and the last three days) in its own SQLite,
// takes the GitHub job's Liquipedia file every two minutes, reads VLR while Valorant is on,
// and pushes every change to the open pages. It can read Liquipedia itself (LP_READS=on),
// asking what changed first, but Liquipedia turns away Cloudflare's shared addresses. It wakes itself with alarms, faster when
// something is live, and does nothing when nothing moves.
import { DurableObject } from 'cloudflare:workers';
import * as lp from './lp.js';
import { cards, unescape } from './ticker.js';
import { feed as vlrFeed } from './vlr.js';

const WIKI = { bgmi: 'pubgmobile', valorant: 'valorant', codm: 'callofduty', freefire: 'freefire', unite: 'pokemon', cs2: 'counterstrike',
  brawl: 'brawlstars', dota2: 'dota2', mlbb: 'mobilelegends', rl: 'rocketleague', apex: 'apexlegends', fc: 'easportsfc', fgc: 'fighters' };
const TICKER = (kind, limit, cond) => `{{#invoke:Lua|invoke|module=MatchTicker/Custom|fn=mainPage|type=${kind}|limit=${limit}` +
  `|filterGroupPrefix=fb|fb-liquipediatier=1,2,3,4,5|additionalConditions=${cond}}}`;
const FILE = 'https://raw.githubusercontent.com/t4zc4t/igc-hq/main/site/data/';
const BACK = 3 * 86400, AHEAD = 21 * 86400;
const FORCE = 6 * 3600, SOON = 20 * 60, LIVE = 5 * 3600;
const QUIET = 5 * 60e3, BUSY = 60e3;
const SITTING = 4 * 3600;

const key = s => String(s || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const vkey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const now = () => Math.floor(Date.now() / 1000);
const pageOf = url => {
  if (!String(url || '').includes('liquipedia.net/')) return '';
  const path = url.split('#')[0].split('liquipedia.net/')[1].split('/').slice(1).join('/');
  try { return decodeURIComponent(path).replace(/_/g, ' '); } catch { return path.replace(/_/g, ' '); }
};
const istDay = t => new Date((t + 19800) * 1000).toISOString().slice(0, 10);
// one id per match row, the same however it was read
const rowKey = m => m.ffa ? `${m.game}|ffa|${m.event}|${m.stage}|${istDay(m.time)}` : `${m.game}|${m.time}|${m.teams.map(t => vkey(t.name)).sort().join('|')}`;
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
  return kept.sort((a, b) => a.time - b.time);
}

export class Feed extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS rows (k TEXT PRIMARY KEY, game TEXT, time INTEGER, src TEXT, data TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
    lp.restore(+this.get('lp_render', 0));
  }

  get(k, d) { const r = this.sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0]; return r ? JSON.parse(r.v) : d; }
  put(k, v) { this.sql.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', k, JSON.stringify(v)); }

  // ----- the site's side -----

  async fetch(req) {
    const url = new URL(req.url);
    await this.wake();
    if (url.pathname.endsWith('/socket')) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      const out = this.get('out', null);
      if (out) server.send(out);
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response(this.get('out', null) || '{"rows":[]}', { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  }

  webSocketMessage(ws, msg) { if (msg === 'ping') ws.send('pong'); }
  webSocketClose(ws, code) { try { ws.close(code); } catch { /* gone */ } }

  // make sure an alarm is set; the cron calls this too in case one was ever lost
  async wake() {
    if (await this.ctx.storage.getAlarm() == null) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  // ----- the work -----

  async alarm() {
    let next = QUIET;
    try {
      next = await this.pass();
    } catch (e) {
      console.log('pass failed', e.message);
      // turned away: leave Liquipedia alone for six hours
      if (e.busy) this.put('lp_off', now() + 6 * 3600);
    }
    this.put('lp_render', lp.lastRenderAt());
    await this.ctx.storage.setAlarm(Date.now() + next);
  }

  // the site's own files, fetched now and then and kept small: only what this object uses
  async site(name, ttl, shrink) {
    this.mem ??= {};
    const c = this.mem[name] ?? this.get('site_' + name, null);
    if (c && Date.now() - c.at < ttl) return (this.mem[name] = c).data;
    try {
      const r = await fetch(FILE + name, { cf: { cacheTtl: 60 } });
      if (!r.ok) throw new Error(r.status);
      const data = shrink(await r.json());
      this.mem[name] = { at: Date.now(), data };
      this.put('site_' + name, this.mem[name]);
      return data;
    } catch (e) {
      console.log('site file', name, e.message);
      return c?.data ?? null;
    }
  }

  // per title: team names to look for and the org each name belongs to
  squads(orgs) {
    const out = {};
    for (const o of orgs || []) for (const s of o.teams || []) {
      const g = out[s.game] ??= { keys: {}, names: [] };
      for (const n of [s.name, s.page]) if (n) g.keys[key(n)] = o.slug;
      if (!s.disbanded && !g.names.includes(s.page || s.name)) g.names.push(s.page || s.name);
    }
    return out;
  }

  async pass() {
    const t = now();
    const squads = await this.site('orgs.json', 6 * 3600e3, o => this.squads(o)) || {};
    // the daily file: PandaScore rows and anything this object hasn't read itself, only the live window
    const file = await this.site('matches.json', 2 * 60e3, l => l.filter(m => m.time >= now() - BACK - 86400 && m.time <= now() + AHEAD + 86400)) || [];
    const events = await this.site('events.json', 6 * 3600e3, l => l.filter(e => e.orgs?.length && e.state !== 'completed').map(e => ({ game: e.game, url: e.url, orgs: 1 }))) || [];
    const queue = this.get('queue', []);
    const state = this.get('titles', {});

    // Liquipedia turns away Cloudflare's shared addresses, so by default the GitHub job reads it
    // (asking the change list first) and this object picks up its file every two minutes
    const reads = this.env.LP_READS === 'on' && t >= this.get('lp_off', 0);

    // 1. one render per wake-up: the next title waiting to be read
    if (reads && queue.length && lp.readyForRender()) {
      const [game, kind] = queue.shift();
      await this.read(game, kind, squads[game], t);
      if (kind === 'recent') (state[game] ??= {}).read = t;
      this.put('queue', queue);
    }

    // 2. what needs reading: ask Liquipedia what changed (cheap) every few minutes
    if (reads && !queue.length && t - this.get('asked', 0) >= 240) {
      const mine = this.rows('lp');
      for (const game of Object.keys(WIKI)) {
        if (!squads[game]?.names.length) continue;
        const why = await this.due(game, mine.filter(m => m.game === game), [...file, ...mine], events, state, t);
        if (why) { queue.push([game, 'upcoming'], [game, 'recent']); console.log(game, why); }
      }
      this.put('asked', t);
      this.put('queue', queue);
    }
    this.put('titles', state);

    // 3. Valorant from VLR: every minute while it matters, else every ten
    const valo = [...file, ...this.rows('lp')].filter(m => m.game === 'valorant' && !m.done && m.time - SOON <= t && t <= m.time + LIVE);
    if (t - this.get('vlr_at', 0) >= (valo.length ? 55 : 600)) {
      try {
        const f = await vlrFeed();
        this.sql.exec(`DELETE FROM rows WHERE src = 'vlr'`);
        for (const v of f.matches) this.save(v, 'vlr');
        this.put('vlr_at', t);
      } catch (e) { console.log('vlr', e.message); }
    }

    // 4. what the site sees, pushed when it changed
    this.publish(file, squads, t);

    const busy = this.live(t, file);
    if (reads && queue.length) return Math.max(lp.RENDER_GAP - (Date.now() - lp.lastRenderAt()), 2000) + 500;
    return busy ? BUSY : QUIET;
  }

  live(t, file) {
    return [...file, ...this.rows('lp'), ...this.rows('vlr')].some(m => !m.done && m.time - SOON <= t && t <= m.time + LIVE);
  }

  rows(src) {
    return this.sql.exec('SELECT data FROM rows WHERE src = ?', src).toArray().map(r => JSON.parse(r.data));
  }

  save(m, src) {
    this.sql.exec('INSERT OR REPLACE INTO rows (k, game, time, src, data) VALUES (?, ?, ?, ?, ?)', src + ':' + (m.vlr || rowKey(m)), m.game, m.time, src, JSON.stringify(m));
  }

  // should a title be read again? (same rules as pipeline/changes.py)
  async due(game, mine, all, events, state, t) {
    const s = state[game] ??= {};
    if (t - (s.read || 0) > FORCE) return 'six hours';
    if (all.some(m => m.game === game && !m.done && m.time - SOON <= t && t <= m.time + LIVE)) return 'live or starting';
    const since = s.checked || s.read;
    const changed = await lp.edited(WIKI[game], since - 60);
    s.checked = t;
    if (!changed.size) return '';
    const pages = new Set();
    for (const m of all) if (m.game === game && t - BACK <= m.time && m.time <= t + AHEAD) pages.add(pageOf(m.event_url));
    for (const e of events) if (e.game === game) pages.add(pageOf(e.url));
    pages.delete('');
    for (const c of changed) for (const p of pages)
      if (c === p || c.startsWith(p + '/') || p.startsWith(c + '/')) { delete (s.brackets || {})[p]; return 'edited: ' + c; }
    // match pages are named after the bracket they sit in
    const br = s.brackets ??= {};
    const todo = [...pages].filter(p => !(p in br));
    if (todo.length) {
      const got = await lp.wikitext(WIKI[game], todo);
      for (const p of todo) br[p] = [...new Set([...(got[p] || '').matchAll(/\|\s*id\s*=\s*([A-Za-z0-9]{10})\b/g)].map(x => x[1]))];
    }
    const ids = new Set(Object.values(br).flat());
    for (const c of changed) if (c.startsWith('Match:ID ') && ids.has(c.slice(9, 19))) return 'match edited: ' + c;
    return '';
  }

  // one render of a title's ticker; small pulls, the history lives in the daily file
  async read(game, kind, sq, t) {
    if (!sq?.names.length) return;
    const cond = 'AND (' + [...sq.names].sort().map(p => `[[opponent::${p.replace(/_/g, ' ')}]]`).join(' OR ') + ')';
    const got = cards(await lp.render(WIKI[game], TICKER(kind, kind === 'upcoming' ? 40 : 30, cond)));
    const org = (page, name) => sq.keys[key(page)] || sq.keys[key(name)] || '';
    const rows = [], days = {}, last = {};
    for (const m of got.sort((a, b) => a.time - b.time)) {
      if (m.ffa) {
        // one row per stage and sitting; a sitting past midnight stays one row (same as the pipeline)
        const stage = m.stage.replace(/\s*-\s*Game #\d+.*$/, '') || m.format;
        const k = `${m.event}|${stage}`;
        if (!days[k] || m.time - last[k] > SITTING) {
          days[k] = { ...m, stage, games: 0, game, places: m.places.map(p => ({ name: p.name, short: p.short, org: org(p.page, p.name) })) };
          rows.push(days[k]);
        }
        const d = days[k];
        last[k] = m.time;
        d.games++; d.done = d.done && m.done; d.time = Math.min(d.time, m.time);
        continue;
      }
      const orgs = m.teams.map(o => org(o.page, o.name));
      if (!orgs.some(Boolean)) continue;
      m.teams = m.teams.map((o, i) => ({ name: o.name, short: o.short, score: o.score, won: o.won, org: orgs[i] }));
      rows.push({ ...m, game });
    }
    // an upcoming read is the full list of what's next: drop our coming rows it no longer has
    if (kind === 'upcoming') this.sql.exec(`DELETE FROM rows WHERE src = 'lp' AND game = ? AND time >= ? AND data NOT LIKE '%"done":true%'`, game, t - 6 * 3600);
    for (const m of rows) this.save(m, 'lp');
    console.log('read', game, kind, rows.length);
  }

  // the window the site shows live: the daily file's rows with ours on top, VLR on top of both
  publish(file, squads, t) {
    const from = t - BACK, to = t + AHEAD;
    this.sql.exec('DELETE FROM rows WHERE time < ?', from - 86400);
    const by = new Map();
    for (const m of file) if (m.time >= from && m.time <= to && m.source !== 'vlr') by.set(rowKey(m), m);
    for (const m of this.rows('lp')) if (m.time >= from && m.time <= to) by.set(rowKey(m), m);
    // a game we just read replaces the file's coming rows for it
    const read = this.get('titles', {});
    for (const [k, m] of by) if (!m.done && m.time > t && read[m.game]?.read && !this.has('lp', m)) by.delete(k);
    const vorg = {};
    for (const [g, s] of Object.entries(squads)) for (const [k, o] of Object.entries(s.keys)) if (g === 'valorant' || !vorg[vkey(k)]) vorg[vkey(k)] = o;
    // the file's own VLR rows have map scores and Liquipedia's event name; the live read has the fresher score
    const saved = new Map(file.filter(m => m.source === 'vlr' && m.time >= from && m.time <= to).map(m => [m.vlr, m]));
    const live = [];
    for (const v of this.rows('vlr')) {
      if (v.time < from || v.time > to) continue;
      v.teams.forEach(x => { x.org = vorg[vkey(x.name)] || ''; });
      const f = saved.get(v.vlr);
      saved.delete(v.vlr);
      live.push(f ? { ...f, ...v, event: f.event || v.event, event_url: f.event_url, maps: f.maps, stage: f.stage || v.stage,
        teams: v.teams.map(x => ({ ...x, org: x.org || f.teams.find(y => vkey(y.name) === vkey(x.name))?.org || '' })) } : v);
    }
    // one row per match, whichever feed had it
    const out = collapse([...by.values(), ...live, ...saved.values()].filter(m => m.ffa || (m.teams?.length === 2 && m.teams.every(x => x?.name))));
    const sig = out.map(m => [rowKey(m), m.done ? 1 : 0, m.live ? 1 : 0, m.teams?.map(x => x.score).join('-'), m.games || 0].join(',')).join(';');
    if (sig === this.get('sig', '')) return;
    const msg = JSON.stringify({ at: t, from, to, rows: out });
    this.put('sig', sig);
    this.put('out', msg);
    for (const ws of this.ctx.getWebSockets()) try { ws.send(msg); } catch { /* closed */ }
  }

  has(src, m) {
    return this.sql.exec('SELECT 1 FROM rows WHERE k = ?', src + ':' + rowKey(m)).toArray().length > 0;
  }
}

export { unescape };
