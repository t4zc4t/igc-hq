// VLR.gg fixtures, live scores and results of Indian Valorant teams (same reading as the site's /api/valo)
const VLR = 'https://www.vlr.gg';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', sdot: '⋅', rsaquo: '›' };
const unent = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
const text = s => unent(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
export const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const first = (re, s, g = 1) => { const m = re.exec(s); return m ? m[g] : ''; };
const all = (re, s) => [...s.matchAll(re)];

async function page(path, ttl) {
  const r = await fetch(VLR + path, { headers: { 'User-Agent': UA, Accept: 'text/html' }, cf: { cacheTtl: ttl, cacheEverything: true } });
  if (!r.ok) throw new Error('vlr ' + r.status);
  return r.text();
}

// wall-clock time in a zone to unix seconds. VLR's lists use the visitor's own zone (from the IP),
// its data-utc-ts stamps are always US Eastern, so one match page tells us the gap
function zoned(y, mo, d, h, mi, zone) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(new Date(guess)).map(x => [x.type, +x.value]));
  const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return Math.round((guess - (seen - guess)) / 1000);
}
const MONTHS = 'january february march april may june july august september october november december'.split(' ');
function listTime(day, clock) {
  const m = /(\w+) (\d+), (\d{4})/.exec(day.replace(/^\w+, /, ''));
  if (!m) return 0;
  const c = /(\d+):(\d+) (AM|PM)/i.exec(clock || '');
  const h = c ? (+c[1] % 12) + (/pm/i.test(c[3]) ? 12 : 0) : 0;
  return Date.UTC(+m[3], MONTHS.indexOf(m[1].toLowerCase()), +m[2], h, c ? +c[2] : 0) / 1000;
}
function stampTime(s) {
  const m = /(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(s || '');
  return m ? zoned(+m[1], +m[2], +m[3], +m[4], +m[5], 'America/New_York') : 0;
}

let GAP = null;
async function gap(row) {
  if (GAP && Date.now() - GAP.at < 3600e3) return GAP.s;
  const true_ = stampTime(first(/data-utc-ts="([^"]+)"/, await page('/' + row.vlr, 21600)));
  if (!true_) throw new Error('no stamp');
  GAP = { at: Date.now(), s: Math.round((row.wall - true_) / 900) * 900 };
  return GAP.s;
}

// Indian teams from VLR's rankings, refreshed daily
async function indian() {
  const names = new Set();
  for (const region of ['asia-pacific', 'gc']) {
    const s = await page('/rankings/' + region, 86400);
    for (const m of all(/href="\/team\/(\d+)\/[^"]+" class="rank-item-team[\s\S]*?alt="([^"]*)"[\s\S]*?rank-item-team-country">([^<]+)</g, s))
      if (m[3].trim() === 'India') names.add(norm(unent(m[2])));
  }
  return names;
}

function schedule(s) {
  const out = [];
  for (const part of s.split('<div class="wf-label mod-large">').slice(1)) {
    const day = text(part.split('</div>')[0]);
    for (const a of all(/<a href="\/(\d+)\/[^"]*" class="wf-module-item match-item([\s\S]*?)<\/a>/g, part)) {
      const b = a[2];
      const names = all(/match-item-vs-team-name">([\s\S]*?)<\/div>\s*<\/div>/g, b).map(x => text(x[1]));
      if (names.length !== 2) continue;
      const scores = all(/match-item-vs-team-score[^>]*>([\s\S]*?)<\/div>/g, b).map(x => text(x[1])).map(x => /^\d+$/.test(x) ? x : '');
      const won = all(/class="match-item-vs-team ([^"]*)"/g, b).map(x => x[1].includes('mod-winner'));
      const ev = /match-item-event text-of">\s*<div class="match-item-event-series text-of">([\s\S]*?)<\/div>([\s\S]*?)<\/div>/.exec(b);
      const clock = text(first(/match-item-time">([\s\S]*?)<\/div>/, b));
      out.push({ vlr: +a[1], wall: listTime(day, clock), tbd: !/^\d/.test(clock), status: text(first(/ml-status">([\s\S]*?)<\/div>/, b)).toLowerCase(),
        names, scores, won, stage: ev ? text(ev[1]) : '', event: ev ? text(ev[2]) : '' });
    }
  }
  return out;
}

export async function feed() {
  const [teams, up, res] = await Promise.all([indian(), page('/matches', 15), page('/matches/results', 30)]);
  const lists = [[schedule(up), false], [schedule(res), true]];
  const timed = lists[1][0].find(r => !r.tbd) || lists[0][0].find(r => !r.tbd);
  const off = timed ? await gap(timed) : 0;
  const rows = [];
  for (const [list, results] of lists)
    for (const r of list) {
      if (!r.names.some(n => teams.has(norm(n)))) continue;
      const live = r.status === 'live', done = results || r.status === 'completed';
      rows.push({ time: r.wall - off, done, live, game: 'valorant', format: '', event: r.event, stage: r.stage, event_url: '', vlr: r.vlr, source: 'vlr',
        teams: r.names.map((n, i) => ({ name: n, short: n, org: '', score: done || live ? r.scores[i] || '0' : '', won: done && !!r.won[i] })) });
    }
  return { at: Math.floor(Date.now() / 1000), matches: rows };
}

