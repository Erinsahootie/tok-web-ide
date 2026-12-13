# Tok Web IDE

A browser IDE for [Tok](https://github.com/Erinsahootie/tok-lang) — the
token-efficient language designed for an AI author. Pluto colours
(#2E2E2E, #434343, #3E88FF, #A1C0EB), less is better, no menu bar.

**Use it:** open `index.html` in any browser. It is one self-contained
file, runs offline, no install, no server. (On an iPad, use the live
Space version — the Files preview does not run JavaScript; this file
is for a computer.)

## What it does

- Editor with Tok syntax highlighting and line numbers
- All six Tok examples built in (hello, fib, fizzbuzz, primes,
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

Honest limits: host builtins (`readfile`/`writefile`/`argv`) fail in
a defined way in the browser, like bare metal. A step limit stops
bench-scale loops (200 000 rounds is native-compiler territory).

## Files

- `index.html` — the whole IDE, one file (generated; edit the sources)
- `tok-engine.js` — lexer, parser, checker, interpreter, codegen
- `template.html` — page shell; `build.py` inlines engine + examples
  (from a sibling `../tok-lang` checkout) into `index.html`
- `test-engine.js` — `node test-engine.js` (36 checks: examples match
  `tokc.py` output exactly, traps, `!io`/type errors, assembly for
  both targets opt/no-opt)

MIT licence — see [LICENSE](LICENSE).
