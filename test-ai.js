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
ok(TokAI.validateSettings({ provider: 'openai', endpoint: 'ftp://x', apiKey: 'k' })
   .some(e => /http/.test(e)), 'bad endpoint flagged');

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

// parseResponse per provider
eq(TokAI.parseResponse('anthropic',
  { content: [{ type: 'text', text: 'a' }, { type: 'tool_use' }, { type: 'text', text: 'b' }] }),
  'ab', 'anthropic text blocks joined');
eq(TokAI.parseResponse('openai', { choices: [{ message: { content: 'hey' } }] }),
   'hey', 'openai content');
eq(TokAI.parseResponse('ollama', { message: { content: 'yo' } }), 'yo', 'ollama content');
for (const [p, d] of [['anthropic', { content: [] }], ['openai', { choices: [] }],
                      ['ollama', { message: {} }]]) {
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
