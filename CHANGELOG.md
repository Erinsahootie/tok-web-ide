# Changelog — tok-web-ide

Family versioning: semver by stage/round (patch = small
bugfixes, minor = bigger features, major = breaking), family
version recorded in `VERSION`. Full family changelog:
tok-lang `CHANGELOG.md`.

## 0.4.2 — 2026-12-23

- Licence changed to GPL-3.0-or-later (keeping stuff open over maximum adoption). See LICENSE.

## 0.4.0 — 2026-12-22

- Family minor bump to 0.4.0 (header version follows
  `VERSION`); ghost seam stack below ships in this release,
  still flag-off by default.

- Ghost WASM worker glue + /tmp sweep (rounds AS+AT
  2026-12-22): quiet-latency skipped a fifth time (load1
  1.37-4.75, never <= 1; no timing taken). AS:
  `ghost-wasm-worker.js` prototype, flag off (not inlined,
  template/index untouched, backend creation spawns/fetches
  nothing) — strict init/ghost/stats worker protocol, lazy
  wasm+pack fetch on first call, pack loaded once into the
  AR persistent instance, virtual FS = pack bytes only,
  named timeouts/404s with fresh-worker retry, health/stats
  never spawn. PSM/cache-0 only: l2r-cache refused by name
  pre-spawn (AR wrappers pin CACHE_LAM=0). Hosted assets
  only (relative/https/loopback; file:/data:/blob: refused).
  Tests 38/38 end-to-end vs real module+pack in a vm, seam
  session integration; ghost suite seam 56/settings 28/
  client 13/helper 29/wiring 32/engine 47 all still pass,
  index unchanged 139,226 B. Browser/Pluto/CSP/timing
  unproven. AT: /tmp inventory (131M/512M, nothing >30 min
  old, parallel lanes active) — removed only 11 empty
  scratch dirs >10 min old via rmdir, 0 B freed, rest left
  as live evidence. Flag off.
- Ghost push spacer + WASM persistent-export proof (rounds
  AQ+AR 2026-12-22): quiet-latency skipped a fourth time
  (sandbox load1 > 1 throughout; no timing taken). AQ: web
  push spacer prototyped behind `GHOST_PUSH_SPACER=false` —
  pure `pushSpacerModel`/`pushVisualToLogical`/
  `pushLogicalToVisual` in `ghost-seam.js` (blank gutter
  rows, exact bottom/right padding spacer so #code scroll
  range matches pushed #hl, click row/col remap with
  inside-ghost = anchor), template glue inert while the flag
  is off (status still labels push as overlay). Known
  partials: drag-select starting in a push ghost, keyboard
  row jumps dismiss on keyup. Seam tests 35→56, wiring
  27→32. AR: `proof-ghost-wasm-persistent.js` derives a
  `--lib` wasm by appending `export fn` wrappers
  (`ghost_buf/load/fim/stats/arena`) to q2 in a temp dir —
  q2 source untouched — one Node instance, pack loaded once
  (second load refused), 4 calls identical/stable, arena
  reset per call (delta constant 7,984 B, no growth),
  bad input = status codes not refuse-exit, ghost
  byte-identical to CLI-shaped wasm. 14/14. Browser/Worker/
  Pluto/timing still unproven. Index rebuilt 139,226 B.
  Flag off.
- Ghost wired flag-off + WASM pricing (rounds AO+AP
  2026-12-22): quiet-latency skipped again (load1 1.95–3.29
  > 1). AO: `build.py` inlines seam+settings+new
  `ghost-client.js` (split from the Node helper, which
  re-exports it) into the page; default **off** — no session,
  timer, or fetch until the user enables ghost (vm-tested).
  One `#ghostMount` in AI settings, `GHOST_PLACEMENT` flips
  it to the footer in one word (placement the maintainer's call).
  Overlay splice into `#hl` only, Tab/Esc/Ctrl+Right only
  while a ghost shows, one-undo accept, IME-safe, helper
  health named in status, push labelled overlay until the
  web spacer exists. Tests 35+28+13+29+27, engine 47/47.
  Index rebuilt (also picks up 3 stale tok-lang examples).
  AP: `GHOST_WASM_PRICING.md` — q2.wasm 38,880 B + int8 pack
  1,065,237 B measured, lazy-load only, ~0.52 GFLOP
  worst-case estimate (no timing taken), helper-first
  recommendation. Flag off.
- Ghost helper backend + settings UI seam (rounds AM+AN
  2026-12-22): quiet-latency round skipped (sandbox load1
  1.1–2.6 > 1 throughout, numbers would not be quiet).
  AM: `ghost-helper.js` — backend option A prototyped,
  **flag off** (CLI refuses without `TOK_GHOST_HELPER=1`,
  page loads none of it): 127.0.0.1-only, strict request
  shape (profile pins format/cache, cap ≤ 16, 8192-char
  sides), origin gate + `X-Tok-Ghost` preflight header +
  Private-Network-Access answer, elf `spawn`ed shell-free
  with user text in temp files only (native argv shape),
  stub explicit-only and labelled, missing elf/pack = loud
  503. Client `helperBackend` is loopback-URL-only and
  fetches nothing until an enabled session calls it.
  Real-elf sandbox proof: health `backend=elf`, one PSM
  ghost returned through the wire. `test-ghost-helper.js`
  29/29 (incl. seam-session integration). AN:
  `ghost-settings-ui.js` — pure settings UI seam, unwired
  (placement the maintainer's call): own `tok-ghost-settings-v1`
  key (AI blob untouched, tested), corrupt/unknown = off
  + named reason, toggle/profile/render view model
  (profile/render disabled while off), status always names
  the live state incl. stub/unavailable/unprobed, escaped
  HTML with `data-ghost-setting`, no inline handlers.
  `test-ghost-settings-ui.js` 28/28; it caught a seam bug
  (full settings object did not round-trip strict parse —
  `maxLines`/`maxChars` now accepted with ranges).
  Template/index untouched. Flag off.
  Backend choice, toggle placement, default flip: the maintainer's.
- Ghost seam plan + pure module (round AL 2026-12-22):
  `GHOST_SEAM.md` (wiring slices, backend options,
  overlay-vs-push pricing) and `ghost-seam.js` — strict
  settings, session state machine, render model mirroring
  native AE/AG/AI/AJ/AK, backend injected. **Not wired
  into template/index; page unchanged, nothing loads it.**
  `node test-ghost-seam.js` 35/35.
  Backend (local helper vs WASM) + default flip are
  the maintainer's calls.

## 0.3.1 — 2026-12-21

- Bright & Cool restyle (2026-12-21): Vibrant Blue
  #0339F8, Vibrant Indigo #3C40C6, Violet #8F00FF, Turquoise
  #40E0D0 over cool greys, replacing the old Pluto greys.
  Gradient header accent, calm indigo→deep-violet selected/
  primary states with a soft turquoise edge, vibrant hover,
  Tok Mono code stack, palette syntax colours, smooth
  transitions, AI panel/message entrance animation, slim
  gradient scrollbars, turquoise focus rings, and
  `prefers-reduced-motion` support. CSS-only; layout,
  functionality and ids unchanged.

## 0.3.0 — 2026-12-21

- Family minor bump to 0.3.0 (header version follows
  `VERSION`).

## 0.2.0 — 2026-12-15

- Five model presets in AI Settings (Claude Opus 5.5, GPT-6.2 Sol,
  Claude Fable 5.2, Gemini 4 Neon, DeepSeek V4.1 Flash) filling
  provider + standard API model ID + endpoint; model field stays
  editable. New DeepSeek provider (OpenAI-compatible,
  `https://api.deepseek.com`, default `deepseek-flash`). AI tests
  147/147, mock-proven; live key proof owed.
- Google Gemini AI provider (default `gemini-2.5-flash`, key in
  `x-goog-api-key` header, streaming) alongside Anthropic,
  OpenAI-compatible and Ollama. Mock-tested; live key proof owed.
- Version shown in the header, read from `VERSION` at build
  time (`build.py` inlines it into `index.html`).

## 0.1.0 — 2026-12-15

First packaged release, as part of the unified `tok` package.
See tok-lang `CHANGELOG.md` for the family entry.
