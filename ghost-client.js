// Ghost helper client (round AO, 2026-12-22): the browser half
// of ghost-helper.js, split out so build.py can inline it into
// the page (the helper file itself is a Node server and cannot
// be inlined). ghost-helper.js re-exports helperBackend from
// here so there is one client implementation, not two.
//
// Flag-off contract: creating a backend/health probe fetches
// NOTHING. Only an enabled ghost session (or an explicit health
// probe after the user enables ghost) touches the network, and
// only ever to a loopback URL -- a settings typo must not send
// code to the internet.
'use strict';
const TokGhostClient = (() => {
  const DEFAULT_PORT = 8766;
  const DEFAULT_TIMEOUT_MS = 2000;  // native default

  // Build a loopback helper URL from options and a path suffix.
  function loopbackUrl(opts, suffix) {
    opts = opts || {};
    const url = opts.url ||
      ('http://127.0.0.1:' + DEFAULT_PORT + suffix);
    const want = new RegExp('^http://(127\\.0\\.0\\.1|localhost)' +
                            '(:\\d+)?' + suffix + '$');
    if (!want.test(url))
      throw new Error('ghost helper url must be loopback ' +
                      suffix + ': ' + url);
    return url;
  }

  // Fetch implementation to use: injected option, else the global fetch.
  function fetchOf(opts) {
    return (opts && opts.fetchFn) ||
      (typeof fetch !== 'undefined' ? fetch : null);
  }

  // Call the local ghost helper and return its parsed JSON response.
  async function call(opts, suffix, init) {
    const url = loopbackUrl(opts, suffix);
    const fetchFn = fetchOf(opts);
    if (!fetchFn) throw new Error('no fetch available');
    const timeoutMs = (opts && opts.timeoutMs) ||
      DEFAULT_TIMEOUT_MS;
    const ctl = typeof AbortController !== 'undefined'
      ? new AbortController() : null;
    const timer = ctl
      ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const r = await fetchFn(url, Object.assign({}, init, {
        headers: Object.assign({ 'X-Tok-Ghost': '1' },
                               (init && init.headers) || {}),
        signal: ctl ? ctl.signal : undefined,
      }));
      const data = await r.json().catch(() => ({}));
      if (!r.ok)
        throw new Error(data.error ||
          ('ghost helper HTTP ' + r.status));
      return data;
    } finally { if (timer) clearTimeout(timer); }
  }

  // Injected backend ghost-seam.js expects:
  // async ({prefix,suffix,profile,format,cacheLam,cap}) -> text
  function helperBackend(opts) {
    loopbackUrl(opts, '/ghost');  // refuse bad URL up front
    return async function ghostHelperBackend(req) {
      const data = await call(opts, '/ghost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
      });
      if (typeof data.text !== 'string')
        throw new Error('ghost helper reply has no text');
      return data.text;
    };
  }

  // Explicit probe, only after the user enables ghost.
  // Resolves 'elf' | 'stub' | 'unavailable'; never throws and
  // never guesses: anything unexpected is 'unavailable' so the
  // status line can name it instead of silently doing nothing.
  async function health(opts) {
    try {
      const data = await call(opts, '/health', { method: 'GET' });
      return (data.backend === 'elf' || data.backend === 'stub')
        ? data.backend : 'unavailable';
    } catch (e) { return 'unavailable'; }
  }

  return { DEFAULT_PORT, DEFAULT_TIMEOUT_MS, helperBackend,
           health };
})();
if (typeof module !== 'undefined')
  module.exports = TokGhostClient;
