# Web IDE ghost seam — plan (round AL, local, 2026-12-22)

**Nothing wired, nothing pushed.** `ghost-seam.js` (pure state
machine + render model, `node test-ghost-seam.js` 35/35) sits
beside the page; `template.html`/`index.html` are untouched and
load none of it. This is the wiring plan for when the maintainer says go,
mirroring native rounds AE/AG/AI/AJ/AK so both IDEs behave the
same: **off by default, PSM + cache 0, cap16, debounce 250 ms,
min prefix 3, Tab accept / Esc dismiss / Ctrl+Right word only
while a ghost shows.** Default flip, backend, and render feel
are the maintainer's calls.

## Why the web editor is actually ready for this

The editor is already the classic overlay shape
(`template.html:167-169`): a transparent-text `<textarea
id="code">` (turquoise caret) exactly over `<pre id="hl">`,
same font/padding/`pre`, scroll synced (`syncScroll`, :278),
gutter beside. So a ghost never enters `code.value` — it is
spliced into the `#hl` HTML at the cursor in a muted span.
Tokens, assembly, Save, Run all read `code.value`, so
display-only is automatically clean, the same invariant the
native IDE relies on. No contenteditable rewrite, no editor
library.

## Wiring slices (each flag-off, each testable)

1. **Inline the seam.** `build.py` gains one replace like the
   existing `/*__AI__*/` (:244): `/*__GHOST__*/` →
   `ghost-seam.js`, exposing `TokGhost`. Page still inert:
   no session is created while the setting is off.
2. **Setting.** Separate localStorage key
   `tok-ghost-settings-v1` (never inside `tok-ai-settings-v1`
   — the AI key must not share a blob a ghost toggle
   rewrites; same rule as native ghost.conf vs ai.conf).
   Parsed by `TokGhost.parseSettings`: unknown/bad = off +
   status line naming it. A small toggle in the AI panel or
   footer; exact placement is the maintainer's design call.
3. **Session glue (~80 lines in template).** On `input`
   (:279) and selection/cursor moves: `session.afterChange`,
   (re)arm one `setTimeout(debounceMs)`; on fire,
   `session.due(...)` then `refresh()`. `refresh()` (:265)
   asks `renderModel` for segments and wraps the ghost
   segment in `<span class="ghost">` (muted, Bright & Cool
   `--muted`; no syntax highlighting inside ghost text, as
   native). Keydown (:281): Tab/Esc/Ctrl+Right consult the
   session **only when `visible()`**, else fall through to
   today's behaviour byte-for-byte (Tab = two spaces).
   Accept inserts via the existing `aiApplyEdit` (:462)
   `execCommand('insertText')` path = one browser undo step.
4. **Backend (the real decision, below).** Session takes an
   injected `async ({prefix,suffix,profile,format,cacheLam,
   cap}) -> string`; everything above works with a labelled
   stub backend first, screenshot-provable like native
   `--demo-ghost-multi`.

## Backend options — the maintainer picks, none assumed

The browser cannot run the Q2 elf subprocess. Options:

- **A. Local helper (recommended first).** A tiny localhost
  service wrapping the same elf+pack, `fetch` to
  `127.0.0.1:<port>` only when enabled. Same model/profile
  as native, code never leaves the box. Costs: helper must
  be running (status line says so plainly when it isn't,
  never a silent fallback), CORS + Private-Network-Access
  preflight from an `https`/file page, and the helper needs
  its own strict request shape (prefix/suffix JSON, cap16,
  no shell interpolation — the native rules carry over).
- **B. In-page WASM model.** tok-js/WASM inference with the
  int8 pack as a page asset. No helper, works offline, but
  pack download size + WASM speed are unmeasured, and it is
  a bigger build than the seam.
- **C. BYO provider (not recommended for ghost).** The AI
  panel's providers are chat models: per-keystroke latency
  and cost are wrong for autocomplete, and code would leave
  the machine on every pause. Fine for Ask/Generate, not
  ghost.

## Render: overlay first, push is harder on web

Round AK native push works because native draw owns every
row. On web, `#hl` can push (ghost rows in the highlight
layer + blank gutter rows) but the `<textarea>` above it
cannot — its real text below the cursor would stay put and
desync from `#hl` by `ghostRows` lines, caret included.
Honest push on web needs a synced spacer (e.g. mirroring
ghost newlines into a hidden textarea layer or switching
the textarea to a transformed/clipped pair) — real work,
feel risk. Recommendation: ship overlay (round-AI shape,
already the seam default), let the maintainer judge native push vs
overlay first, and only pay the web spacer cost if push
wins. `renderModel` already reports `ghostRows` so the
gutter half is priced.

## Risks / proof owed at wiring time

- IME/composition, mobile keyboards (iPad): ghost must hide
  during composition; Tab may not exist — accept needs a
  tap target if the maintainer wants it there.
- Long lines / horizontal scroll: ghost span must not change
  `#hl` scroll width vs textarea (clip like native pane).
- Undo: verify accept is one Ctrl+Z in real browsers
  (`execCommand` is deprecated but is what `aiApplyEdit`
  already relies on).
- Proof: node seam tests (done, 35/35), then a labelled
  stub screenshot in Pluto + a real-backend shot, flag-off
  page diff empty. On-box/browser feel is the maintainer's.

## Rounds AM+AN (2026-12-22) — helper + settings UI prototyped

Quiet-latency skipped again: sandbox load1 stayed > 1
(1.1–2.6), so no latency numbers were taken. Both rounds
flag-off, page untouched, nothing pushed.

- **AM `ghost-helper.js`** (option A, prototyped not chosen):
  CLI refuses without `TOK_GHOST_HELPER=1`; binds 127.0.0.1
  only; `GET /health` names `elf|stub|unavailable`;
  `POST /ghost` strict (unknown field / cap > 16 / side >
  8192 / profile≠format+cache all refused by name), origin
  gate (loopback, file://, one exact `TOK_GHOST_ORIGIN`),
  `X-Tok-Ghost: 1` header forcing preflight, PNA answered.
  Elf spawn is shell-free, native argv, user text in temp
  files only; stub is explicit (`TOK_GHOST_HELPER_STUB=1`)
  and labelled in health + every reply; no elf/pack = 503
  naming `TOK_IDE_AI_ELF`/`TOK_IDE_AI_PACK`, never a silent
  stub. Client `helperBackend()` rejects non-loopback URLs
  and fetches nothing until an enabled session calls it.
  Tests 29/29 incl. fake-elf argv/file proof and a seam
  session end-to-end; sandbox real-elf proof returned a
  PSM ghost through the wire (correctness only, no timing).
  Run it: `TOK_GHOST_HELPER=1 TOK_IDE_AI_ELF=… TOK_IDE_AI_PACK=…
  node ghost-helper.js` (port `TOK_GHOST_PORT`, default 8766).
- **AN `ghost-settings-ui.js`** (slice 2's pure half):
  `tok-ghost-settings-v1` load/save (AI blob untouched),
  `applyChange` DOM-string → strict settings, view model
  (toggle always live; profile/render disabled while off),
  status text naming off/on+profile+render+backend state,
  escaped HTML with `data-ghost-setting` and no inline
  handlers. Tests 28/28. Wiring still needs the maintainer's mount
  placement + one delegated change listener + slice 1/3.
  AN caught a seam bug: a full settings object failed
  strict parse (`maxLines`/`maxChars` unknown) — fixed in
  `ghost-seam.js` with ranges, seam tests still 35/35.

Still the maintainer's calls: helper vs WASM vs neither, toggle
placement, overlay vs push on web, default flip, and when
any of this gets wired/pushed.

## Rounds AO+AP (2026-12-22) — wired flag-off + WASM priced

Quiet-latency skipped a third time: sandbox load1 1.95–3.29
> 1, so no latency numbers were taken. AO+AP picked instead.
Shipped in 0.4.0; AIO untouched.

- **AO wiring (slices 1–3, flag off).** `build.py` inlines
  `ghost-seam.js` + `ghost-settings-ui.js` + new
  `ghost-client.js` (browser half split out of the Node
  helper; `ghost-helper.js` re-exports it, one client
  implementation) as `/*__GHOST__*/`. Default **off**: no
  session, timer, or fetch until the user enables ghost in
  settings (tested in a vm with a fetch that must not fire).
  Placement is reversible by design: one `#ghostMount` node
  in AI settings, `GHOST_PLACEMENT='ai-settings'`; flip that
  one word to `'footer'` and the same mount moves to the
  footer (hint hidden there) — the maintainer's design call, either
  way is one word, no other code changes. Session glue:
  input/keyup/click re-arm one debounce timer, ghost spliced
  into `#hl` only (never `code.value`), Tab/Esc/Ctrl+Right
  consult the session only while a ghost shows (else today's
  Tab-as-spaces byte-for-byte), accept via `aiApplyEdit` one
  undo step with the synthetic input suppressed so a
  word-accept remainder survives, IME composition hides the
  ghost, backend health probed only after enable and named
  in the status (elf/stub/unavailable), `render=push`
  honestly labelled "push needs web spacer, showing overlay"
  until the spacer exists. Known partial: highlight regex
  runs per segment, so a string/comment spanning the cursor
  can mis-colour around a ghost. Tests: seam 35/35,
  settings 28/28, client 13/13, helper 29/29, wiring 27/27,
  engine 47/47. `index.html` rebuilt 104,330 → 132,656 B
  (ghost trio+glue ≈ +25.3 KB; +2,991 B is three tok-lang
  examples — closures/empty-slices/nested-slices — the stale
  Dec-21 build had not picked up). Browser/Pluto screenshot
  + real-helper feel still owed; not claimed.
- **AP WASM pricing** (`GHOST_WASM_PRICING.md`): q2 inference
  compiles to wasm today — module 38,880 B (gzip 11,447),
  int8 pack 1,065,237 B (gzip 998,372) — lazy-load only,
  base64-inline priced and rejected, `file://` cannot fetch
  sibling assets. Worst-case request ≈ 0.52 GFLOP
  (237-token prefill dominates; labelled estimate, no timing
  taken), scalar f64 only (no SIMD emission in tokc wasm),
  ~8.2 MB dequant arena + ~1.8 MB KV. CLI-shaped module per
  request = cheap proof, reloads pack each time; persistent
  `export fn` + Worker = the real build. Pluto tok-wasm
  `memory.grow` trap ~1 MiB likely blocks WASM ghost there.
  Recommendation: helper first (wired now), WASM only if
  The maintainer wants hosted-page ghost with no helper running.

Still the maintainer's calls: placement (AI settings vs footer),
helper vs WASM vs neither, overlay vs push, default flip,
when any of this pushes.

## Rounds AQ+AR (2026-12-22) — push spacer + persistent WASM

Quiet-latency skipped a fourth time: sandbox load1 stayed
> 1 (1.48–3.17), so no latency numbers were taken. AQ+AR
picked instead. Shipped in 0.4.0; AIO untouched; no training.

- **AQ web push spacer prototype, flag off**
  (`GHOST_PUSH_SPACER=false` in template; overlay remains
  the shipped shape and the status still says so). Insight:
  the `#hl` splice already pushes suffix text visually —
  what was missing is the textarea-owned geometry. Pure
  model in `ghost-seam.js`: `pushSpacerModel` (blank gutter
  rows under the cursor line; exact bottom spacer =
  ghostRows lines and right spacer = widest-visual minus
  widest-logical cols, applied as `#code` padding so its
  scroll range matches pushed `#hl`), `pushVisualToLogical`
  (click remap: above/anchor/suffix-row/below, inside-ghost
  clicks resolve to the anchor so the ghost survives),
  `pushLogicalToVisual` (inverse, caret reasoning/tests).
  Template glue: gutter+padding in `refresh()`, mousedown
  intercept only while a push ghost shows (measured
  line-height/char-width, shift-click extends, unmeasurable
  = native click), status reads "push spacer prototype"
  only when the flag is flipped. Partials, named: drag-select
  starting inside a push ghost is not remapped (shift-click
  is), ArrowUp/Down visual jump dismisses on keyup as
  before, selection highlight during a drag can offset,
  horizontal spacer is exact for `pre` monospace only.
  Tests: seam 56/56 (21 new), wiring 32/32 (5 new),
  settings 28, client 13, helper 29, engine 47. Index
  index rebuilt to 139,226 B. Browser feel/screenshot still owed;
  flipping the flag is the maintainer's call after judging native
  push vs overlay.
- **AR WASM persistent-export proof**
  (`proof-ghost-wasm-persistent.js`, 14/14, Node sandbox):
  derives a `--lib` module by appending `export fn`
  wrappers to q2 in a temp dir (q2 source untouched;
  moving wrappers in is the real build). One instance:
  exports `ghost_buf/load/fim/stats/arena` + `memory` +
  `tok_init`, no `_start`; pack loaded once
  (NW=1,024,000, memory 12,451,840 B after load, second
  load refused -1); host writes path/prefix/suffix into a
  persistent 33,792 B buffer (sides capped 8192);
  `ghost_load` records an arena mark and each `ghost_fim`
  `arena_reset`s to it — per-call delta constant 7,984 B
  across calls, no arena growth; 3 identical calls +
  a different prompt on the same instance; bad gn/empty/
  before-load return status codes (-4/-2) instead of q2's
  refuse-exit, which a persistent instance cannot afford;
  ghost byte-identical to the CLI-shaped wasm module on
  the same prompt. Lib module 39,984 B vs CLI 38,880 B.
  Still unproven: browser + Web Worker glue, hosted-page
  asset loading, Pluto `memory.grow`, any timing.

Still the maintainer's calls: placement, helper vs WASM vs neither,
overlay vs push (and flipping `GHOST_PUSH_SPACER`), default
flip, when any of this pushes.

## Rounds AS+AT (2026-12-22) — WASM worker glue + /tmp sweep

Quiet-latency skipped a fifth time: sandbox load1 1.37 at
pick time, spiking to 4.75 during the round, never <= 1, so
no latency numbers were taken. AS+AT picked instead.
Shipped in 0.4.0; AIO untouched; no training; page untouched.

- **AS WASM worker glue prototype, flag off**
  (`ghost-wasm-worker.js` + `test-ghost-wasm-worker.js`
  38/38): build.py does not inline it, template/index load
  none of it (tested), and creating `wasmBackend(...)`
  spawns no Worker and fetches nothing until first call.
  Worker half is a self-contained source string (what tests
  run in a Node vm is byte-for-byte what a browser Worker
  would run): strict init/ghost/stats protocol (unknown
  field/type refused by name, ghost-before-init named,
  second init refused with no refetch), lazy fetch of
  wasm+pack on init only, virtual FS serving only the pack
  bytes as `pack.int8` (model sees no real path), AR
  persistent exports, status codes become named errors,
  reply carries calls/arenaDelta/stats. Main-thread half is
  the seam's injected backend shape: id-correlated replies,
  init/ghost timeouts named, init failure loud (HTTP status
  named, no silent stub) and retryable from a fresh worker,
  `health()`/`stats()` never spawn, `terminate()`
  idempotent and terminal. End-to-end in tests against the
  real derived module (39,984 B) + cycle6 pack
  (1,065,237 B): 1 worker, 2 fetches, pack loaded once,
  repeated ghost identical, arena delta constant, seam
  session shows the worker ghost. Partials, named: **PSM /
  cache 0 only** — AR wrappers pin `CACHE_LAM=0`, so
  l2r-cache is refused by name pre-spawn until wrappers
  grow a cache parameter (no silent psm substitution);
  asset URLs relative/https/http-loopback only, file:/data:/
  blob: refused (hosted page only); side cap is 8192 UTF-8
  bytes. Browser/Pluto/CSP (`worker-src`, Blob worker) and
  any timing still unproven. Wiring it behind a backend
  choice in settings is the maintainer's call.
- **AT stale /tmp scratch sweep**: inventory first —
  512M tmpfs, 127-131M used, ~382M free, 331→356 entries
  during the round (parallel lanes writing), **nothing
  older than 30 min** (VM up 28 min). So "stale" was
  defined narrowly: empty top-level scratch dirs older
  than 10 min, removed with `rmdir` only (fails safe if
  non-empty). Removed 11 (`ghost-home-*` x10,
  `ai-aj-home`), 0 bytes freed. Everything else — other
  lanes' .s/.ppm/logs/test dirs under 30 min old — left
  untouched: it is live scratch/evidence, not stale, and
  /tmp is not under pressure. My own test temp dirs
  self-clean (verified none left).

Still the maintainer's calls: placement, helper vs WASM vs neither
(and wiring AS behind that choice), overlay vs push (and
flipping `GHOST_PUSH_SPACER`), l2r-cache wrapper parameter,
default flip, when any of this pushes.
