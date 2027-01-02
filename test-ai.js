// Tests for tok-ai.js with a mock fetch — no real key, no network.
// Run: node test-ai.js
'use strict';
const TokAI = require('./tok-ai.js');
let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; } else { failed++; console.log('FAIL', name); }
}
function eq(a, b, name) { ok(a === b, name + ' — got ' + JSON.stringify(a)); }

const A = { provider: 'anthropic', apiKey: 'sk-ant-test' };
const O = { provider: 'openai', apiKey: 'sk-test' };
const L = { provider: 'ollama' };
const G = { provider: 'gemini', apiKey: 'AIza-test' };
const msgs = [{ role: 'user', content: 'hi' }];

// settings / defaults
eq(TokAI.normalizeSettings({}).provider, 'anthropic', 'default provider');
eq(TokAI.normalizeSettings(L).endpoint, 'http://localhost:11434', 'ollama default endpoint');
eq(TokAI.normalizeSettings({ provider: 'bogus' }).provider, 'anthropic', 'bogus provider falls back');
eq(TokAI.normalizeSettings({ provider: 'openai', endpoint: 'https://x.test/v1/' }).endpoint,
   'https://x.test/v1', 'trailing slash trimmed');
ok(TokAI.isConfigured(A), 'anthropic with key configured');
ok(!TokAI.isConfigured({ provider: 'anthropic' }), 'anthropic without key not configured');
ok(TokAI.isConfigured(L), 'ollama needs no key');
ok(TokAI.isConfigured(G), 'gemini with key configured');
ok(!TokAI.isConfigured({ provider: 'gemini' }), 'gemini without key not configured');
eq(TokAI.normalizeSettings(G).model, 'gemini-2.5-flash', 'gemini default model');
eq(TokAI.normalizeSettings(G).endpoint,
   'https://generativelanguage.googleapis.com/v1beta', 'gemini default endpoint');
ok(TokAI.validateSettings({ provider: 'openai', endpoint: 'ftp://x', apiKey: 'k' })
   .some(e => /http/.test(e)), 'bad endpoint flagged');

// presets: the five specified presets, order and labels, standard API IDs
eq(TokAI.PRESETS.map(p => p.label).join('|'),
   'Claude Opus 5.5|GPT-6.2 Sol|Claude Fable 5.2|Gemini 4 Neon|' +
   'DeepSeek V4.1 Flash', 'preset labels in order');
const wantPresets = [
  ['anthropic', 'claude-opus-5-5', 'https://api.anthropic.com/v1/messages'],
  ['openai', 'gpt-6.2-sol', 'https://api.openai.com/v1'],
  ['anthropic', 'claude-fable-5-2', 'https://api.anthropic.com/v1/messages'],
  ['gemini', 'gemini-4-neon',
   'https://generativelanguage.googleapis.com/v1beta'],
  ['deepseek', 'deepseek-flash', 'https://api.deepseek.com'],
];
TokAI.PRESETS.forEach((p, i) => {
  const f = TokAI.applyPreset(p.label);
  eq(f.provider, wantPresets[i][0], 'preset ' + p.label + ' provider');
  eq(f.model, wantPresets[i][1], 'preset ' + p.label + ' model id');
  eq(f.endpoint, wantPresets[i][2], 'preset ' + p.label + ' endpoint');
  ok(!('apiKey' in f), 'preset ' + p.label + ' carries no key');
});
eq(TokAI.applyPreset('Nope'), null, 'unknown preset is null');
eq(TokAI.applyPreset(TokAI.PRESETS[3]).model, 'gemini-4-neon',
   'applyPreset takes the object too');
// preset-filled settings build the right request per provider
let pr = TokAI.buildRequest(Object.assign(TokAI.applyPreset('Gemini 4 Neon'),
  { apiKey: 'AIza-test' }), msgs, {});
ok(pr.url.endsWith('/models/gemini-4-neon:generateContent'),
   'neon preset request url');
pr = TokAI.buildRequest(Object.assign(TokAI.applyPreset('Claude Opus 5.5'),
  { apiKey: 'sk-ant-test' }), msgs, {});
eq(pr.body.model, 'claude-opus-5-5', 'opus preset request model');

// deepseek provider (OpenAI-compatible shape)
const D = { provider: 'deepseek', apiKey: 'sk-ds-test' };
ok(TokAI.isConfigured(D), 'deepseek with key configured');
ok(!TokAI.isConfigured({ provider: 'deepseek' }),
   'deepseek without key not configured');
eq(TokAI.normalizeSettings(D).model, 'deepseek-flash',
   'deepseek default model');
pr = TokAI.buildRequest(D, msgs, { stream: true });
eq(pr.url, 'https://api.deepseek.com/chat/completions', 'deepseek url');
eq(pr.headers.authorization, 'Bearer ' + 'sk-ds-test', 'deepseek auth header');
eq(pr.body.model, 'deepseek-flash', 'deepseek request model');
eq(pr.body.messages[0].role, 'system', 'deepseek system first');
ok(!pr.url.includes('sk-ds-test') &&
   !JSON.stringify(pr.body).includes('sk-ds-test'),
   'deepseek key header only');
eq(TokAI.parseResponse('deepseek',
  { choices: [{ message: { content: 'ds hi' } }] }), 'ds hi',
  'deepseek parseResponse');
eq(TokAI.parseStreamChunk('deepseek',
  'data: {"choices":[{"delta":{"content":"yo"}}]}'), 'yo',
  'deepseek stream chunk');
ok(/key was rejected by DeepSeek/.test(TokAI.mapError('deepseek', 401, '')),
   'deepseek 401 plain');
ok(/wrong model name/.test(TokAI.mapError('deepseek', 404, 'no model')),
   'deepseek 404 model plain');

// system prompt carries the subset rules
for (const s of ['!io', 'DO NOT EMIT', 'alloc(T,n)', '6 registers',
                 'no implicit', 'fn main() !io', 'arena'])
  ok(TokAI.SYSTEM_PROMPT.includes(s), 'system prompt mentions ' + s);
ok(TokAI.SYSTEM_PROMPT.length < 8000, 'system prompt condensed (' +
   TokAI.SYSTEM_PROMPT.length + ' chars)');

// buildRequest: anthropic
let r = TokAI.buildRequest(A, msgs, { stream: true });
eq(r.url, 'https://api.anthropic.com/v1/messages', 'anthropic url');
eq(r.headers['x-api-key'], 'sk-ant-test', 'anthropic key header');
eq(r.headers['anthropic-dangerous-direct-browser-access'], 'true', 'anthropic browser header');
eq(r.headers['anthropic-version'], '2023-06-01', 'anthropic version header');
eq(r.body.system, TokAI.SYSTEM_PROMPT, 'anthropic system separate');
eq(r.body.messages[0].content, 'hi', 'anthropic message');
eq(r.body.stream, true, 'anthropic stream flag');
ok(r.body.max_tokens > 0, 'anthropic max_tokens');
ok(!JSON.stringify(r.body).includes('sk-ant-test'), 'key not in anthropic body');

// buildRequest: openai-compatible
r = TokAI.buildRequest(O, msgs, {});
eq(r.url, 'https://api.openai.com/v1/chat/completions', 'openai url joined');
eq(r.headers.authorization, 'Bearer sk-test', 'openai auth header');
eq(r.body.messages[0].role, 'system', 'openai system first');
eq(r.body.messages[1].content, 'hi', 'openai user message');
r = TokAI.buildRequest({ provider: 'openai', apiKey: 'k',
  endpoint: 'https://proxy.test/v1/chat/completions' }, msgs, {});
eq(r.url, 'https://proxy.test/v1/chat/completions', 'openai full url not doubled');
r = TokAI.buildRequest({ provider: 'openai', apiKey: 'k', model: 'my-model' }, msgs, {});
eq(r.body.model, 'my-model', 'openai custom model');

// buildRequest: ollama
r = TokAI.buildRequest(L, msgs, { stream: true });
eq(r.url, 'http://localhost:11434/api/chat', 'ollama url');
ok(!('authorization' in r.headers) && !('x-api-key' in r.headers), 'ollama no key header');
eq(r.body.messages[0].role, 'system', 'ollama system first');
r = TokAI.buildRequest({ provider: 'ollama', endpoint: 'http://box:9999' }, msgs, {});
eq(r.url, 'http://box:9999/api/chat', 'ollama custom endpoint');

// buildRequest: gemini
r = TokAI.buildRequest(G, [{ role: 'user', content: 'hi' },
  { role: 'assistant', content: 'yo' },
  { role: 'user', content: 'again' }], { stream: true });
eq(r.url, 'https://generativelanguage.googleapis.com/v1beta/models/' +
   'gemini-2.5-flash:streamGenerateContent?alt=sse', 'gemini stream url');
eq(r.headers['x-goog-api-key'], 'AIza-test', 'gemini key header');
ok(!r.url.includes('AIza-test') && !JSON.stringify(r.body).includes('AIza-test'),
   'gemini key not in url or body');
eq(r.body.systemInstruction.parts[0].text, TokAI.SYSTEM_PROMPT,
   'gemini systemInstruction');
eq(r.body.contents.map(c => c.role).join(','), 'user,model,user',
   'gemini roles user/model');
eq(r.body.contents[1].parts[0].text, 'yo', 'gemini parts text');
ok(r.body.generationConfig.maxOutputTokens > 0, 'gemini maxOutputTokens');
r = TokAI.buildRequest({ provider: 'gemini', apiKey: 'k',
  model: 'models/gemini-2.5-pro' }, msgs, {});
eq(r.url, 'https://generativelanguage.googleapis.com/v1beta/models/' +
   'gemini-2.5-pro:generateContent', 'gemini non-stream url, models/ stripped');
r = TokAI.buildRequest({ provider: 'gemini', apiKey: 'k',
  endpoint: 'https://proxy.test/v1beta/models/x:generateContent' },
  msgs, { stream: true });
eq(r.url, 'https://proxy.test/v1beta/models/x:generateContent?alt=sse',
   'gemini full endpoint verbatim + alt=sse');

// parseResponse per provider
eq(TokAI.parseResponse('anthropic',
  { content: [{ type: 'text', text: 'a' }, { type: 'tool_use' }, { type: 'text', text: 'b' }] }),
  'ab', 'anthropic text blocks joined');
eq(TokAI.parseResponse('openai', { choices: [{ message: { content: 'hey' } }] }),
   'hey', 'openai content');
eq(TokAI.parseResponse('ollama', { message: { content: 'yo' } }), 'yo', 'ollama content');
eq(TokAI.parseResponse('gemini', { candidates: [{ content: { role: 'model',
  parts: [{ text: 'thinking', thought: true }, { text: 'he' },
          { text: 'llo' }] }, finishReason: 'STOP' }] }),
   'hello', 'gemini parts joined, thought skipped');
let gThrew = '';
try { TokAI.parseResponse('gemini',
  { promptFeedback: { blockReason: 'SAFETY' } }); }
catch (e) { gThrew = e.message; }
ok(/blocked that prompt/.test(gThrew), 'gemini blockReason plain');
gThrew = '';
try { TokAI.parseResponse('gemini', { candidates: [{ content: { parts: [] },
  finishReason: 'MAX_TOKENS' }] }); }
catch (e) { gThrew = e.message; }
ok(/stopped early/.test(gThrew), 'gemini finishReason plain');
for (const [p, d] of [['anthropic', { content: [] }], ['openai', { choices: [] }],
                      ['ollama', { message: {} }],
                      ['gemini', { candidates: [] }]]) {
  let threw = false;
  try { TokAI.parseResponse(p, d); } catch (e) { threw = /nothing usable/.test(e.message); }
  ok(threw, p + ' empty reply is a plain error');
}
let threw = false;
try { TokAI.parseResponse('ollama', { error: 'model not found' }); }
catch (e) { threw = /model not found/.test(e.message); }
ok(threw, 'ollama error field surfaced');

// stream parsing, incl. chunks split mid-line
let p = TokAI.createStreamParser('anthropic');
let out = p.push('event: message_start\ndata: {"type":"message_start"}\n\nevent: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel');
out += p.push('lo"}}\n\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"!"}}\n');
out += p.flush();
eq(out, 'Hello!', 'anthropic SSE stream, split chunk');
p = TokAI.createStreamParser('openai');
out = p.push('data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: {"choices":[{"delta":{}}]}\n\ndata: [DONE]\n');
eq(out + p.flush(), 'a', 'openai SSE stream with [DONE]');
p = TokAI.createStreamParser('ollama');
out = p.push('{"message":{"content":"x"},"done":false}\n{"message":{"content":"y"},"done":true}\n');
eq(out + p.flush(), 'xy', 'ollama NDJSON stream');
eq(TokAI.parseStreamChunk('anthropic', 'event: ping'), '', 'ping ignored');
p = TokAI.createStreamParser('gemini');
out = p.push('data: {"candidates":[{"content":{"parts":' +
             '[{"text":"Hel"}]}}]}\n\ndata: {"candidates":[{"content":' +
             '{"parts":[{"text":"lo","thought":false}]}}]}\n');
eq(out + p.flush(), 'Hello', 'gemini SSE stream');
threw = false;
try { TokAI.parseStreamChunk('gemini',
  'data: {"error":{"code":429,"message":"quota exceeded","status":"RESOURCE_EXHAUSTED"}}'); }
catch (e) { threw = /quota exceeded/.test(e.message); }
ok(threw, 'gemini stream error throws plain');
threw = false;
try { TokAI.parseStreamChunk('anthropic',
  'data: {"type":"error","error":{"message":"overloaded"}}'); }
catch (e) { threw = /overloaded/.test(e.message); }
ok(threw, 'stream error event throws plain');

// extractCode
eq(TokAI.extractCode('Here:\n```tok\nfn main() !io { print("hi\\n") }\n```\nDone.'),
   'fn main() !io { print("hi\\n") }\n', 'extract tok fence');
eq(TokAI.extractCode('```\nx := 1\n```\n```tok\ny := 2\n```'),
   'y := 2\n', 'prefers tok fence over generic');
eq(TokAI.extractCode('```rust\nfn main() {}\n```'), 'fn main() {}\n', 'generic fence fallback');
eq(TokAI.extractCode('fn main() !io { print(1) }'),
   'fn main() !io { print(1) }\n', 'bare Tok fallback');
eq(TokAI.extractCode('Just some prose, no code.'), null, 'prose gives null');
eq(TokAI.extractCode(''), null, 'empty gives null');

// error mapping, plain words
ok(/key was rejected/.test(TokAI.mapError('anthropic', 401, 'bad key')), '401 -> bad key');
ok(/rate limit/.test(TokAI.mapError('openai', 429, '')), '429 -> rate limit');
ok(/model name or/.test(TokAI.mapError('openai', 404, '')), '404 -> model/endpoint');
ok(/server error/.test(TokAI.mapError('anthropic', 529, '')), '5xx -> server error');
ok(/rejected the request/.test(TokAI.mapError('anthropic', 400, 'bad model')), '400 plain');
const ollamaNet = TokAI.mapError('ollama', 0, 'Failed to fetch', L);
ok(/Could not reach Ollama/.test(ollamaNet) && /ollama serve/.test(ollamaNet) &&
   /OLLAMA_ORIGINS/.test(ollamaNet), 'ollama network error explains serve + CORS');
ok(/CORS/.test(TokAI.mapError('openai', 0, 'Failed to fetch', O)), 'openai network mentions CORS');
ok(/key was rejected by Google Gemini/.test(TokAI.mapError('gemini', 400,
   'API key not valid. Please pass a valid API key.')), 'gemini 400 bad key plain');
ok(/rate limit \/ quota/.test(TokAI.mapError('gemini', 429, 'RESOURCE_EXHAUSTED')),
   'gemini 429 quota plain');
ok(/model name or/.test(TokAI.mapError('gemini', 404,
   'models/nope is not found')), 'gemini 404 model plain');
ok(/Could not reach Google Gemini/.test(
   TokAI.mapError('gemini', 0, 'Failed to fetch', G)), 'gemini network plain');

// prompt builders
ok(TokAI.generatePrompt('primes', '')[0].content.includes('primes') &&
   TokAI.generatePrompt('primes', '')[0].content.includes('```tok'), 'generate prompt');
const fix = TokAI.fixPrompt('fn main() {}', 'line 1: boom')[0].content;
ok(fix.includes('line 1: boom') && fix.includes('fn main() {}') &&
   /complete corrected/.test(fix), 'fix prompt has code + error');
ok(TokAI.explainPrompt('x := 1', true)[0].content.includes('selection'), 'explain selection');
const asmP = TokAI.explainAsmPrompt('fn main() {}', 'mov rax, 1', 'x86-64')[0].content;
ok(asmP.includes('mov rax, 1') && asmP.includes('x86-64'), 'explain asm prompt');
ok(TokAI.askPrompt('why?', 'x := 1')[0].content.includes('x := 1'), 'ask includes file');

// insert / replace helpers
let e = TokAI.applyInsert('a\nb\n', 'X\n', 2, 2);
eq(e.text, 'a\nX\nb\n', 'insert at line start');
e = TokAI.applyInsert('ab', 'X', 1, 1);
eq(e.text, 'a\nX\nb', 'insert mid-line pads newlines');
e = TokAI.applyInsert('hello world', 'tok', 6, 11);
eq(e.text, 'hello \ntok', 'insert replaces selection, pads before');
eq(TokAI.applyReplaceAll('old', 'new').text, 'new\n', 'replace all adds newline');
eq(TokAI.applyReplaceAll('old', 'new\n').text, 'new\n', 'replace all keeps newline');

// diff
const d = TokAI.diffLines('a\nb\nc', 'a\nx\nc\nd');
eq(d.map(l => l.type[0] + l.text).join(','), 'sa,db,ax,sc,ad', 'line diff add/del/same');
eq(TokAI.diffLines('same', 'same').length, 1, 'diff identical');

// chat() with mock fetch: non-streaming
function mockRes({ okRes = true, status = 200, json, text, chunks }) {
  return {
    ok: okRes, status,
    text: async () => (text != null ? text : JSON.stringify(json)),
    body: chunks ? { getReader() {
      let i = 0;
      return { read: async () => i < chunks.length
        ? { done: false, value: new TextEncoder().encode(chunks[i++]) }
        : { done: true } };
    } } : null,
  };
}
(async () => {
  let seen = null;
  const fetchOk = async (url, init) => { seen = { url, init };
    return mockRes({ json: { content: [{ type: 'text', text: 'answer' }] } }); };
  eq(await TokAI.chat(A, msgs, { fetchImpl: fetchOk }), 'answer', 'chat anthropic reply');
  eq(seen.url, 'https://api.anthropic.com/v1/messages', 'chat hit anthropic url');
  eq(JSON.parse(seen.init.body).stream, false, 'no onDelta -> no stream');

  // streaming with deltas
  const deltas = [];
  const fetchStream = async () => mockRes({ chunks: [
    'data: {"choices":[{"delta":{"content":"Hel"}}]}\n',
    'data: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: [DONE]\n'] });
  const full = await TokAI.chat(O, msgs,
    { fetchImpl: fetchStream, onDelta: d => deltas.push(d) });
  eq(full, 'Hello', 'chat streaming full text');
  eq(deltas.join('|'), 'Hel|lo', 'chat streaming deltas in order');

  // gemini streaming chat, key only in header
  const gDeltas = [];
  let gSeen = null;
  const fetchGemini = async (url, init) => { gSeen = { url, init };
    return mockRes({ chunks: [
      'data: {"candidates":[{"content":{"parts":[{"text":"Hel"}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"lo"}]},' +
        '"finishReason":"STOP"}]}\n\n'] }); };
  eq(await TokAI.chat(G, msgs,
    { fetchImpl: fetchGemini, onDelta: d => gDeltas.push(d) }),
     'Hello', 'chat gemini streaming full text');
  eq(gDeltas.join('|'), 'Hel|lo', 'chat gemini deltas in order');
  ok(gSeen.url.endsWith(':streamGenerateContent?alt=sse') &&
     !gSeen.url.includes('AIza-test') &&
     gSeen.init.headers['x-goog-api-key'] === 'AIza-test',
     'chat gemini url + key header only');

  // gemini bad key (400) -> plain words, key never in message
  const fetchGemini400 = async () => mockRes({ okRes: false, status: 400,
    text: JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT',
      message: 'API key not valid. Please pass a valid API key.' } }) });
  let gMsg = '';
  try { await TokAI.chat(G, msgs, { fetchImpl: fetchGemini400 }); }
  catch (err) { gMsg = err.message; }
  ok(/key was rejected by Google Gemini/.test(gMsg) &&
     !gMsg.includes('AIza-test'), 'chat gemini 400 plain, no key leaked');

  // provider ignored stream:true and sent JSON -> fallback parse
  const fetchJson = async () => mockRes(
    { json: { message: { content: 'local hi' } } });
  eq(await TokAI.chat(L, msgs, { fetchImpl: fetchJson, onDelta: () => {} }),
     'local hi', 'stream request, JSON reply fallback');

  // HTTP error -> plain words, key never in message
  const fetch401 = async () => mockRes({ okRes: false, status: 401,
    text: JSON.stringify({ error: { message: 'invalid x-api-key' } }) });
  let msg = '';
  try { await TokAI.chat(A, msgs, { fetchImpl: fetch401 }); }
  catch (err) { msg = err.message; }
  ok(/key was rejected/.test(msg) && !msg.includes('sk-ant-test'),
     'chat 401 plain, no key leaked');

  // network failure per provider
  const fetchDown = async () => { throw new TypeError('Failed to fetch'); };
  msg = '';
  try { await TokAI.chat(L, msgs, { fetchImpl: fetchDown }); }
  catch (err) { msg = err.message; }
  ok(/Could not reach Ollama/.test(msg), 'chat ollama down plain');
  msg = '';
  try { await TokAI.chat(A, msgs, { fetchImpl: fetchDown }); }
  catch (err) { msg = err.message; }
  ok(/Could not reach Anthropic/.test(msg), 'chat anthropic network plain');

  // unconfigured -> setup message, fetch never called
  let called = false;
  msg = '';
  try { await TokAI.chat({ provider: 'anthropic' }, msgs,
    { fetchImpl: async () => { called = true; } }); }
  catch (err) { msg = err.message; }
  ok(!called && /API key/.test(msg), 'no key -> setup error, no request');

  // abort -> Stopped.
  msg = '';
  try { await TokAI.chat(A, msgs, { fetchImpl: async () => {
    const err = new Error('aborted'); err.name = 'AbortError'; throw err; } }); }
  catch (err) { msg = err.message; }
  eq(msg, 'Stopped.', 'abort is plain');

  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
