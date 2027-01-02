// Round AR proof: WASM persistent-export shape for ghost
// (GHOST_WASM_PRICING.md shape 2), sandbox/Node only.
// Derives a --lib module by appending export wrappers to
// ../tok-ai-model/tok_ai_mini_q2.tok in a temp dir -- the q2
// source itself is NOT modified; moving the wrappers into it
// is the real build, a design decision. One instance, pack loaded
// once (second load refused), ghost_fim called repeatedly on
// the same instance with arena reset per call (no growth),
// output byte-identical to the CLI-shaped module (shape 1)
// on the same prompt. Correctness only: no timing taken
// (sandbox load1 > 1), no browser/Worker/Pluto claim.
// Run: node proof-ghost-wasm-persistent.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
let passed = 0, failed = 0;
function ok(c, n) {
  if (c) { passed++; console.log('ok  ', n); }
  else { failed++; console.log('FAIL', n); }
}

const here = __dirname;
const q2 = path.join(here, '..', 'tok-ai-model',
                     'tok_ai_mini_q2.tok');
const pack = path.join(here, '..', 'tok-ai-model',
  'weights_medium_cycle6.int8.bin');
const tokc = path.join(here, '..', 'tok-lang', 'tokc.py');
const wasmHost = path.join(here, '..', 'tok-lang', 'tests',
                           'wasm_host.js');
for (const p of [q2, pack, tokc, wasmHost])
  if (!fs.existsSync(p)) {
    console.log('FAIL missing sibling input: ' + p);
    process.exit(1);
  }

// Export wrappers appended to q2. Host writes path/prefix/
// suffix into one persistent buffer (offsets 0 / 1024 /
// 17408, sides capped 8192 as the helper seam caps them);
// ghost_load records an arena mark after load+buffer so each
// ghost_fim can arena_reset to it -- per-call allocs (FIM_IDS,
// BPE scratch, GEN, FIM_OUT) are reclaimed, weights/KV state
// below the mark persists. Wrapper pre-validates everything
// q2 would refuse() on, because refuse exits the process --
// in a persistent instance that must become a status code.
const WRAPPERS = `
GHOST_LOADS := 0
GHOST_CALLS := 0
GHOST_MARK := 0
GHOST_BUF := alloc(u8, 1)
export fn ghost_buf() -> i64 {
  if len(GHOST_BUF) < 33792 { GHOST_BUF = alloc(u8, 33792) }
  ret addr(GHOST_BUF)
}
export fn ghost_load(path: []u8) -> i64 !io {
  if GHOST_LOADS > 0 { ret 0 - 1 }
  if len(GHOST_BUF) < 33792 { GHOST_BUF = alloc(u8, 33792) }
  r := match load(path) { Ok(v) => v, Err(e) => 0 - e }
  if r < 0 { ret r }
  if VER != 2 { ret 0 - 3 }
  if V < 771 { ret 0 - 3 }
  GHOST_LOADS += 1
  GHOST_MARK = arena_mark()
  ret NW
}
export fn ghost_fim(pre: []u8, suf: []u8, gn: i64,
                    fmt: i64) -> i64 !io {
  if GHOST_LOADS == 0 { ret 0 - 2 }
  if gn < 1 { ret 0 - 4 }
  if gn > 16 { ret 0 - 4 }
  if fmt < 0 { ret 0 - 4 }
  if fmt > 2 { ret 0 - 4 }
  if len(pre) > 8192 { ret 0 - 4 }
  if len(suf) > 8192 { ret 0 - 4 }
  if len(pre) == 0 { if len(suf) == 0 { ret 0 - 4 } }
  arena_reset(GHOST_MARK)
  NO_REPEAT = 4
  CACHE_LAM = 0.0
  FIM_SUF = suf
  FIM_IDS = alloc(i64, CTX + gn + 16)
  ft := build_fim_ids(fim_window(pre, true),
                      fim_window(suf, false), fmt, gn)
  greedy_run(FIM_IDS, ft, gn, 1, true)
  GHOST_CALLS += 1
  ret GHOST_CALLS
}
export fn ghost_stats() -> i64 {
  ret GHOST_LOADS * 1000 + GHOST_CALLS
}
export fn ghost_arena() -> i64 {
  ret arena_mark() - GHOST_MARK
}
`;

// Temp dir: os.tmpdir() unless it is (nearly) full -- the
// sandbox /tmp is a small tmpfs other rounds fill; falling
// back to a repo-local temp keeps the proof runnable. The
// finally below removes it either way.
let tmpBase = os.tmpdir();
try {
  const st = fs.statfsSync(tmpBase);
  if (st.bavail * st.bsize < 8 * 1024 * 1024) tmpBase = here;
} catch (e) { /* statfs unavailable: keep tmpdir */ }
const tmp = fs.mkdtempSync(path.join(tmpBase, 'ghost-ar-'));
try {
  const libTok = path.join(tmp, 'q2lib.tok');
  const libWasm = path.join(tmp, 'q2lib.wasm');
  const cliWasm = path.join(tmp, 'q2cli.wasm');
  fs.writeFileSync(libTok,
    fs.readFileSync(q2, 'utf8') + WRAPPERS);
  execFileSync('python3',
    [tokc, libTok, '--target', 'wasm', '--lib', '-o', libWasm],
    { stdio: 'pipe' });
  execFileSync('python3',
    [tokc, q2, '--target', 'wasm', '-o', cliWasm],
    { stdio: 'pipe' });
  const libBytes = fs.readFileSync(libWasm);
  console.log('lib module', libBytes.length, 'B; cli module',
              fs.statSync(cliWasm).size, 'B; pack',
              fs.statSync(pack).size, 'B');

  let out = [];
  const host = { memory: null };
  const dec = (p, l) => new TextDecoder().decode(
    new Uint8Array(host.memory.buffer, Number(p), Number(l)));
  host.env = {
    __tok_write: (p, l) => out.push(Buffer.from(
      new Uint8Array(host.memory.buffer, Number(p), Number(l)))),
    __tok_exit: c => { const e = new Error('tok exit ' + c);
                       e.tokExit = Number(c); throw e; },
    __tok_f64_parse: (p, l) =>
      parseFloat(dec(p, l).replace(/_/g, '')),
    __tok_file_size: (p, l) => {
      try { const s = fs.statSync(dec(p, l));
            return s.isFile() && s.size ? BigInt(s.size) : -1n; }
      catch (e) { return -1n; } },
    __tok_read_file: (p, l, d, cap) => {
      try { const data = fs.readFileSync(dec(p, l));
            const n = Math.min(data.length, Number(cap));
            new Uint8Array(host.memory.buffer, Number(d), n)
              .set(data.subarray(0, n));
            return BigInt(n); }
      catch (e) { return -1n; } },
    __tok_write_file: () => 0n,
    __tok_nargs: () => 0n,
    __tok_arg_len: () => 0n,
    __tok_arg_copy: () => {},
  };
  const inst = new WebAssembly.Instance(
    new WebAssembly.Module(libBytes), { env: host.env });
  host.memory = inst.exports.memory;
  const ex = inst.exports;
  ok(Object.keys(ex).sort().join(',') ===
     'ghost_arena,ghost_buf,ghost_fim,ghost_load,' +
     'ghost_stats,memory,tok_init',
     'lib exports: ghost_* + memory + tok_init, no _start');
  ok(ex.tok_init() === 0n && ex.tok_init() === 0n,
     'tok_init idempotent');
  const buf = Number(ex.ghost_buf());
  const put = (off, s) => {
    const b = Buffer.from(s);
    new Uint8Array(host.memory.buffer, buf + off, b.length)
      .set(b);
    return [BigInt(buf + off), BigInt(b.length)];
  };
  const pre = 'fn main() !io {\n  x := ';
  const suf = '\n  print(x)\n}\n';
  // ghost before load: status code, no exit, instance alive
  let a = put(1024, pre), b = put(17408, suf);
  ok(ex.ghost_fim(a[0], a[1], b[0], b[1], 16n, 0n) === -2n,
     'ghost_fim before load = -2, instance survives');
  const p = put(0, pack);
  ok(ex.ghost_load(p[0], p[1]) === 1024000n,
     'ghost_load once: NW=1024000');
  console.log('memory after load',
              host.memory.buffer.byteLength, 'B');
  ok(ex.ghost_load(p[0], p[1]) === -1n,
     'second ghost_load refused (-1), pack not reloaded');
  const ghosts = [], deltas = [];
  for (let i = 0; i < 3; i++) {
    a = put(1024, pre); b = put(17408, suf); out = [];
    const r = ex.ghost_fim(a[0], a[1], b[0], b[1], 16n, 0n);
    ghosts.push(Buffer.concat(out).toString());
    deltas.push(ex.ghost_arena());
    ok(r === BigInt(i + 1), 'call ' + (i + 1) + ' returns count');
  }
  ok(ghosts[0].length > 0 && ghosts[0] === ghosts[1] &&
     ghosts[1] === ghosts[2],
     'same instance, 3 calls, identical ghost: ' +
     JSON.stringify(ghosts[0]));
  ok(deltas[0] > 0n && deltas[0] === deltas[1] &&
     deltas[1] === deltas[2],
     'arena delta constant across calls (' + deltas[0] +
     ' B): reset reclaims per-call allocs, no growth');
  a = put(1024, 'fn fib(n: i64) -> i64 {\n' +
                '  if n < 2 { ret n }\n  ret ');
  b = put(17408, '\n}\n'); out = [];
  ok(ex.ghost_fim(a[0], a[1], b[0], b[1], 16n, 0n) === 4n &&
     Buffer.concat(out).toString().length > 0,
     'different prompt on same instance answers');
  ok(ex.ghost_fim(a[0], a[1], b[0], b[1], 99n, 0n) === -4n &&
     ex.ghost_fim(BigInt(buf + 1024), 0n,
                  BigInt(buf + 17408), 0n, 16n, 0n) === -4n,
     'bad gn / empty sides = -4 status, no refuse-exit');
  ok(ex.ghost_stats() === 1004n,
     'stats: 1 load, 4 calls on one instance');

  // Parity vs CLI-shaped module (shape 1, fresh instance,
  // reloads pack) through the reference host.
  const preF = path.join(tmp, 'pre.txt');
  const sufF = path.join(tmp, 'suf.txt');
  fs.writeFileSync(preF, pre); fs.writeFileSync(sufF, suf);
  const cliGhost = execFileSync('node',
    [wasmHost, cliWasm, '--greedy-fim', pack, preF, sufF,
     '16', 'psm', '4', '0']).toString();
  ok(cliGhost === ghosts[0],
     'persistent-export ghost byte-identical to CLI wasm');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('ghost-wasm-persistent: ' + passed + '/' +
            (passed + failed) + (failed ? ' FAIL' : ' PASS'));
process.exit(failed ? 1 : 0);
