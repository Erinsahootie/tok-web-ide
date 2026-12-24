# Tok Web IDE

A browser IDE for [Tok](https://github.com/Erinsahootie/tok-lang) — the
token-efficient language designed for an AI author. Bright & Cool
colours (Vibrant Blue #0339F8, Vibrant Indigo #3C40C6, Violet
#8F00FF, Turquoise #40E0D0 over cool greys), smooth transitions,
less is better, no menu bar.

**Use it:** open `index.html` in any browser. It is one self-contained
file, runs offline, no install, no server. (On an iPad, use the live
Space version — the Files preview does not run JavaScript; this file
is for a computer.)

## What it does

- Editor with Tok syntax highlighting and line numbers
- All seven Tok examples built in (hello, fib, fizzbuzz, primes, structs,
  strings, bench)
- **Run** — real execution in the page: a Tok interpreter in
  JavaScript implementing the implemented subset (i64/i32/u8/bool,
  slices/strings, functions/recursion, one `for`, arena `alloc`,
  globals, `print`/`len`/`sub`), with defined wrapping overflow
  (BigInt), bounds/div-zero traps with the same messages as `tokc`,
  no implicit conversions, and `!io` effect checking. Errors are
  plain words with the line highlighted.
- **Assembly view** — source-annotated RISC-V / x86-64, optimised /
  `--no-opt`, generated in the browser from your actual code. It is a
  faithful naive mapping; `tokc.py` output is the reference and may
  differ in optimisation detail.
- Token counter and per-function `!io` badges in the status bar
- Open and save `.tok` files
- **AI panel** (✦ AI button, hidden until opened) — chat/ask, Generate
  (describe → Tok, previewed, then Insert at cursor / Replace all —
  never a silent overwrite), Explain code/selection, Explain assembly,
  and **Fix with AI** after a failed Run (proposed replacement shown as
  a line diff; Accept / Reject). Replies stream in where the provider
  supports it. The system prompt is a condensed `Tok-for-AI.md`, so the
  model is told the implemented subset and its quirks. Insert/replace
  go through the editor's `insertText` path, so Ctrl/Cmd+Z undo works
  in most browsers (a `setRangeText` fallback covers the rest).

## AI setup (optional — the IDE works fully without it)

Bring your own key, or run a model locally. Open ✦ AI → Settings.
Pick a **model preset** to fill provider + model + endpoint in one
go, or set them by hand. Presets use each provider's standard API
model ID; the model field stays editable afterwards, and if your
key cannot use that model the provider will reject it — edit the
field to whatever your account offers.

| Preset | Provider | API model ID |
|---|---|---|
| Claude Opus 5.5 | Anthropic | `claude-opus-5-5` |
| GPT-6.2 Sol | OpenAI-compatible | `gpt-6.2-sol` |
| Claude Fable 5.2 | Anthropic | `claude-fable-5-2` |
| Gemini 4 Neon | Google Gemini | `gemini-4-neon` |
| DeepSeek V4.1 Flash | DeepSeek | `deepseek-flash` |

- **Anthropic Claude** — paste your Anthropic API key. Called directly
  from the browser (Messages API, with Anthropic's
  direct-browser-access header). Default model `claude-sonnet-4-5`,
  editable.
- **OpenAI-compatible** — paste a key and set the base URL
  (`/chat/completions` is added); default `https://api.openai.com/v1`,
  model `gpt-4o-mini`. Works with OpenAI and compatible gateways —
  but some proxies block browser calls (CORS); Anthropic, OpenAI
  and Google Gemini allow them. A CORS block shows up as a plain "could not reach"
  message, not a hang.
- **Google Gemini** — paste a Gemini API key (create one in
  [Google AI Studio](https://aistudio.google.com/apikey)). Called
  directly from the browser (`generativelanguage.googleapis.com`
  v1beta, key in the `x-goog-api-key` header, never in the URL).
  Default model `gemini-2.5-flash`, editable (e.g.
  `gemini-2.5-pro`); endpoint is the API base, or a full
  `...:generateContent` URL used verbatim.
- **DeepSeek** — paste a DeepSeek API key. OpenAI-compatible
  (`https://api.deepseek.com`, `/chat/completions` is added),
  default model `deepseek-flash` (the API alias for DeepSeek
  V4.1 Flash), editable.
- **Ollama (local, no key)** — run `ollama serve`, pull a model
  (`ollama pull qwen2.5-coder`, the default), endpoint defaults to
  `http://localhost:11434`. If this page is served from a website
  rather than opened as a file/localhost, Ollama needs
  `OLLAMA_ORIGINS` set to allow that origin, then a restart.

Privacy: your key is stored only in this browser's `localStorage` —
never in `index.html`, never in the repo, and **Save .tok saves code
only**, so a key can never ride along in a `.tok` file. Anyone with
access to the browser profile could read the stored key, so use a
revocable key. Code (and the error / assembly, for those buttons) is
sent to the provider you pick; with Ollama it never leaves your
computer. Limits: replies are capped (4096 output tokens on
Anthropic and Gemini), assembly sent for explanation is clipped to 12k
characters, chat history keeps the last 6 exchanges, and the model
can still write Tok that does not compile — proposals are previewed
and the Run button is the judge.

Honest limits: host builtins (`readfile`/`writefile`/`argv`) fail in
a defined way in the browser, like bare metal. A step limit stops
bench-scale loops (200 000 rounds is native-compiler territory).

## Files

- `index.html` — the whole IDE, one file (generated; edit the sources)
- `tok-engine.js` — lexer, parser, checker, interpreter, codegen
- `tok-ai.js` — AI client: per-provider request building, response and
  stream (SSE/NDJSON) parsing, code extraction, plain-word errors,
  insert/diff helpers, condensed Tok system prompt
- `template.html` — page shell + AI panel wiring; `build.py` inlines
  engine + AI client + ghost trio + examples (from a sibling `../tok-lang`
  checkout) into `index.html`
- `test-engine.js` — `node test-engine.js` (47 checks: examples match
  `tokc.py` output exactly, traps, `!io`/type errors, assembly for
  both targets opt/no-opt)
- Ghost autocomplete (rounds AL–AS, **wired flag-off** in
  round AO): `ghost-seam.js` session/render model +
  `ghost-settings-ui.js` (`tok-ghost-settings-v1` key) +
  `ghost-client.js` loopback helper client, inlined by
  `build.py`; default off, no fetch/timer until enabled,
  mount in AI settings (`GHOST_PLACEMENT` flips it to the
  footer). `ghost-helper.js` is the 127.0.0.1-only helper
  service (refuses without `TOK_GHOST_HELPER=1`). Round AQ:
  web push spacer prototype behind `GHOST_PUSH_SPACER=false`
  (gutter blanks + textarea scroll spacer + click remap).
  Round AR: `proof-ghost-wasm-persistent.js` — persistent
  `export fn` WASM instance, pack loaded once, arena reset
  per call, CLI-wasm parity (Node sandbox proof, not wired).
  Round AS: `ghost-wasm-worker.js` — WASM Worker glue
  prototype, flag off/not inlined, psm-only (l2r-cache
  refused by name), lazy pack load, strict protocol.
  `GHOST_SEAM.md` plan/history, `GHOST_WASM_PRICING.md`
  backend pricing. Tests: seam 56, settings 28, client 13,
  helper 29, wiring 32, wasm worker 38
  (`node test-ghost-*.js`), wasm persistent proof 14
- `test-ai.js` — `node test-ai.js` (147 checks, mock fetch, no real
  key: request shape/headers per provider, response + stream parsing,
  error paths, code extraction, insert/fix helpers)

MIT licence — see [LICENSE](LICENSE).

## Version

Current version: **0.4.2** — family-wide semantic versioning by
stage/round (patch = small bugfixes, minor = bigger features,
major =
breaking), recorded in `VERSION`; see `CHANGELOG.md` and the
family changelog in tok-lang.

## Licence

GPL-3.0-or-later (see LICENSE). Dependencies keep their own licences.
