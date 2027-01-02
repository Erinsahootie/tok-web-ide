// Tok AI assistant client for the web IDE: provider requests, streaming
// parsers, code extraction, plain-word errors. Pure helpers + one chat()
// that takes an injectable fetch, so test-ai.js can mock everything.
// No keys live here; settings come from the page (localStorage only).
'use strict';
const TokAI = (() => {

// Condensed from tok-lang/book/Tok-for-AI.md (the implemented subset).
const SYSTEM_PROMPT = [
'You are the AI assistant inside the Tok web IDE. Tok is a one-file systems',
'language for an AI author: few tokens, one way to do each thing, no implicit',
'conversions, no undefined behaviour, effects in signatures. Generate ONLY',
'the implemented subset below; when unsure, prefer the simplest form.',
'',
'Types: i64 i32 u8 bool, slices []T (T = i64/i32/u8/bool, never nested),',
'void by omission (never write -> void). No type annotation on declarations:',
'x := expr infers. String literals are []u8, not NUL-terminated, read-only',
'(never write through them; copy into alloc(u8,n) to mutate). Char literal',
"'a' is u8; print('a') prints 97. Comments // only. No statement terminators",
'needed; ; accepted and ignored. Keywords: fn ret if else for in break',
'continue true false extern.',
'',
'DO NOT EMIT (not implemented): floats, ptr, structs, enums, match, error',
'values, shifts << >>, bitwise & | ^ ~, nested slices, modules/imports,',
'named arenas/defer/free, string interpolation, effects other than !io,',
'++/--, ternary, macros, classes, exceptions, GC, borrow checker, goto,',
'format strings, closures/function values, methods/member access (.),',
'const, stdin. Workarounds: shifts/bitwise via * / % by powers of two;',
'structs via parallel arrays; nested data via flat slice + index math;',
'optional/error via sentinel + bool; string building via arena buffer.',
'',
'No implicit conversions: binary operands, assignment, ret, arguments and',
'array elements must match types exactly. Only an untyped integer literal',
'adapts, if it fits (u8 0..255, i32, i64 ranges; keep literals in range).',
'Convert explicitly: i64(x) i32(x) u8(x) (integers only, narrowing wraps).',
'Literal with no typed context defaults to i64. Index must be i64.',
'',
'Statements: x := e (declare) | x = e | x += e -= *= (also xs[i] += e) |',
'if cond { } else if cond { } else { } (braces required, cond bool) |',
'for i in lo..hi { } (i64, hi exclusive, ascending only, bounds once) |',
'for x in xs { } (element copy) | for cond { } (while) | break | continue |',
'ret e | ret; | call as statement. Shadowing in inner block ok, same scope',
'no. Assignment to undeclared name is an error. No downward ranges.',
'',
'Functions: fn name(a:i64, xs:[]u8) -> i64 !io { } — !io after return type.',
'!io is required by print/eprint/readfile/writefile/nargs/arg/exit and by',
'calling any !io function; it propagates up the whole chain to main.',
'Declare !io only where needed. Non-void functions must ret on every path',
'the checker can see (add explicit ret after exit()). Exact arity, no',
'overloading. Argument budget: 6 registers total (scalar 1, slice 2) for',
'portability. ret f(args) is a tail call when optimised. Exactly one main,',
'no parameters, returns void/i64/i32. Globals: name := expr at top level,',
'initialised in order before main, mutable everywhere; parameters may not',
'reuse a global name.',
'',
'Builtins: print(x)/eprint(x) !io (i64/i32/u8/bool/[]u8, no newline or',
'spaces added — print pieces and "\\n" yourself); len(xs) -> i64;',
'alloc(T,n) -> []T from one 64 MiB bump arena, never freed, zero-filled;',
'arena_mark() -> i64 / arena_reset(mark) rewind it (mark, allocate, copy',
'out what you keep, reset — allocating in a loop without reset exhausts);',
'sub(xs,lo,hi) bounds-checked aliasing view; readfile(path) -> []u8 !io',
'(empty slice on any failure, incl. empty file); writefile(path,data) ->',
'bool !io; nargs() -> i64 !io (includes program name); arg(n) -> []u8 !io',
'(empty if out of range); exit(code) !io. extern fn name(...) -> i32 !io',
'is implemented for C interop (no body, scalar/void return, slice params',
'cross as ptr+len, pointers are i64 via addr(xs)); avoid it unless asked.',
'In this web IDE host builtins (readfile/writefile/nargs/arg) fail in a',
'defined way like bare metal, so prefer print-only programs unless asked.',
'',
'Semantics: + - * and unary - wrap modulo 2^n (defined). / truncates',
'toward zero, % takes dividend sign. && || short-circuit, bool operands.',
'Comparisons do not chain. Indexing bounds-checked (negative traps too):',
'traps print "trap: division by zero" / "trap: index out of bounds" /',
'"trap: arena exhausted" and exit 1, no recovery. Guard denominators.',
'Never emit i64-min / -1 (SIGFPE on x86-64). Slice assignment aliases',
'elements; no slice == (length check + byte loop). Array literal [1,2,3]',
'allocates in the arena, type from first element; [] is an error, use',
'alloc(T,0). Write hot loops as for i in 0..len(xs) for bounds-check',
'elimination; do not reassign xs inside. Adjacency trap: ret alone on a',
'line followed by an expression returns it; a line starting with - [ (',
'continues the previous expression — use ; when in doubt.',
'',
'Quirks to write around: x := u8(200) loses its wrap under optimisation',
'(derive narrow values from a parameter/index/alloc element, re-wrap at',
'use, or just use i64 with % 256); compound literals are not range-checked',
'(x + 300 for x:u8) — keep every literal in range; global initialisers',
'calling tiny pure helpers that read globals can crash the compiler —',
'inline the expression.',
'',
'Idioms: parallel arrays replace structs; (offset,len) into a byte pool',
'replaces string tables; flat slice + computed index replaces 2-D arrays;',
'growable buffer = alloc + live length + geometric growth + sub(buf,0,n);',
'sort in place with the short-circuit guard for j >= 0 && xs[j] > v;',
'parse bytes with range tests and i64(c - \'0\'); sentinel -1 for errors.',
'',
'Style: terse, one statement per line, short local names (xs, n, buf, i),',
'descriptive function/global names, early ret, for x in xs when the index',
'is unused, print pieces in order. Comments only for invariants.',
'',
'Example:',
'fn sum(xs:[]i64) -> i64 {',
'  s := 0',
'  for x in xs { s += x }',
'  ret s',
'}',
'fn main() !io {',
'  print(sum([10, 20, 12]))',
'  print("\\n")',
'}',
'',
'Checklist before answering with code: one main; only subset types;',
'same-type operands or bare in-range literal; explicit conversions;',
'!io propagated; <=6 argument registers; ret on all paths; denominators',
'non-zero; arena budget sane; no writing string literals.',
'Answer plainly and briefly. When asked for code, give one complete,',
'runnable program in a single ```tok fenced block unless a snippet or',
'function is explicitly requested.',
].join('\n');

const PROVIDERS = {
  anthropic: { label: 'Anthropic Claude', needsKey: true,
    model: 'claude-sonnet-4-5', endpoint: 'https://api.anthropic.com/v1/messages' },
  openai: { label: 'OpenAI-compatible', needsKey: true,
    model: 'gpt-4o-mini', endpoint: 'https://api.openai.com/v1' },
  gemini: { label: 'Google Gemini', needsKey: true,
    model: 'gemini-2.5-flash',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta' },
  deepseek: { label: 'DeepSeek', needsKey: true,
    model: 'deepseek-flash', endpoint: 'https://api.deepseek.com' },
  ollama: { label: 'Ollama (local)', needsKey: false,
    model: 'qwen2.5-coder', endpoint: 'http://localhost:11434' },
};

// Model presets, in the specified order. A preset only
// fills provider + model + endpoint; the model field stays editable
// and the provider may still reject a model your key cannot use
// (edit the field to whatever your account offers). IDs checked
// against provider listings 2026-12-15; DeepSeek's API alias for
// V4.1 Flash is deepseek-flash.
const PRESETS = [
  { label: 'Claude Opus 5.5', provider: 'anthropic',
    model: 'claude-opus-5-5' },
  { label: 'GPT-6.2 Sol', provider: 'openai', model: 'gpt-6.2-sol' },
  { label: 'Claude Fable 5.2', provider: 'anthropic',
    model: 'claude-fable-5-2' },
  { label: 'Gemini 4 Neon', provider: 'gemini',
    model: 'gemini-4-neon' },
  { label: 'DeepSeek V4.1 Flash', provider: 'deepseek',
    model: 'deepseek-flash' },
];

// Preset (object or exact label) -> settings to fill the form with,
// or null. Never carries a key: the caller keeps the saved key for
// that provider.
function applyPreset(preset) {
  const p = typeof preset === 'string'
    ? PRESETS.find(x => x.label === preset) : preset;
  if (!p || !PROVIDERS[p.provider]) return null;
  return { provider: p.provider, model: p.model,
           endpoint: PROVIDERS[p.provider].endpoint };
}

// Normalise AI settings, filling provider defaults for missing fields.
function normalizeSettings(s) {
  s = s || {};
  const provider = PROVIDERS[s.provider] ? s.provider : 'anthropic';
  const d = PROVIDERS[provider];
  let endpoint = String(s.endpoint || '').trim() || d.endpoint;
  endpoint = endpoint.replace(/\/+$/, '');
  return {
    provider,
    model: String(s.model || '').trim() || d.model,
    endpoint,
    apiKey: String(s.apiKey || '').trim(),
  };
}

// Validation errors for AI settings; empty list means ready to use.
function validateSettings(s) {
  const n = normalizeSettings(s), errs = [];
  if (!n.model) errs.push('Pick a model name.');
  if (!/^https?:\/\//.test(n.endpoint)) errs.push('Endpoint must start with http:// or https://.');
  if (PROVIDERS[n.provider].needsKey && !n.apiKey)
    errs.push('Add your API key for ' + PROVIDERS[n.provider].label +
      ', or switch to Ollama to run a model on this computer.');
  return errs;
}
// Whether AI settings are complete enough to send a request.
function isConfigured(s) { return validateSettings(s).length === 0; }

// Join a provider base URL and path suffix without double slashes.
function joinUrl(base, suffix) {
  if (base.endsWith(suffix)) return base;
  return base + suffix;
}

// messages: [{role:'user'|'assistant', content}] — system is added here.
function buildRequest(settings, messages, opts) {
  opts = opts || {};
  const s = normalizeSettings(settings);
  const system = opts.system != null ? opts.system : SYSTEM_PROMPT;
  const stream = !!opts.stream;
  const msgs = (messages || []).filter(m => m && m.content != null)
    .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user',
                 content: String(m.content) }));
  if (s.provider === 'anthropic') {
    return {
      url: s.endpoint, method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': s.apiKey,
        'anthropic-version': '2023-06-01',
        // Required for calling the Messages API directly from a browser.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: { model: s.model, max_tokens: opts.maxTokens || 4096,
              system, messages: msgs, stream },
    };
  }
  if (s.provider === 'openai' || s.provider === 'deepseek') {
    // DeepSeek speaks the OpenAI chat-completions shape.
    return {
      url: joinUrl(s.endpoint, '/chat/completions'), method: 'POST',
      headers: { 'content-type': 'application/json',
                 'authorization': 'Bearer ' + s.apiKey },
      body: { model: s.model,
              messages: [{ role: 'system', content: system }].concat(msgs),
              stream },
    };
  }
  if (s.provider === 'gemini') {
    // Endpoint is the API base; model + method go in the path.
    // A full ...:generateContent URL is used verbatim. The key
    // travels in the x-goog-api-key header, never in the URL.
    const model = s.model.replace(/^models\//, '');
    let url;
    if (/:(stream)?generateContent/.test(s.endpoint)) {
      url = s.endpoint;
      if (stream && !/[?&]alt=sse/.test(url))
        url += (url.includes('?') ? '&' : '?') + 'alt=sse';
    } else {
      url = s.endpoint + '/models/' + encodeURIComponent(model) +
        (stream ? ':streamGenerateContent?alt=sse' : ':generateContent');
    }
    return {
      url, method: 'POST',
      headers: { 'content-type': 'application/json',
                 'x-goog-api-key': s.apiKey },
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: msgs.map(m => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        generationConfig: { maxOutputTokens: opts.maxTokens || 4096 },
      },
    };
  }
  return { // ollama
    url: joinUrl(s.endpoint, '/api/chat'), method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: { model: s.model,
            messages: [{ role: 'system', content: system }].concat(msgs),
            stream },
  };
}

// Extract a human-readable message from a provider error payload.
function providerMessage(data) {
  if (!data || typeof data !== 'object') return '';
  const e = data.error;
  if (typeof e === 'string') return e;
  if (e && e.message) return String(e.message);
  if (data.message && typeof data.message === 'string') return data.message;
  return '';
}

// Gemini candidates[0].content.parts[] text, skipping thought parts.
function geminiText(data) {
  const c = data && data.candidates && data.candidates[0];
  const parts = (c && c.content && c.content.parts) || [];
  return parts.filter(p => p && p.text && !p.thought)
    .map(p => p.text).join('');
}

// Extract reply text from a provider's non-streaming response JSON.
function parseResponse(provider, data) {
  const msg = providerMessage(data);
  if (msg && !(data && (data.content || data.choices || data.candidates ||
      (data.message && typeof data.message === 'object'))))
    throw new Error(mapError(provider, 0, msg));
  let text = '';
  if (provider === 'gemini') {
    text = geminiText(data);
    if (!text) {
      const fb = data && data.promptFeedback;
      const c = data && data.candidates && data.candidates[0];
      if (fb && fb.blockReason)
        throw new Error('Google Gemini blocked that prompt (' +
          fb.blockReason + '). Reword it and try again.');
      if (c && c.finishReason && c.finishReason !== 'STOP')
        throw new Error('Google Gemini stopped early (' + c.finishReason +
          ') with no usable reply. Try again, or shorten the code sent.');
    }
  } else
  if (provider === 'anthropic') {
    const blocks = (data && data.content) || [];
    text = blocks.filter(b => b && b.type === 'text')
      .map(b => b.text || '').join('');
  } else if (provider === 'openai' || provider === 'deepseek') {
    const c = data && data.choices && data.choices[0];
    text = (c && c.message && c.message.content) || '';
  } else {
    text = (data && data.message && data.message.content) || '';
  }
  if (!text) throw new Error('The AI replied with nothing usable. ' +
    'Check the model name, or try again.');
  return text;
}

// One stream line -> text delta ('' for keep-alives / other events).
function parseStreamChunk(provider, line) {
  line = String(line || '').trim();
  if (!line) return '';
  if (line.startsWith('event:')) return '';
  if (line.startsWith('data:')) line = line.slice(5).trim();
  if (!line || line === '[DONE]') return '';
  let data;
  try { data = JSON.parse(line); } catch (e) { return ''; }
  if (data && data.type === 'error')
    throw new Error(mapError(provider, 0, providerMessage(data) || 'stream error'));
  const msg = providerMessage(data);
  if (msg && (provider === 'ollama' || provider === 'gemini') &&
      !(data.message && data.message.content) && !geminiText(data))
    throw new Error(mapError(provider, 0, msg));
  if (provider === 'gemini') return geminiText(data);
  if (provider === 'anthropic') {
    if (data.type === 'content_block_delta' && data.delta &&
        data.delta.type === 'text_delta') return data.delta.text || '';
    return '';
  }
  if (provider === 'openai' || provider === 'deepseek') {
    const c = data.choices && data.choices[0];
    return (c && c.delta && c.delta.content) || '';
  }
  return (data.message && data.message.content) || '';
}

// Stateful: feed raw chunks (may split lines anywhere), get text deltas.
function createStreamParser(provider) {
  let buf = '';
  return {
    push(chunk) {
      buf += String(chunk || '');
      let out = '', i;
      while ((i = buf.indexOf('\n')) >= 0) {
        out += parseStreamChunk(provider, buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
      return out;
    },
    flush() { const rest = buf; buf = ''; return parseStreamChunk(provider, rest); },
  };
}

// Map a provider HTTP failure to a user-facing error message.
function mapError(provider, status, detail, settings) {
  const s = settings ? normalizeSettings(settings) : null;
  const name = PROVIDERS[provider] ? PROVIDERS[provider].label : 'the AI provider';
  const extra = detail ? ' (' + String(detail).slice(0, 200) + ')' : '';
  // Gemini reports a bad key as HTTP 400 API_KEY_INVALID, not 401.
  if (provider === 'gemini' &&
      /api key not valid|API_KEY_INVALID/i.test(String(detail || '')))
    return 'That API key was rejected by Google Gemini. Check the key ' +
      'in AI settings — it must be a Gemini API key from Google AI ' +
      'Studio, with no spaces.' + extra;
  if (status === 401 || status === 403)
    return 'That API key was rejected by ' + name + '. Check the key in AI ' +
      'settings — no spaces, and it must belong to that provider.' + extra;
  if (status === 429)
    return name + ' says rate limit / quota reached. Wait a bit, check your ' +
      'plan or billing, or pick a smaller model.' + extra;
  if (status === 404)
    return 'Not found at ' + name + ' — usually a wrong model name or ' +
      'endpoint. Check both in AI settings.' + extra;
  if (status === 400)
    return name + ' rejected the request as invalid — often a model name ' +
      'that does not exist for your key.' + extra;
  if (status >= 500)
    return name + ' had a server error. Try again in a moment.' + extra;
  if (status) return name + ' returned HTTP ' + status + '.' + extra;
  // No status: network-level failure (fetch threw) or a bare provider message.
  if (detail && !/failed to fetch|network|load failed/i.test(String(detail)))
    return name + ': ' + String(detail).slice(0, 300);
  if (provider === 'ollama') {
    const at = s ? s.endpoint : PROVIDERS.ollama.endpoint;
    return 'Could not reach Ollama at ' + at + '. Is it running? Start it ' +
      'with "ollama serve" and pull the model ("ollama pull ' +
      (s ? s.model : PROVIDERS.ollama.model) + '"). If this page is served ' +
      'from a website (not opened as a file / localhost), Ollama also needs ' +
      'OLLAMA_ORIGINS set to allow this origin, then a restart.';
  }
  return 'Could not reach ' + name + ' from the browser. Check your ' +
    'connection and the endpoint; some OpenAI-compatible endpoints block ' +
    'browser calls (CORS) — Anthropic, OpenAI and Google Gemini allow ' +
    'them, many proxies do not. Nothing was sent anywhere else.';
}

// First ```tok block, else first fenced block, else bare Tok-looking text.
function extractCode(text) {
  const t = String(text || '');
  const fences = [];
  const re = /```([A-Za-z0-9_-]*)[ \t]*\n([\s\S]*?)(?:```|$)/g;
  let m;
  while ((m = re.exec(t)) !== null) fences.push({ lang: m[1].toLowerCase(), code: m[2] });
  const pick = fences.find(f => f.lang === 'tok') || fences[0];
  if (pick && pick.code.trim()) return pick.code.replace(/\n+$/, '') + '\n';
  const bare = t.trim();
  if (/(^|\n)\s*fn\s+\w+\s*\(/.test(bare) || /(^|\n)\s*\w+\s*:=/.test(bare))
    return bare + '\n';
  return null;
}

// ---- prompt builders (each returns a messages array) ----
const fence = (lang, body) => '```' + lang + '\n' + body + '\n```';
// Build the chat prompt messages for a question about the current code.
function askPrompt(question, code) {
  let c = String(question || '');
  if (code) c += '\n\nCurrent file:\n' + fence('tok', code);
  return [{ role: 'user', content: c }];
}
// Build the prompt messages for generating a Tok program from a description.
function generatePrompt(description, currentCode) {
  let c = 'Write Tok code for this:\n' + String(description || '') +
    '\n\nReply with one complete, runnable Tok program in a single ```tok ' +
    'block, and at most two short sentences before it. It must compile ' +
    'first try under the subset rules.';
  if (currentCode && currentCode.trim())
    c += '\n\nFor context, the current file is:\n' + fence('tok', currentCode);
  return [{ role: 'user', content: c }];
}
// Build the prompt messages for explaining code or a selection.
function explainPrompt(code, isSelection) {
  return [{ role: 'user', content:
    'Explain this Tok ' + (isSelection ? 'selection' : 'program') +
    ' plainly: what it does, how it flows, any traps or quirks to watch. ' +
    'Short paragraphs, no code rewrite unless a line is wrong.\n\n' +
    fence('tok', code) }];
}
// Build the prompt messages for fixing a failed run from its error output.
function fixPrompt(code, error) {
  return [{ role: 'user', content:
    'This Tok program failed in the web IDE with:\n' + String(error || '') +
    '\n\nFix it. Reply with the complete corrected program in a single ' +
    '```tok block (the whole file, not a patch), then one or two sentences ' +
    'saying what was wrong. Keep the program\'s intent and style.\n\n' +
    fence('tok', code) }];
}
// Build the prompt messages for explaining the generated assembly.
function explainAsmPrompt(code, asm, target) {
  const clipped = String(asm || '').slice(0, 12000);
  return [{ role: 'user', content:
    'Explain this ' + (target || '') + ' assembly generated from the Tok ' +
    'program below: how functions, locals, slices and print map to it, ' +
    'and anything the optimiser did. Plain words, refer to the ' +
    '"# tok line" annotations.\n\nTok:\n' + fence('tok', code) +
    '\n\nAssembly:\n' + fence('asm', clipped) }];
}

// ---- editor helpers (pure; the page applies them undoably) ----
function applyInsert(current, insertion, start, end) {
  current = String(current); insertion = String(insertion);
  start = Math.max(0, Math.min(start == null ? current.length : start, current.length));
  end = Math.max(start, Math.min(end == null ? start : end, current.length));
  let text = insertion;
  if (start > 0 && current[start - 1] !== '\n' && !text.startsWith('\n'))
    text = '\n' + text;
  if (end < current.length && current[end] !== '\n' && !text.endsWith('\n'))
    text += '\n';
  return { text: current.slice(0, start) + text + current.slice(end),
           insertStart: start, insertEnd: start + text.length,
           inserted: text, cursor: start + text.length };
}
// Describe replacing the whole editor contents with proposed code.
function applyReplaceAll(current, code) {
  let text = String(code);
  if (!text.endsWith('\n')) text += '\n';
  return { text, insertStart: 0, insertEnd: text.length, inserted: text,
           cursor: text.length };
}

// Simple LCS line diff for the fix preview. Caps work on huge files.
function diffLines(oldText, newText) {
  const a = String(oldText).split('\n'), b = String(newText).split('\n');
  if (a.length * b.length > 400000) {
    return a.map(t => ({ type: 'del', text: t }))
      .concat(b.map(t => ({ type: 'add', text: t })));
  }
  const dp = Array.from({ length: a.length + 1 },
    () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ type: 'same', text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ type: 'del', text: a[i] }); i++; }
    else { out.push({ type: 'add', text: b[j] }); j++; }
  }
  while (i < a.length) out.push({ type: 'del', text: a[i++] });
  while (j < b.length) out.push({ type: 'add', text: b[j++] });
  return out;
}

// chat(settings, messages, {fetchImpl, onDelta, signal, system, maxTokens})
// Streams when onDelta is given and the response body is readable; falls
// back to a plain JSON parse otherwise. Resolves with the full text.
async function chat(settings, messages, opts) {
  opts = opts || {};
  const s = normalizeSettings(settings);
  const errs = validateSettings(s);
  if (errs.length) throw new Error(errs[0]);
  const doFetch = opts.fetchImpl ||
    (typeof fetch !== 'undefined' ? fetch : null);
  if (!doFetch) throw new Error('This browser has no fetch; AI is unavailable.');
  const wantStream = !!opts.onDelta;
  const req = buildRequest(s, messages,
    { stream: wantStream, system: opts.system, maxTokens: opts.maxTokens });
  let res;
  try {
    res = await doFetch(req.url, {
      method: req.method, headers: req.headers,
      body: JSON.stringify(req.body), signal: opts.signal,
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('Stopped.');
    throw new Error(mapError(s.provider, 0, e && e.message, s));
  }
  if (!res.ok) {
    let detail = '';
    try {
      const t = await res.text();
      try { detail = providerMessage(JSON.parse(t)) || t; }
      catch (e2) { detail = t; }
    } catch (e) { /* keep empty */ }
    throw new Error(mapError(s.provider, res.status, detail, s));
  }
  if (wantStream && res.body && typeof res.body.getReader === 'function') {
    const parser = createStreamParser(s.provider);
    const reader = res.body.getReader();
    const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
    let full = '';
    for (;;) {
      let chunk;
      try { chunk = await reader.read(); }
      catch (e) {
        if (e && e.name === 'AbortError') throw new Error('Stopped.');
        throw new Error(mapError(s.provider, 0, e && e.message, s));
      }
      if (chunk.done) break;
      const text = typeof chunk.value === 'string' ? chunk.value
        : decoder ? decoder.decode(chunk.value, { stream: true }) : '';
      const delta = parser.push(text);
      if (delta) { full += delta; opts.onDelta(delta, full); }
    }
    const tail = parser.flush();
    if (tail) { full += tail; opts.onDelta(tail, full); }
    if (!full) throw new Error('The AI replied with nothing usable. ' +
      'Check the model name, or try again.');
    return full;
  }
  // Non-streaming, or a provider that ignored stream:true and sent JSON.
  const raw = await res.text();
  let data = null;
  try { data = JSON.parse(raw); } catch (e) { /* maybe stream lines */ }
  if (data) {
    const text = parseResponse(s.provider, data);
    if (opts.onDelta) opts.onDelta(text, text);
    return text;
  }
  const parser = createStreamParser(s.provider);
  const text = parser.push(raw) + parser.flush();
  if (!text) throw new Error(mapError(s.provider, 0, raw.slice(0, 200), s));
  if (opts.onDelta) opts.onDelta(text, text);
  return text;
}

return { SYSTEM_PROMPT, PROVIDERS, PRESETS, applyPreset,
  normalizeSettings, validateSettings,
  isConfigured, buildRequest, parseResponse, parseStreamChunk,
  createStreamParser, mapError, extractCode, askPrompt, generatePrompt,
  explainPrompt, fixPrompt, explainAsmPrompt, applyInsert, applyReplaceAll,
  diffLines, chat };
})();
if (typeof module !== 'undefined') module.exports = TokAI;
