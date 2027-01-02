// Ghost local-helper backend prototype (round AM, 2026-12-22).
// Flag OFF: the CLI refuses to start without TOK_GHOST_HELPER=1.
// The page (round AO) inlines only the client half
// (ghost-client.js) and fetches nothing until ghost is enabled.
// It is backend option A from GHOST_SEAM.md made testable: a
// 127.0.0.1-only service wrapping the same Q2 elf + pack the
// native IDE runs (ide.tok slice 4), so web and native ghosts
// come from the same model/profile. Code never leaves the box.
//
//   TOK_GHOST_HELPER=1 TOK_IDE_AI_ELF=/path/q2.elf \
//     TOK_IDE_AI_PACK=/path/pack.bin node ghost-helper.js
//   TOK_GHOST_HELPER=1 TOK_GHOST_HELPER_STUB=1 node ghost-helper.js
//
// Stub is explicit-only and named in /health and every reply;
// a missing elf/pack is a loud 503, never a silent stub or a
// silent model switch (native rule). No shell anywhere: the
// elf is spawn()ed with an argv array and prefix/suffix in
// temp files, so user text is never in a command line.
'use strict';

const MAX_SIDE = 8192;      // native host-side window, bytes-ish
const MAX_BODY = 65536;
const MAX_OUT = 4096;
const DEFAULT_PORT = 8766;
const DEFAULT_TIMEOUT_MS = 2000;  // native default

// Strict request shape, native rule: unknown key / bad value
// = named refusal, never a guess. Mirrors ghost-seam.js
// session backend call {prefix,suffix,profile,format,
// cacheLam,cap} exactly.
function validateRequest(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    return { error: 'body must be a JSON object' };
  const known = ['prefix', 'suffix', 'profile', 'format',
                 'cacheLam', 'cap'];
  for (const k of Object.keys(obj))
    if (!known.includes(k))
      return { error: 'unknown ghost field: ' + k };
  const { prefix, suffix } = obj;
  if (typeof prefix !== 'string' || typeof suffix !== 'string')
    return { error: 'prefix and suffix must be strings' };
  if (prefix.length > MAX_SIDE || suffix.length > MAX_SIDE)
    return { error: 'prefix/suffix over ' + MAX_SIDE + ' chars' };
  const profile = obj.profile === undefined ? 'psm' : obj.profile;
  if (profile !== 'psm' && profile !== 'l2r-cache')
    return { error: 'profile must be psm or l2r-cache' };
  // Profile pins format+cache (round AJ): psm = PSM + cache 0,
  // l2r-cache = L2R + cache 0.08. A mismatched pair is refused
  // rather than silently running some third combination.
  const want = profile === 'l2r-cache'
    ? { format: 'l2r', cacheLam: 0.08 }
    : { format: 'psm', cacheLam: 0 };
  const format = obj.format === undefined ? want.format : obj.format;
  const cacheLam = obj.cacheLam === undefined ? want.cacheLam
                                              : obj.cacheLam;
  if (format !== want.format || cacheLam !== want.cacheLam)
    return { error: 'profile ' + profile + ' requires format=' +
             want.format + ' cacheLam=' + want.cacheLam };
  const cap = obj.cap === undefined ? 16 : obj.cap;
  if (!Number.isInteger(cap) || cap < 1 || cap > 16)
    return { error: 'cap must be an integer 1..16' };
  return { request: { prefix, suffix, profile, format,
                      cacheLam, cap } };
}

// Elf argv, native ghost_build_cmd shape minus the shell:
// --greedy-fim <pack> <pre|-> <suf|-> <cap> <fmt> 4 <cache>
function elfArgs(pack, prePath, sufPath, req) {
  return ['--greedy-fim', pack, prePath || '-', sufPath || '-',
          String(req.cap), req.format, '4', String(req.cacheLam)];
}

// Origin gate: a random website must not be able to spend the
// helper's CPU. Allowed: no Origin (curl/tests), file:// pages
// (Origin: null), loopback pages, plus one exact extra origin
// from TOK_GHOST_ORIGIN for a hosted IDE page. The custom
// X-Tok-Ghost header (checked in the server) forces a CORS
// preflight, so this gate is actually consulted by browsers.
function originAllowed(origin, extraOrigin) {
  if (!origin || origin === 'null') return true;
  if (extraOrigin && origin === extraOrigin) return true;
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/
    .test(origin);
}

// Create the loopback HTTP helper server that runs ghost requests.
function createHelperServer(opts) {
  opts = opts || {};
  const http = require('http');
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const spawnFn = opts.spawnFn || require('child_process').spawn;
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const backend = opts.stub ? 'stub'
    : (opts.elf && opts.pack) ? 'elf' : 'unavailable';

  // Run the ghost model executable for one validated request.
  function runElf(req) {
    return new Promise((resolve, reject) => {
      const dir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'tok-ghost-helper-'));
      const pre = req.prefix ? path.join(dir, 'pre') : null;
      const suf = req.suffix ? path.join(dir, 'suf') : null;
      if (pre) fs.writeFileSync(pre, req.prefix);
      if (suf) fs.writeFileSync(suf, req.suffix);
      const done = (fn, v) => {
        try { fs.rmSync(dir, { recursive: true, force: true }); }
        catch (e) { /* temp litter is not a ghost error */ }
        fn(v);
      };
      let child;
      try {
        child = spawnFn(opts.elf,
          elfArgs(opts.pack, pre, suf, req),
          { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
      } catch (e) { return done(reject, e); }
      let out = '', settled = false;
      const timer = setTimeout(() => {
        if (settled) return; settled = true;
        try { child.kill('SIGKILL'); } catch (e) {}
        done(reject, new Error('ghost elf timed out after ' +
                               timeoutMs + 'ms'));
      }, timeoutMs);
      child.stdout.on('data', d => {
        out += d;
        if (out.length > MAX_OUT) out = out.slice(0, MAX_OUT);
      });
      child.on('error', e => {
        if (settled) return; settled = true;
        clearTimeout(timer); done(reject, e);
      });
      child.on('close', code => {
        if (settled) return; settled = true;
        clearTimeout(timer);
        if (code !== 0)
          return done(reject,
            new Error('ghost elf exited ' + code));
        done(resolve, out);
      });
    });
  }

  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    const cors = {};
    if (origin && originAllowed(origin, opts.extraOrigin)) {
      cors['Access-Control-Allow-Origin'] = origin;
      cors['Vary'] = 'Origin';
    }
    const send = (code, obj, extra) => {
      res.writeHead(code, Object.assign(
        { 'Content-Type': 'application/json' }, cors, extra));
      res.end(JSON.stringify(obj));
    };
    if (!originAllowed(origin, opts.extraOrigin))
      return send(403, { error: 'origin not allowed' });
    if (req.method === 'OPTIONS') {
      const extra = {
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type, X-Tok-Ghost',
        'Access-Control-Max-Age': '600',
      };
      // Private-Network-Access: an https page fetching loopback
      // preflights with this request header; answer it or the
      // browser blocks the real request before it is sent.
      if (req.headers['access-control-request-private-network']
          === 'true')
        extra['Access-Control-Allow-Private-Network'] = 'true';
      res.writeHead(204, Object.assign({}, cors, extra));
      return res.end();
    }
    if (req.method === 'GET' && req.url === '/health')
      return send(200, { ok: backend !== 'unavailable', backend,
        profile: 'psm', cap: 16, timeoutMs });
    if (req.method !== 'POST' || req.url !== '/ghost')
      return send(404, { error: 'not found' });
    if (req.headers['x-tok-ghost'] !== '1')
      return send(403, { error: 'missing X-Tok-Ghost header' });
    let body = '';
    req.on('data', d => {
      body += d;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', async () => {
      let obj;
      try { obj = JSON.parse(body); }
      catch (e) { return send(400, { error: 'body is not JSON' }); }
      const v = validateRequest(obj);
      if (v.error) return send(400, { error: v.error });
      if (backend === 'unavailable')
        return send(503, { error: 'ghost unavailable: no elf/pack ' +
          'configured (set TOK_IDE_AI_ELF / TOK_IDE_AI_PACK)' });
      try {
        const text = backend === 'stub' ? ' + 1'
                                        : await runElf(v.request);
        send(200, { text, backend, profile: v.request.profile });
      } catch (e) {
        send(502, { error: String(e && e.message || e) });
      }
    });
  });
  server.ghostBackend = backend;
  return server;
}

// Client half lives in ghost-client.js (round AO split it out
// so build.py can inline the browser-safe client into the page;
// this server file cannot be inlined). Re-exported here so the
// round-AM API and tests are unchanged -- one implementation.
const helperBackend = require('./ghost-client.js').helperBackend;

if (typeof module !== 'undefined')
  module.exports = { validateRequest, elfArgs, originAllowed,
                     createHelperServer, helperBackend,
                     DEFAULT_PORT, DEFAULT_TIMEOUT_MS };

if (typeof require !== 'undefined' && require.main === module) {
  if (process.env.TOK_GHOST_HELPER !== '1') {
    console.error('ghost helper is flag-off: set ' +
      'TOK_GHOST_HELPER=1 to run it (prototype, round AM)');
    process.exit(2);
  }
  const stub = process.env.TOK_GHOST_HELPER_STUB === '1';
  const server = createHelperServer({
    stub,
    elf: process.env.TOK_IDE_AI_ELF,
    pack: process.env.TOK_IDE_AI_PACK,
    extraOrigin: process.env.TOK_GHOST_ORIGIN,
  });
  const port = Number(process.env.TOK_GHOST_PORT) || DEFAULT_PORT;
  server.listen(port, '127.0.0.1', () => {
    console.log('ghost helper on http://127.0.0.1:' + port +
      ' backend=' + server.ghostBackend +
      (stub ? ' (labelled stub, no model)' : ''));
  });
}
