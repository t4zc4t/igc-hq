// igc-hq-live: the match board's live side. Everything goes to the one Feed object.
//   GET /matches   the next three weeks and last three days, as JSON
//   GET /socket    the same, pushed again whenever a score or fixture changes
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
  // in case an alarm ever goes missing, this sets one again
  async scheduled(_, env) {
    await env.FEED.getByName('main').fetch('https://feed/matches');
  },
};
