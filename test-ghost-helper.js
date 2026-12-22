// Tests for ghost-helper.js (round AM) — real HTTP on an
// ephemeral loopback port, stub + fake-elf spawn, no model.
// Run: node test-ghost-helper.js
'use strict';
const H = require('./ghost-helper.js');
const G = require('./ghost-seam.js');
const { EventEmitter } = require('events');
let passed = 0, failed = 0;
function ok(c, n) { if (c) passed++; else { failed++; console.log('FAIL', n); } }
function eq(a, b, n) { ok(a === b, n + ' — got ' + JSON.stringify(a)); }

async function withServer(opts, fn) {
  const server = H.createHelperServer(opts);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { await fn('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(r => server.close(r)); }
}
const post = (base, body, headers) => fetch(base + '/ghost', {
  method: 'POST',
  headers: Object.assign({ 'Content-Type': 'application/json',
                           'X-Tok-Ghost': '1' }, headers),
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

(async () => {
  // strict request shape (pure)
  eq(H.validateRequest({ prefix: 's := ', suffix: '' })
       .request.cap, 16, 'defaults cap16 psm');
  ok(H.validateRequest({ prefix: 'x', suffix: '', bogus: 1 })
       .error, 'unknown field refused');
  ok(H.validateRequest({ prefix: 'x', suffix: '', cap: 17 })
       .error, 'cap over 16 refused');
  ok(H.validateRequest({ prefix: 'x'.repeat(8193), suffix: '' })
       .error, 'oversize prefix refused');
  ok(H.validateRequest({ prefix: 'x', suffix: '',
       profile: 'l2r-cache', format: 'psm', cacheLam: 0 })
       .error, 'profile/format mismatch refused');
  eq(H.validateRequest({ prefix: 'x', suffix: '',
       profile: 'l2r-cache' }).request.cacheLam, 0.08,
     'l2r-cache pins cache 0.08');
  eq(H.elfArgs('/p.bin', '/tmp/pre', null,
       { cap: 16, format: 'psm', cacheLam: 0 }).join(' '),
     '--greedy-fim /p.bin /tmp/pre - 16 psm 4 0',
     'elf argv = native shape, empty side is -');
  ok(H.originAllowed('http://127.0.0.1:8000') &&
     H.originAllowed('null') && !H.originAllowed('https://evil.example'),
     'origin gate: loopback/file only');
  ok(H.originAllowed('https://ide.example', 'https://ide.example'),
     'exact extra origin opt-in');

  // stub server: health names it, ghost is labelled
  await withServer({ stub: true }, async base => {
    const health = await (await fetch(base + '/health')).json();
    eq(health.backend, 'stub', 'health names stub');
    const r = await post(base, { prefix: 's := 41', suffix: '' });
    const data = await r.json();
    eq(data.text, ' + 1', 'stub ghost text');
    eq(data.backend, 'stub', 'reply labelled stub');
    eq((await post(base, { prefix: 'x', suffix: '' },
        { 'X-Tok-Ghost': '0' })).status, 403, 'header required');
    eq((await post(base, 'not json')).status, 400, 'bad JSON 400');
    eq((await post(base, { prefix: 'x', suffix: '', cap: 99 }))
        .status, 400, 'strict body 400');
    eq((await fetch(base + '/ghost', { method: 'OPTIONS',
        headers: { Origin: 'https://ide.example',
          'Access-Control-Request-Private-Network': 'true' } }))
        .status, 403, 'foreign origin preflight refused');
    const pre = await fetch(base + '/ghost', { method: 'OPTIONS',
      headers: { Origin: 'http://localhost:8000',
        'Access-Control-Request-Private-Network': 'true' } });
    eq(pre.headers.get('access-control-allow-private-network'),
       'true', 'PNA preflight answered for loopback page');
    // client backend + seam session integration, flag on here
    // only because the test turns it on explicitly
    const backend = H.helperBackend({ url: base + '/ghost' });
    const session = G.createSession({ enabled: true }, backend);
    session.afterChange(0, 7, false, null);
    eq(await session.due(250, 's := 41', 7, false), true,
       'session shows helper ghost');
    eq(session.ghost, ' + 1', 'ghost text through the wire');
    eq(session.accept(), ' + 1', 'accept returns ghost');
  });

  // unavailable: loud 503, never a silent stub
  await withServer({}, async base => {
    const health = await (await fetch(base + '/health')).json();
    eq(health.backend, 'unavailable', 'health names unavailable');
    const r = await post(base, { prefix: 's := 41', suffix: '' });
    eq(r.status, 503, 'unavailable is 503');
    ok((await r.json()).error.includes('TOK_IDE_AI_ELF'),
       '503 names the fix');
  });

  // fake elf: argv + temp files, no shell, user text in files
  let seen = null;
  const fakeSpawn = (elf, args, opts) => {
    const fs = require('fs');
    seen = { elf, args, shell: opts.shell,
             pre: fs.readFileSync(args[2], 'utf8') };
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.kill = () => {};
    process.nextTick(() => {
      child.stdout.emit('data', ' + 2');
      child.emit('close', 0);
    });
    return child;
  };
  await withServer({ elf: '/x/q2.elf', pack: '/x/p.bin',
                     spawnFn: fakeSpawn }, async base => {
    const evil = 's := 41; rm -rf / #';
    const r = await post(base, { prefix: evil, suffix: '' });
    eq((await r.json()).text, ' + 2', 'elf ghost returned');
    eq(seen.shell, false, 'spawn without shell');
    eq(seen.pre, evil, 'user text only in temp file');
    ok(!seen.args.join(' ').includes('rm -rf'),
       'user text never in argv');
    eq(seen.args.slice(0, 2).join(' '), '--greedy-fim /x/p.bin',
       'elf argv head');
  });

  // client refuses non-loopback URLs outright
  let threw = false;
  try { H.helperBackend({ url: 'https://example.com/ghost' }); }
  catch (e) { threw = true; }
  ok(threw, 'client loopback-only');

  console.log('ghost-helper: ' + passed + '/' +
              (passed + failed) + ' PASS');
  if (failed) process.exit(1);
})();
