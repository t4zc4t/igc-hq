// The live match feed, served from the site's own address. The Worker sits behind a service binding,
// so its own address never appears in a page. Without the binding the site falls back to the saved files.
export async function onRequest({ request, env, params }) {
  if (!env.LIVE) return new Response('Not available', { status: 503 });
  const url = new URL(request.url);
  const path = '/' + [].concat(params.path || []).join('/');
  if (!/^\/(matches|socket)$/.test(path)) return new Response('Not found', { status: 404 });
  return env.LIVE.fetch(new Request('https://live.internal' + path + url.search, request));
}
