// Liquipedia's API on their terms: a named agent, gzip, one request every 2 s, one render every 30 s.
// Only the Feed object calls this, so these gaps hold for the whole site.
const AGENT = 'IGCHQ/1.0 (https://igc-hq.pages.dev; https://github.com/t4zc4t/igc-hq)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let last = 0, lastRender = 0;

export const RENDER_GAP = 30500;
export const readyForRender = () => Date.now() - lastRender >= RENDER_GAP;

export async function call(wiki, params, render = false) {
  const wait = Math.max(2100 - (Date.now() - last), render ? RENDER_GAP - (Date.now() - lastRender) : 0);
  if (wait > 0) await sleep(wait);
  last = Date.now();
  if (render) lastRender = last;
  const body = new URLSearchParams({ ...params, format: 'json', formatversion: '2' });
  const url = `https://liquipedia.net/${wiki}/api.php`;
  const r = body.toString().length > 1500
    ? await fetch(url, { method: 'POST', body, headers: { 'User-Agent': AGENT, 'Accept-Encoding': 'gzip' } })
    : await fetch(url + '?' + body, { headers: { 'User-Agent': AGENT, 'Accept-Encoding': 'gzip' } });
  if (r.status === 429) throw Object.assign(new Error('liquipedia 429'), { busy: +(r.headers.get('Retry-After') || 300) });
  if (!r.ok) throw new Error('liquipedia ' + r.status);
  return r.json();
}

const iso = s => new Date(s * 1000).toISOString().replace(/\.\d+Z$/, 'Z');

// titles edited since a time, main and match namespaces
export async function edited(wiki, since) {
  const out = new Set();
  let cont = {};
  for (let i = 0; i < 4; i++) {
    const d = await call(wiki, { action: 'query', list: 'recentchanges', rcprop: 'title', rclimit: '500', rcnamespace: '0|130', rcend: iso(since), ...cont });
    for (const r of d.query?.recentchanges || []) out.add(r.title);
    if (!d.continue) break;
    cont = d.continue;
  }
  return out;
}

// wikitext of up to 50 pages a call
export async function wikitext(wiki, titles) {
  const out = {};
  for (let i = 0; i < titles.length; i += 50) {
    const d = await call(wiki, { action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', titles: titles.slice(i, i + 50).join('|') });
    const back = Object.fromEntries((d.query?.redirects || []).map(r => [r.to, r.from]));
    for (const p of d.query?.pages || []) {
      const t = p.revisions?.[0]?.slots?.main?.content;
      if (t == null) continue;
      out[p.title] = t;
      if (back[p.title]) out[back[p.title]] = t;
    }
  }
  return out;
}

export async function render(wiki, text) {
  const d = await call(wiki, { action: 'parse', title: 'Liquipedia:Matches', contentmodel: 'wikitext', prop: 'text', text }, true);
  return d.parse?.text || '';
}

// the last render time survives the object going to sleep
export const restore = t => { lastRender = Math.max(lastRender, t || 0); };
export const lastRenderAt = () => lastRender;
