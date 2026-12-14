// Liquipedia's match ticker as rows, same shape as pipeline/wiki.py match_cards

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const unescape = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
const text = s => unescape(s.replace(/<[^>]+>/g, '')).trim();
const pick = (re, s) => { const m = re.exec(s); return m ? m[1] : null; };

function side(o) {
  const link = pick(/<span class="name[^"]*"[^>]*><a href="[^"]*" (?:class="new" )?title="([^"]+)"/, o);
  const name = pick(/<div class="team-name">(.*?)<\/div>/, o);
  const short = pick(/<div class="team-shortname">(.*?)<\/div>/, o);
  const score = pick(/opponent-score">([\s\S]*?)<\/div>/, o);
  const page = link ? unescape(link).replace(' (page does not exist)', '') : '';
  return { page, name: name ? text(name) : page || 'TBD', short: short ? text(short) : '', score: score ? text(score) : '', won: o.startsWith(' winner') };
}

export function cards(page) {
  const out = [], seen = new Set();
  for (const card of page.split('<div class="match-ticker-card" ').slice(1)) {
    const ts = pick(/data-match-timestamp="(\d+)"/, card);
    if (!ts) continue;
    const head = pick(/match-ticker-card&#95;&#95;header">[\s\S]*?<\/span><\/span><div>([\s\S]*?)<\/div>/, card);
    const opps = card.split(/<div class="match-ticker-card&#95;&#95;opponent(?=[ "])/).slice(1, 3).map(side);
    const tour = /match-ticker-card-tournament-name"><a href="([^"]+)" title="[^"]*">([\s\S]*?)<\/a>/.exec(card);
    const event = tour ? text(tour[2]) : '';
    const url = tour ? 'https://liquipedia.net' + unescape(tour[1]) : '';
    if (card.includes('results-ffa') || opps.length !== 2) {
      const places = card.split('results-ffa-positionrow').slice(1, 4).map(row => {
        const link = pick(/<a href="[^"]*" (?:class="new" )?title="([^"]+)"/, row);
        const name = pick(/<div class="team-name">(.*?)<\/div>/, row);
        const short = pick(/<div class="team-shortname">(.*?)<\/div>/, row);
        const page = link ? unescape(link).replace(' (page does not exist)', '') : '';
        return { page, name: name ? text(name) : page, short: short ? text(short) : '' };
      });
      const stage = pick(/match-ticker-card-tournament-game">([\s\S]*?)<\/span>/, card);
      out.push({ time: +ts, done: card.includes('data-finished="finished"'), ffa: true, format: head ? text(head) : '',
        stage: stage ? text(stage) : '', teams: [], places, event, event_url: url.split('#')[0] });
      continue;
    }
    const sig = ts + '|' + opps[0].name + '|' + opps[1].name;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({ time: +ts, done: card.split('match-ticker-card&#95;&#95;opponents')[0].includes('data-finished="finished"'),
      format: head ? text(head) : '', teams: opps, event, event_url: url });
  }
  return out;
}
