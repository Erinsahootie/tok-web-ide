// Ghost WASM worker glue (round AS, 2026-12-22): prototype,
// FLAG OFF -- build.py does not inline this file, template.html
// and index.html load none of it, and creating a backend spawns
// no Worker and fetches nothing. It is the host glue priced in
// GHOST_WASM_PRICING.md shape 2, on top of the round-AR
// persistent-export proof (ghost_buf/load/fim/stats/arena):
// a Web Worker owns one WASM instance, the int8 pack is fetched
// lazily on first use and loaded once, inference never runs on
// the typing thread. Backend choice (helper vs WASM vs neither)
// is still a design decision; nothing here flips a default.
//
// Honest partials, named not hidden:
// - PSM only. The AR wrappers pin CACHE_LAM=0, so profile
//   'l2r-cache' / format 'l2r' / cacheLam != 0 are refused by
//   name before any worker spawns, until the wrappers grow a
//   cache parameter. No silent psm substitution.
// - Hosted page only: asset URLs must be relative, https, or
//   http loopback. file:/data:/blob: assets are refused by
//   name (file:// pages cannot fetch sibling .wasm/pack).
// - Browser/Pluto/CSP/timing unproven: tests run the worker
//   source in a Node vm against the real derived module.
//   Pluto's tok-wasm memory.grow trap likely blocks it there.
'use strict';
const TokGhostWasm = (() => {
  const MAX_SIDE_BYTES = 8192;   // AR buffer layout cap
  const MAX_CAP = 16;            // seam/helper cap
  const PACK_PATH = 'pack.int8'; // virtual path inside worker

  // Resolve a worker asset name against the configured base URL.
  function assetUrl(u, name) {
    if (typeof u !== 'string' || !u)
      throw new Error('ghost wasm ' + name + ' url required');
    if (/^(file|data|blob|javascript):/i.test(u))
      throw new Error('ghost wasm ' + name + ' url must be ' +
        'hosted (relative/https/loopback), not ' +
        u.split(':')[0] + ':');
    if (/^https:\/\//i.test(u)) return u;
    if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(u))
      return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//'))
      throw new Error('ghost wasm ' + name + ' url must be ' +
        'relative, https, or http loopback: ' + u);
    return u; // relative to the hosted page
  }

  // Seam request shape, strict like the helper: unknown field,
  // bad cap/side, or the unsupported l2r profile = named
  // refusal, never a guess. Sides are capped in UTF-8 bytes
  // (the AR buffer is bytes), not chars.
  function validateRequest(req) {
    if (!req || typeof req !== 'object')
      throw new Error('ghost wasm request must be an object');
    for (const k of Object.keys(req))
      if (!['prefix', 'suffix', 'profile', 'format',
            'cacheLam', 'cap'].includes(k))
        throw new Error('unknown ghost wasm field: ' + k);
    const profile = req.profile || 'psm';
    const format = req.format || 'psm';
    if (profile !== 'psm' || format !== 'psm' ||
        (req.cacheLam || 0) !== 0)
      throw new Error('ghost wasm worker is psm/cache 0 only ' +
        '(AR wrappers pin CACHE_LAM=0); l2r-cache needs a ' +
        'wrapper cache parameter first');
    const cap = req.cap == null ? MAX_CAP : req.cap;
    if (!Number.isInteger(cap) || cap < 1 || cap > MAX_CAP)
      throw new Error('ghost wasm cap must be 1..' + MAX_CAP);
    const enc = new TextEncoder();
    for (const side of ['prefix', 'suffix']) {
      if (typeof req[side] !== 'string')
        throw new Error('ghost wasm ' + side + ' must be text');
      if (enc.encode(req[side]).length > MAX_SIDE_BYTES)
        throw new Error('ghost wasm ' + side + ' over ' +
          MAX_SIDE_BYTES + ' bytes');
    }
    if (!req.prefix && !req.suffix)
      throw new Error('ghost wasm prefix+suffix both empty');
    return { prefix: req.prefix, suffix: req.suffix, cap };
  }

  // Worker half. Self-contained (no closures): its source is
  // stringified into WORKER_SOURCE, so what tests run in a vm
  // is byte-for-byte what a browser Worker would run.
  function workerMain() {
    let ex = null, memory = null, pack = null, out = [];
    let state = 'unstarted'; // unstarted|starting|ready|failed
    const dec = (p, l) => new TextDecoder().decode(
      new Uint8Array(memory.buffer, Number(p), Number(l)));
    const reply = (id, obj) =>
      postMessage(Object.assign({ id }, obj));
    const fail = (id, e) => reply(id,
      { type: 'error', error: String(e && e.message || e) });
    // Check a worker message carries the required fields, or throw.
    function fields(msg, want) {
      for (const k of Object.keys(msg))
        if (!want.includes(k))
          throw new Error('unknown worker field: ' + k);
    }
    // Initialise the WASM ghost backend inside the worker.
    async function init(msg) {
      fields(msg, ['id', 'type', 'wasmUrl', 'packUrl']);
      if (state !== 'unstarted')
        throw new Error('ghost wasm worker already ' + state +
          '; pack loads once, terminate for a fresh worker');
      state = 'starting';
      const [wasmR, packR] = await Promise.all(
        [fetch(msg.wasmUrl), fetch(msg.packUrl)]);
      if (!wasmR.ok) throw new Error('ghost wasm fetch ' +
        msg.wasmUrl + ': HTTP ' + wasmR.status);
      if (!packR.ok) throw new Error('ghost pack fetch ' +
        msg.packUrl + ': HTTP ' + packR.status);
      const wasmBytes = await wasmR.arrayBuffer();
      pack = new Uint8Array(await packR.arrayBuffer());
      const env = {
        __tok_write: (p, l) => out.push(new Uint8Array(
          new Uint8Array(memory.buffer, Number(p), Number(l)))),
        __tok_exit: c => { throw new Error(
          'tok exit ' + c + ' inside ghost wasm worker'); },
        __tok_f64_parse: (p, l) =>
          parseFloat(dec(p, l).replace(/_/g, '')),
        // Virtual FS: the pack bytes and nothing else. The
        // model never sees a real path or the page's files.
        __tok_file_size: (p, l) => dec(p, l) === 'pack.int8'
          ? BigInt(pack.length) : -1n,
        __tok_read_file: (p, l, d, cap) => {
          if (dec(p, l) !== 'pack.int8') return -1n;
          const n = Math.min(pack.length, Number(cap));
          new Uint8Array(memory.buffer, Number(d), n)
            .set(pack.subarray(0, n));
          return BigInt(n);
        },
        __tok_write_file: () => -1n,
        __tok_nargs: () => 0n,
        __tok_arg_len: () => 0n,
        __tok_arg_copy: () => {},
      };
      const inst = await WebAssembly.instantiate(
        wasmBytes, { env }).then(r => r.instance || r);
      ex = inst.exports;
      memory = ex.memory;
      for (const name of ['ghost_buf', 'ghost_load',
                          'ghost_fim', 'ghost_stats',
                          'ghost_arena', 'tok_init'])
        if (typeof ex[name] !== 'function')
          throw new Error('ghost wasm module missing export ' +
            name + ' (needs the AR persistent-export build)');
      ex.tok_init();
      const buf = Number(ex.ghost_buf());
      const path = new TextEncoder().encode('pack.int8');
      new Uint8Array(memory.buffer, buf, path.length).set(path);
      const nw = ex.ghost_load(BigInt(buf), BigInt(path.length));
      if (nw <= 0n)
        throw new Error('ghost_load refused pack, status ' + nw);
      state = 'ready';
      return { type: 'ready', nw: Number(nw),
               memoryBytes: memory.buffer.byteLength,
               packBytes: pack.length };
    }
    // Answer one ghost-completion request inside the worker.
    function ghost(msg) {
      fields(msg, ['id', 'type', 'prefix', 'suffix', 'cap']);
      if (state !== 'ready')
        throw new Error('ghost wasm worker not ready (' +
          state + '); init first');
      const enc = new TextEncoder();
      const pre = enc.encode(msg.prefix || '');
      const suf = enc.encode(msg.suffix || '');
      if (typeof msg.prefix !== 'string' ||
          typeof msg.suffix !== 'string' ||
          pre.length > 8192 || suf.length > 8192 ||
          (!pre.length && !suf.length) ||
          !Number.isInteger(msg.cap) ||
          msg.cap < 1 || msg.cap > 16)
        throw new Error('ghost wasm bad request (sides ' +
          '<=8192 bytes, cap 1..16, not both empty)');
      const buf = Number(ex.ghost_buf());
      new Uint8Array(memory.buffer, buf + 1024, pre.length)
        .set(pre);
      new Uint8Array(memory.buffer, buf + 17408, suf.length)
        .set(suf);
      out = [];
      const r = ex.ghost_fim(
        BigInt(buf + 1024), BigInt(pre.length),
        BigInt(buf + 17408), BigInt(suf.length),
        BigInt(msg.cap), 0n); // fmt 0 = psm, cache pinned 0
      if (r <= 0n)
        throw new Error('ghost_fim status ' + r +
          ' (-2 not loaded, -4 bad request)');
      const bytes = new Uint8Array(
        out.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of out) { bytes.set(c, at); at += c.length; }
      return { type: 'ghost',
               text: new TextDecoder().decode(bytes),
               calls: Number(r),
               arenaDelta: Number(ex.ghost_arena()),
               stats: Number(ex.ghost_stats()) };
    }
    onmessage = async e => {
      const msg = e.data || {};
      const id = Number.isInteger(msg.id) ? msg.id : null;
      try {
        if (id === null) throw new Error('worker msg needs id');
        if (msg.type === 'init') reply(id, await init(msg));
        else if (msg.type === 'ghost') reply(id, ghost(msg));
        else if (msg.type === 'stats') {
          fields(msg, ['id', 'type']);
          reply(id, { type: 'stats', state,
            stats: ex ? Number(ex.ghost_stats()) : 0,
            memoryBytes: memory ? memory.buffer.byteLength : 0 });
        } else throw new Error('unknown worker msg type: ' +
          msg.type);
      } catch (err) {
        if (msg.type === 'init' && state === 'starting')
          state = 'failed';
        fail(id, err);
      }
    };
  }
  const WORKER_SOURCE = '(' + workerMain.toString() + ')();';

  // Main-thread half: the injected backend ghost-seam.js
  // expects, async (req) -> text. Creating it is inert: no
  // Worker, no fetch, until the first call. opts:
  // {wasmUrl, packUrl, timeoutMs?, initTimeoutMs?,
  //  createWorker? (tests / CSP-shaped hosts)}
  function wasmBackend(opts) {
    opts = opts || {};
    const wasmUrl = assetUrl(opts.wasmUrl, 'wasm');
    const packUrl = assetUrl(opts.packUrl, 'pack');
    const timeoutMs = opts.timeoutMs || 10000;
    const initTimeoutMs = opts.initTimeoutMs || 30000;
    let worker = null, blobUrl = null, nextId = 1;
    let state = 'unstarted', starting = null;
    const pending = new Map();

    // Spawn the ghost worker and wire its message/error handlers.
    function spawn() {
      if (opts.createWorker) return opts.createWorker();
      if (typeof Worker === 'undefined' ||
          typeof Blob === 'undefined' ||
          typeof URL === 'undefined' || !URL.createObjectURL)
        throw new Error('ghost wasm needs Web Worker + Blob ' +
          'URL (or an injected createWorker)');
      blobUrl = URL.createObjectURL(new Blob([WORKER_SOURCE],
        { type: 'text/javascript' }));
      return new Worker(blobUrl);
    }
    // Send a message to the ghost worker and await its reply, with timeout.
    function send(msg, ms, what) {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('ghost wasm ' + what +
            ' timed out after ' + ms + ' ms'));
        }, ms);
        pending.set(id, { resolve, reject, timer });
        worker.postMessage(Object.assign({ id }, msg));
      });
    }
    // Reject every pending ghost-worker request with the given reason.
    function rejectAll(why) {
      for (const p of pending.values()) {
        clearTimeout(p.timer); p.reject(new Error(why));
      }
      pending.clear();
    }
    // Start the WASM ghost backend, spawning the worker if needed.
    async function start() {
      if (state === 'ready') return;
      if (state === 'terminated')
        throw new Error('ghost wasm backend terminated; ' +
          'create a new backend');
      if (starting) return starting;
      state = 'starting';
      starting = (async () => {
        worker = spawn();
        worker.onmessage = e => {
          const m = e.data || {};
          const p = pending.get(m.id);
          if (!p) return; // late/foreign reply: drop, named
          pending.delete(m.id); clearTimeout(p.timer);
          if (m.type === 'error')
            p.reject(new Error(m.error || 'ghost wasm error'));
          else p.resolve(m);
        };
        worker.onerror = e => {
          state = 'failed';
          rejectAll('ghost wasm worker error: ' +
            (e && e.message || e));
        };
        const ready = await send(
          { type: 'init', wasmUrl, packUrl },
          initTimeoutMs, 'init');
        if (ready.type !== 'ready' || !(ready.nw > 0))
          throw new Error('ghost wasm init reply malformed');
        state = 'ready';
        return ready;
      })();
      try { return await starting; }
      catch (e) {
        // Loud failure, clean slate: next call retries from a
        // fresh worker instead of wedging on a dead one.
        if (worker && worker.terminate) worker.terminate();
        worker = null; state = 'failed'; starting = null;
        throw e;
      }
    }
    // Backend adapter: request a ghost completion from the WASM worker.
    async function backend(req) {
      const clean = validateRequest(req); // refuse pre-spawn
      await start();
      const m = await send(Object.assign({ type: 'ghost' },
        clean), timeoutMs, 'ghost');
      if (m.type !== 'ghost' || typeof m.text !== 'string')
        throw new Error('ghost wasm reply malformed');
      backend.lastStats = { calls: m.calls,
        arenaDelta: m.arenaDelta, stats: m.stats };
      return m.text;
    }
    backend.state = () => state;
    backend.lastStats = null;
    // Never spawns: 'wasm' only once actually ready, else
    // 'unavailable' so a status line names it honestly.
    backend.health = async () =>
      state === 'ready' ? 'wasm' : 'unavailable';
    backend.stats = async () => state === 'unstarted' ||
      state === 'terminated'
      ? { state, stats: 0, memoryBytes: 0 }
      : send({ type: 'stats' }, timeoutMs, 'stats');
    backend.terminate = () => {
      if (state === 'terminated') return;
      state = 'terminated'; starting = null;
      rejectAll('ghost wasm backend terminated');
      if (worker && worker.terminate) worker.terminate();
      worker = null;
      if (blobUrl && URL.revokeObjectURL)
        URL.revokeObjectURL(blobUrl);
      blobUrl = null;
    };
    return backend;
  }

  return { WORKER_SOURCE, wasmBackend, validateRequest,
           assetUrl, MAX_SIDE_BYTES, MAX_CAP, PACK_PATH };
})();
if (typeof module !== 'undefined')
  module.exports = TokGhostWasm;
