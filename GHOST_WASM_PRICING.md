# Ghost WASM backend — pricing (round AP, local, 2026-12-22)

**Analysis only. Nothing wired, nothing pushed, no timing
taken** (sandbox load1 stayed > 1, so latency numbers would
not be quiet — same reason the quiet-latency round keeps
being skipped). Sizes below are measured; speed figures are
labelled estimates from FLOP arithmetic, not measurements.
Backend choice (helper vs WASM vs neither) is the maintainer's.

## Measured sizes

Compiled today in the sandbox:
`tokc.py tok-ai-model/tok_ai_mini_q2.tok --target wasm`
(the exact inference program the native IDE/helper run —
Q2 int8 loader, BPE, FIM prompt build, KV-cache greedy,
cache-LM; 1,156 lines of Tok).

| piece | raw | gzip |
|---|---:|---:|
| `q2.wasm` module | 38,880 B | 11,447 B |
| tok cycle6 int8 pack (`weights_medium_cycle6.int8.bin`) | 1,065,237 B | 998,372 B |
| rust phase1 int8 pack (for a rust web IDE) | ~1,065,094 B | ~same |
| current `index.html` (round AO, ghost inlined) | 132,656 B | — |

So WASM ghost is **not** a page-size problem if loaded
lazily: ~1.01 MB gzip total, fetched only when the user
first enables ghost, cacheable after. Inlining it into the
single-file page as base64 would add ~1.42 MB (+33%) to
every page load for everyone — that shape is priced and
rejected; lazy separate assets or nothing. Catch: `file://`
pages cannot `fetch` sibling `.wasm`/pack files in most
browsers, so WASM ghost means hosted page (or the base64
shape), while the helper works from `file://` today
(round AM origin gate allows it).

## Compute price (estimate, no timing taken)

Model: 1,024,000 params, d=224, 2 layers, ctx=256,
vocab=771 (pack header). Per token ≈ 2×params ≈ 2.05 MFLOP
of matmul. A ghost request prefills the prompt then decodes
≤16 tokens:

- worst case prompt budget = ctx − 3 − cap = 237 tokens
  → ~486 MFLOP prefill + ~33 MFLOP decode ≈ **0.52 GFLOP**
- typical small file / short prefix window is far under
  that; prefill dominates either way.

Tok's wasm backend emits scalar f64 — no SIMD (`v128`)
emission exists in tokc today (checked), and weights dequant
to a flat f64 array (1.024M × 8 B ≈ 8.2 MB arena) plus KV
cache (2 layers × 256 ctx × 224 d × K+V × 8 B ≈ 1.8 MB).
At a guessed 0.5–2 GFLOP/s scalar-wasm rate, worst-case
request ≈ 0.25–1 s. **That range is arithmetic, not a
measurement** — the real number needs a quiet machine and a
browser, and Pluto's tok-wasm JIT has a known
`memory.grow` trap around ~1 MiB (tok-lang README), which
this arena exceeds: WASM ghost in Pluto is likely blocked
until that follow-up lands, whatever the speed.

Levers if WASM is chosen, in order: (1) prefix/KV reuse
across keystrokes (prefill is the bill; decode is 6%),
(2) shorter prompt window, (3) SIMD emission in tokc wasm
backend, (4) int8 kernels — last, dequant-on-load already
measured ≈ free at 1M (tok-ai-model/INT8_PACK.md).

## Integration shapes, priced

1. **CLI-shaped module per request (cheapest to build).**
   The compiled module exports `main`/`_start` and imports
   the fixed `env` host set (`__tok_write`, `__tok_exit`,
   `__tok_f64_parse`, file size/read/write, argv). A JS host
   can fake argv + a virtual filesystem (pack, prefix file,
   suffix file) and capture `__tok_write` as the ghost —
   zero Tok changes. Price: every request re-instantiates,
   re-reads and re-dequants the 1 MB pack and re-verifies
   CRC before generating. Fine for a proof, wasteful as the
   product.
2. **Persistent instance + `export fn` refactor (the real
   build).** Split q2.tok load-once from greedy-per-call,
   export both, keep weights/KV in module globals, call from
   a Web Worker so inference never janks typing (worker +
   message protocol + CSP `worker-src`/`wasm-unsafe-eval`
   considerations on hosted pages). Price: a Tok refactor
   with parity tests vs the elf (greedy ids must match),
   plus worker glue. This is the only shape worth shipping.
3. **JS reimplementation of inference.** Priced and
   rejected: a second forward pass to keep in parity with
   Tok/native forever, for no size win (pack still 1 MB).

## Helper (AM/AO, already wired flag-off) vs WASM

| | local helper | WASM (shape 2) |
|---|---|---|
| download | none | ~1.01 MB gzip lazy, then cached |
| works from `file://` | yes | no (hosted only) |
| helper process to run | yes, status names it when down | no |
| code leaves the box | no (127.0.0.1) | no (in-page) |
| same model as native | yes, same elf+pack | yes, same Tok+pack |
| Pluto today | fetch to loopback, unproven | likely blocked (`memory.grow` trap) |
| build remaining | done (prototype) | export-fn refactor + worker + parity |
| per-request cost | native f64 elf spawn | scalar wasm, prefill-bound (est. above) |

Recommendation: keep helper as the first backend (it is
wired, flag-off, today), and only pay shape-2 WASM if the maintainer
wants ghost on the hosted page with no helper running.
Either way the seam/session/settings from AL/AN/AO do not
change — backend is injected.

## Round AR update (2026-12-22): shape 2 proven in Node

`proof-ghost-wasm-persistent.js` (tok-web-ide, 14/14)
derives the persistent-export module by appending
`export fn` wrappers (`ghost_buf/load/fim/stats/arena`)
to q2 in a temp dir — q2 itself untouched — compiles
`--target wasm --lib` (39,984 B vs CLI 38,880 B), and runs
one Node instance: pack loaded once (second load refused),
memory 12,451,840 B after load, repeated `ghost_fim` calls
identical, arena reset to a post-load mark each call
(per-call delta constant 7,984 B — no growth over calls,
the long-lived-worker leak priced in shape 2 is handled),
bad input returns status codes instead of q2's refuse-exit,
and the ghost is byte-identical to the CLI-shaped module.
So shape 2's remaining price is host glue only: Worker +
message protocol, lazy asset fetch/cache, CSP, browser and
Pluto verdicts, quiet timing. The Tok refactor is now
"move the proven wrappers into q2", not a redesign.

## Proof owed if the maintainer picks WASM

Quiet-machine browser timing (prefill vs decode split),
greedy-id parity wasm vs elf on fixed prompts, worker
jank check while typing, Pluto `memory.grow` verdict, and
which pack ships (cycle6 tok / later cycle / rust) with its
update cadence. None of that is claimed here.

## Round AS update (2026-12-22): worker glue prototyped

`ghost-wasm-worker.js` (flag off, not inlined, page
untouched) is shape 2's host glue: lazy Worker spawn on
first backend call, init fetches wasm+pack once, virtual
FS serves only pack bytes, strict init/ghost/stats
protocol, named timeouts/failures, health/stats never
spawn. Tested 38/38 in a Node vm against the real derived
module + pack, incl. seam-session integration. Remaining
price if the maintainer picks WASM: wiring behind a settings backend
choice, l2r-cache wrapper parameter (AS is psm/cache-0
only, refused by name otherwise), hosted asset placement +
CSP/Blob-worker verdicts in real browsers, Pluto
`memory.grow`, quiet timing. Helper-first recommendation
unchanged.
