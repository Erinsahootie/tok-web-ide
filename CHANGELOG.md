# Changelog — tok-web-ide

Family versioning: semver by stage/round (patch = fixes,
minor = feature stage, major = breaking), one version across
the whole Tok family, recorded in `VERSION`. Full family
changelog: tok-lang `CHANGELOG.md`.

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
