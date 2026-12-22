// Tests for ghost-client.js (round AO) — fake fetch, no network.
// Run: node test-ghost-client.js
'use strict';
const C = require('./ghost-client.js');
let passed = 0, failed = 0;
function ok(c, n) { if (c) passed++; else { failed++; console.log('FAIL', n); } }
function eq(a, b, n) { ok(a === b, n + ' — got ' + JSON.stringify(a)); }

(async () => {
  // creating a backend fetches nothing (flag-off contract)
  let calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200,
             json: async () => url.endsWith('/health')
               ? { backend: 'elf' } : { text: 'ghost!' } };
  };
  const backend = C.helperBackend({ fetchFn });
  eq(calls.length, 0, 'factory fetches nothing');

  const text = await backend({ prefix: 'fn ', suffix: '',
    profile: 'psm', format: 'psm', cacheLam: 0, cap: 16 });
  eq(text, 'ghost!', 'backend returns text');
  eq(calls[0].url, 'http://127.0.0.1:8766/ghost', 'loopback url');
  eq(calls[0].init.headers['X-Tok-Ghost'], '1', 'preflight header');
  eq(JSON.parse(calls[0].init.body).cap, 16, 'body is the request');

  eq(await C.health({ fetchFn }), 'elf', 'health elf');
  eq(calls.length, 2, 'health fetched once, explicitly');

  // non-loopback refused up front, before any fetch
  let threw = false;
  try { C.helperBackend({ url: 'https://example.com/ghost',
                          fetchFn }); }
  catch (e) { threw = /loopback/.test(e.message); }
  ok(threw, 'non-loopback backend refused');
  eq(calls.length, 2, 'refusal fetched nothing');

  // health never guesses: error / junk = unavailable
  eq(await C.health({ fetchFn: async () => { throw new Error('down'); } }),
     'unavailable', 'health down = unavailable');
  eq(await C.health({ fetchFn: async () => ({ ok: true,
       json: async () => ({ backend: 'banana' }) }) }),
     'unavailable', 'health junk = unavailable, not a guess');
  eq(await C.health({ fetchFn: async () => ({ ok: true,
       json: async () => ({ backend: 'stub' }) }) }),
     'stub', 'health stub stays labelled stub');

  // backend HTTP error names the helper's reason
  let msg = '';
  try {
    await C.helperBackend({ fetchFn: async () => ({ ok: false,
      status: 503, json: async () => ({ error: 'no elf configured' }) }) })
      ({ prefix: 'x', suffix: '', profile: 'psm',
         format: 'psm', cacheLam: 0, cap: 16 });
  } catch (e) { msg = e.message; }
  eq(msg, 'no elf configured', 'helper error surfaced by name');

  console.log('ghost-client: ' + passed + '/' +
              (passed + failed) + (failed ? ' FAIL' : ' PASS'));
  process.exit(failed ? 1 : 0);
})();
