// Tests for round-AS ghost WASM worker glue: protocol,
// flag-off inertness, and end-to-end through the REAL derived
// persistent-export module + pack (round AR), with the worker
// source running in a Node vm behind a fake Worker/fetch.
// Correctness only: no timing, no browser/Pluto claim.
// Run: node test-ghost-wasm-worker.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const W = require('./ghost-wasm-worker.js');
const TokGhost = require('./ghost-seam.js');
let passed = 0, failed = 0;
function ok(c, n) {
  if (c) passed++; else { failed++; console.log('FAIL', n); }
}
async function throws(fn, re, n) {
  try { await fn(); ok(false, n + ' (did not throw)'); }
  catch (e) { ok(re.test(e.message), n + ': ' + e.message); }
}

const here = __dirname;
const q2 = path.join(here, '..', 'tok-ai-model',
                     'tok_ai_mini_q2.tok');
const packPath = path.join(here, '..', 'tok-ai-model',
  'weights_medium_cycle6.int8.bin');
const tokc = path.join(here, '..', 'tok-lang', 'tokc.py');
// Single source of truth for the AR wrappers: lift them from
// the proof instead of copying a second version here.
const proof = fs.readFileSync(
  path.join(here, 'proof-ghost-wasm-persistent.js'), 'utf8');
const wrappers = proof.match(
  /const WRAPPERS = `([\s\S]*?)`;/)[1];

let tmpBase = os.tmpdir();
try {
  const st = fs.statfsSync(tmpBase);
  if (st.bavail * st.bsize < 8 * 1024 * 1024) tmpBase = here;
} catch (e) { /* keep tmpdir */ }
const tmp = fs.mkdtempSync(path.join(tmpBase, 'ghost-as-'));

let fetches = 0, spawns = 0, serveOk = true;
let wasmBytes, packBytes;
class FakeWorker {
  constructor() {
    spawns++;
    const self = this;
    this.ctx = { console, TextEncoder, TextDecoder,
      WebAssembly, setTimeout, clearTimeout,
      fetch: async url => {
        fetches++;
        if (!serveOk || !/\.(wasm|bin)$/.test(url))
          return { ok: false, status: 404,
                   arrayBuffer: async () => new ArrayBuffer(0) };
        const b = url.endsWith('.wasm') ? wasmBytes : packBytes;
        return { ok: true, status: 200,
          arrayBuffer: async () =>
            b.buffer.slice(b.byteOffset,
                           b.byteOffset + b.byteLength) };
      },
      postMessage: m => queueMicrotask(() =>
        self.onmessage && self.onmessage({ data: m })) };
    vm.createContext(this.ctx);
    vm.runInContext(W.WORKER_SOURCE, this.ctx);
  }
  postMessage(m) {
    queueMicrotask(() => this.ctx.onmessage({ data: m }));
  }
  terminate() { this.dead = true; }
}
function rawCall(worker, msg) {
  return new Promise(resolve => {
    worker.onmessage = e => resolve(e.data);
    worker.postMessage(msg);
  });
}

(async () => {
  try {
    const libTok = path.join(tmp, 'q2lib.tok');
    const libWasm = path.join(tmp, 'q2lib.wasm');
    fs.writeFileSync(libTok,
      fs.readFileSync(q2, 'utf8') + wrappers);
    execFileSync('python3',
      [tokc, libTok, '--target', 'wasm', '--lib', '-o', libWasm],
      { stdio: 'pipe' });
    wasmBytes = fs.readFileSync(libWasm);
    packBytes = fs.readFileSync(packPath);
    console.log('lib module', wasmBytes.length, 'B; pack',
                packBytes.length, 'B');

    // Flag off: page/build load none of this prototype.
    for (const f of ['template.html', 'index.html', 'build.py'])
      ok(!fs.readFileSync(path.join(here, f), 'utf8')
           .includes('ghost-wasm-worker') &&
         !fs.readFileSync(path.join(here, f), 'utf8')
           .includes('TokGhostWasm'),
         f + ' does not load wasm worker prototype');

    // Asset URL policy, refused at creation, nothing spawned.
    for (const bad of ['file:///x/q2.wasm', 'data:;base64,AA',
                       'http://example.com/q2.wasm',
                       '//example.com/q2.wasm', ''])
      await throws(() => W.wasmBackend(
        { wasmUrl: bad, packUrl: 'pack.bin' }),
        /ghost wasm/, 'bad wasm url refused ' +
        JSON.stringify(bad));
    ok(spawns === 0 && fetches === 0,
       'bad urls spawn/fetch nothing');
    for (const good of ['q2.wasm', 'assets/q2.wasm',
                        'https://example.com/q2.wasm',
                        'http://127.0.0.1:8766/q2.wasm'])
      ok(W.assetUrl(good, 'wasm') === good,
         'asset url ok: ' + good);

    // Request validation: l2r named, never substituted.
    await throws(() => W.validateRequest(
      { prefix: 'fn ', suffix: '', profile: 'l2r-cache',
        format: 'l2r', cacheLam: 0.08, cap: 16 }),
      /psm\/cache 0 only/, 'l2r-cache refused by name');
    await throws(() => W.validateRequest(
      { prefix: 'fn ', suffix: '', cap: 17 }),
      /cap must be 1\.\.16/, 'cap 17 refused');
    await throws(() => W.validateRequest(
      { prefix: 'fn ', suffix: '', shell: 'rm' }),
      /unknown ghost wasm field: shell/, 'unknown field');
    await throws(() => W.validateRequest(
      { prefix: 'é'.repeat(5000), suffix: '' }),
      /over 8192 bytes/, 'side cap is bytes, not chars');

    // Creating a backend is inert until first call.
    const backend = W.wasmBackend({ wasmUrl: 'q2.wasm',
      packUrl: 'pack.bin',
      createWorker: () => new FakeWorker() });
    ok(backend.state() === 'unstarted' && spawns === 0 &&
       fetches === 0, 'creation spawns/fetches nothing');
    ok(await backend.health() === 'unavailable' &&
       (await backend.stats()).state === 'unstarted' &&
       spawns === 0, 'health/stats never spawn');
    await throws(() => backend({ prefix: 'fn main() { x := ',
      suffix: ' }', profile: 'l2r-cache', format: 'l2r',
      cacheLam: 0.08, cap: 16 }), /psm\/cache 0 only/,
      'l2r call refused');
    ok(spawns === 0, 'l2r refusal happens pre-spawn');

    // End to end: one worker, pack fetched+loaded once.
    const req = { prefix: 'fn main() !io {\n  x := ',
                  suffix: '\n  print(x)\n}\n',
                  profile: 'psm', format: 'psm',
                  cacheLam: 0, cap: 16 };
    const g1 = await backend(req);
    ok(g1.length > 0, 'ghost via worker: ' +
       JSON.stringify(g1));
    ok(spawns === 1 && fetches === 2 &&
       backend.state() === 'ready' &&
       await backend.health() === 'wasm',
       'first call: 1 worker, 2 asset fetches, ready');
    ok(backend.lastStats.calls === 1 &&
       backend.lastStats.arenaDelta > 0,
       'stats ride the reply (calls/arena)');
    const arena1 = backend.lastStats.arenaDelta;
    const g2 = await backend(req);
    ok(g2 === g1 && spawns === 1 && fetches === 2 &&
       backend.lastStats.calls === 2 &&
       backend.lastStats.arenaDelta === arena1,
       'second call reuses worker+pack, identical ghost, ' +
       'arena delta constant');
    const st = await backend.stats();
    ok(st.type === 'stats' && st.stats === 1002 &&
       st.memoryBytes > packBytes.length,
       'stats msg: 1 load, 2 calls, memory named');
    backend.terminate();
    backend.terminate(); // idempotent
    await throws(() => backend(req), /terminated/,
      'terminated backend refuses, no respawn');
    ok(spawns === 1, 'terminate spawns nothing');

    // Seam integration: session drives the wasm backend.
    const b2 = W.wasmBackend({ wasmUrl: 'q2.wasm',
      packUrl: 'pack.bin',
      createWorker: () => new FakeWorker() });
    const session = TokGhost.createSession(
      { enabled: true, profile: 'psm' }, b2);
    const src = req.prefix + req.suffix;
    session.afterChange(0, req.prefix.length, false, null);
    const shown = await session.due(
      250, src, req.prefix.length, false);
    ok(shown && session.ghost === g1 &&
       session.visible(req.prefix.length, false),
       'seam session shows worker ghost');
    b2.terminate();

    // Raw protocol: order + strictness inside the worker.
    const raw = new FakeWorker();
    let m = await rawCall(raw, { id: 1, type: 'ghost',
      prefix: 'fn ', suffix: '', cap: 16 });
    ok(m.type === 'error' && /not ready/.test(m.error),
       'ghost before init = named error');
    m = await rawCall(raw, { id: 2, type: 'init',
      wasmUrl: 'q2.wasm', packUrl: 'pack.bin', extra: 1 });
    ok(m.type === 'error' && /unknown worker field/.test(m.error),
       'unknown init field refused');
    m = await rawCall(raw, { id: 3, type: 'init',
      wasmUrl: 'q2.wasm', packUrl: 'pack.bin' });
    ok(m.type === 'ready' && m.nw === 1024000 &&
       m.packBytes === packBytes.length,
       'raw init ready, nw + pack bytes named');
    const fetchesBefore = fetches;
    m = await rawCall(raw, { id: 4, type: 'init',
      wasmUrl: 'q2.wasm', packUrl: 'pack.bin' });
    ok(m.type === 'error' && /already ready/.test(m.error) &&
       fetches === fetchesBefore,
       'second init refused, no refetch/reload');
    m = await rawCall(raw, { id: 5, type: 'bogus' });
    ok(m.type === 'error' && /unknown worker msg/.test(m.error),
       'unknown msg type refused');
    raw.terminate();

    // Init failure is loud and retryable from a fresh worker.
    serveOk = false;
    const b3 = W.wasmBackend({ wasmUrl: 'q2.wasm',
      packUrl: 'pack.bin',
      createWorker: () => new FakeWorker() });
    await throws(() => b3(req), /HTTP 404/,
      'asset 404 named, no silent stub');
    ok(b3.state() === 'failed', 'failed state named');
    serveOk = true;
    ok(await b3(req) === g1 && b3.state() === 'ready',
       'retry after failure: fresh worker, same ghost');
    b3.terminate();

    // Timeout: silent worker, named, no hang.
    const b4 = W.wasmBackend({ wasmUrl: 'q2.wasm',
      packUrl: 'pack.bin', initTimeoutMs: 50,
      createWorker: () => ({ postMessage() {},
                             terminate() {} }) });
    await throws(() => b4(req), /init timed out after 50 ms/,
      'silent worker init times out by name');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('ghost-wasm-worker: ' + passed + '/' +
              (passed + failed) + (failed ? ' FAIL' : ' PASS'));
  process.exit(failed ? 1 : 0);
})();
