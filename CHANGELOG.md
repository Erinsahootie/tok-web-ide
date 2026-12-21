# Changelog — tok-web-ide

Family versioning: semver by stage/round (patch = small
bugfixes, minor = bigger features, major = breaking), family
version recorded in `VERSION`. Full family changelog:
tok-lang `CHANGELOG.md`.

## 0.3.1 — 2026-12-21

- Bright & Cool restyle (Erin, 2026-12-21): Vibrant Blue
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
