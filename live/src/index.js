// igc-hq-live: the match board's live side. Everything goes to the one Feed object.
//   GET /matches   the next three weeks and last three days, as JSON
//   GET /socket    the same, pushed again whenever a score or fixture changes
// Secret GH_DISPATCH (optional): a GitHub token that may only start this repo's workflows
import { Feed } from './feed.js';

export { Feed };

const ALLOWED = /^https:\/\/([a-z0-9-]+\.)?igc-hq\.pages\.dev$/;
const cors = origin => ALLOWED.test(origin || '') ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin');
    if (!['/matches', '/socket'].includes(url.pathname)) return new Response('not found', { status: 404 });
    if (url.pathname === '/socket' && origin && !ALLOWED.test(origin)) return new Response('not allowed', { status: 403 });
    const res = await env.FEED.getByName('main').fetch(req);
    if (res.webSocket) return res;
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries({ ...cors(origin), 'Cache-Control': 'public, max-age=15' })) out.headers.set(k, v);
    return out;
  },
  // every half hour: make sure the Feed has an alarm, and that GitHub's match job is running
  // (GitHub skips most of its own scheduled starts, so this starts it when it isn't)
  async scheduled(_, env, ctx) {
    await env.FEED.getByName('main').fetch('https://feed/matches');
    if (env.GH_DISPATCH) ctx.waitUntil(keepRunning(env.GH_DISPATCH).catch(e => console.log('github', e.message)));
  },
};

const API = 'https://api.github.com/repos/t4zc4t/igc-hq/actions/workflows/matches.yml';
async function keepRunning(token) {
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'igc-hq-live', 'X-GitHub-Api-Version': '2022-11-28' };
  for (const status of ['in_progress', 'queued']) {
    const r = await fetch(`${API}/runs?status=${status}&per_page=1`, { headers });
    if (!r.ok) throw new Error('runs ' + r.status);
    if ((await r.json()).total_count) return;
  }
  const r = await fetch(API + '/dispatches', { method: 'POST', headers, body: JSON.stringify({ ref: 'main' }) });
  console.log('started the match job', r.status);
}
