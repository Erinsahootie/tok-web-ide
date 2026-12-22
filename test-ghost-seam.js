// Tests for ghost-seam.js — pure, no DOM/network.
// Run: node test-ghost-seam.js
'use strict';
const G = require('./ghost-seam.js');
let passed = 0, failed = 0;
function ok(c, n) { if (c) passed++; else { failed++; console.log('FAIL', n); } }
function eq(a, b, n) { ok(a === b, n + ' — got ' + JSON.stringify(a)); }

(async () => {
  // defaults: off, PSM, overlay (native defaults, AJ/AK)
  eq(G.DEFAULTS.enabled, false, 'default off');
  eq(G.DEFAULTS.profile, 'psm', 'default psm');
  eq(G.DEFAULTS.render, 'overlay', 'default overlay');
  eq(G.parseSettings(null).error, null, 'null settings ok');
  eq(G.parseSettings({ enabled: true, profile: 'l2r-cache' })
       .settings.profile, 'l2r-cache', 'profile opt-in');
  eq(G.parseSettings({ push: true }).settings.render, 'push',
     'push alias');
  // strict: bad = off + named reason
  const bad = G.parseSettings({ enabled: true, bogus: 1 });
  ok(bad.error && !bad.settings.enabled, 'unknown key off+reason');
  ok(G.parseSettings({ profile: 'l2r' }).error, 'bad profile strict');
  ok(G.parseSettings({ debounceMs: -5 }).error, 'bad debounce strict');

  // suppression mirrors native
  ok(G.suppressed('', 512) && G.suppressed('   ', 512) &&
     G.suppressed('<fim_mid>x', 512) &&
     G.suppressed('a'.repeat(513), 512) &&
     !G.suppressed(' + 1', 512), 'suppression set');

  // render model: ghost spliced, real text untouched
  const m = G.renderModel('s := 41\nprint(s)', 7,
                          ' + 1\n  print(s + 1)', G.DEFAULTS);
  eq(m.segments.map(x => x.text).join(''),
     's := 41 + 1\n  print(s + 1)\nprint(s)', 'splice shape');
  eq(m.ghostRows, 0, 'overlay pushes nothing');
  eq(G.renderModel('x', 1, 'a\nb\nc',
       Object.assign({}, G.DEFAULTS, { render: 'push' })).ghostRows,
     2, 'push rows = lines-1');
  const cap = G.renderModel('x', 1, 'a\nb\nc\nd\ne\nf\ng', G.DEFAULTS);
  ok(cap.truncated && cap.segments[1].text.split('\n').length === 6,
     'render cap 6 + truncated');
  eq(G.renderModel('x', 1, ' + 1\n', G.DEFAULTS)
       .segments[1].text, ' + 1', 'trailing newline no empty line');

  // push spacer model (AQ): gutter blanks, exact spacers,
  // visual<->logical click mapping. src lines: 'aaa','bb','c'
  // cursor after 'aa' (offset 2), ghost 'X\nYY\nZZZ' pushes
  // suffix 'a' to visual row 2, 'bb' to row 3, 'c' to row 4.
  const pushS = Object.assign({}, G.DEFAULTS,
    { enabled: true, render: 'push' });
  const pm = G.pushSpacerModel('aaa\nbb\nc', 2, 'X\nYY\nZZZ',
                               pushS);
  ok(pm.active && pm.ghostRows === 2 && pm.cursorLine === 0 &&
     pm.cursorCol === 2, 'spacer model active + anchor');
  eq(JSON.stringify(pm.gutter), '[1,"","",2,3]',
     'gutter blanks under cursor line');
  eq(pm.spacerRows, 2, 'bottom spacer = ghostRows');
  // widest visual 'ZZZa' (4) - widest logical 'aaa' (3) = 1
  eq(pm.spacerCols, 1, 'right spacer exact, not ghost width');
  ok(!G.pushSpacerModel('aaa', 2, 'X\nY', G.DEFAULTS).active,
     'overlay settings: spacer inactive');
  ok(!G.pushSpacerModel('aaa', 2, '', pushS).active,
     'no ghost: spacer inactive');
  const click = (r, c) =>
    G.pushVisualToLogical(pm, 'aaa\nbb\nc', r, c);
  eq(click(0, 1).offset, 1, 'click above/left of anchor');
  ok(click(0, 3).insideGhost, 'click in ghost first line');
  ok(click(1, 0).insideGhost, 'click in ghost middle row');
  ok(click(2, 2).insideGhost, 'click in ghost last line');
  eq(click(2, 3).offset, 2, 'click on pushed suffix char');
  eq(click(2, 4).offset, 3, 'click past suffix char');
  eq(click(3, 1).offset, 5, 'click one logical line below');
  eq(click(4, 9).offset, 8, 'click past end clamps to EOF');
  eq(click(99, 0).row, 2, 'click below document clamps row');
  const lv = G.pushLogicalToVisual(pm, 0, 3);
  ok(lv.row === 2 && lv.col === 4,
     'suffix char paints on pushed row');
  const lv2 = G.pushLogicalToVisual(pm, 2, 1);
  ok(lv2.row === 4 && lv2.col === 1, 'later line pushed by G');
  // single-line ghost: suffix clicks shift left by ghost len
  const pm1 = G.pushSpacerModel('aaa\nbb', 2, 'XX', pushS);
  eq(pm1.ghostRows, 0, 'single-line ghost pushes no rows');
  eq(JSON.stringify(pm1.gutter), '[1,2]',
     'single-line gutter unchanged');
  ok(G.pushVisualToLogical(pm1, 'aaa\nbb', 0, 3).insideGhost,
     'single-line ghost interior click');
  eq(G.pushVisualToLogical(pm1, 'aaa\nbb', 0, 5).offset, 3,
     'single-line suffix click unshifts');

  // session: disabled never calls backend
  let calls = 0;
  const backend = async req => { calls++; return ' + 1'; };
  const off = G.createSession({}, backend);
  off.afterChange(0, 7, false, '');
  eq(await off.due(9999, 's := 41', 7, false), false, 'off no show');
  eq(calls, 0, 'off backend untouched');

  // enabled: debounce, show, consume-head, accept
  const s = G.createSession({ enabled: true }, backend);
  s.afterChange(1000, 7, false, '');
  eq(await s.due(1100, 's := 41', 7, false), false, 'debounce not due');
  eq(calls, 0, 'debounce backend untouched');
  eq(await s.due(1250, 's := 41', 7, false), true, 'due shows');
  ok(s.visible(7, false) && !s.visible(7, true) &&
     !s.visible(8, false), 'visible rules');
  s.afterChange(1300, 8, false, ' ');
  eq(s.ghost, '+ 1', 'typing head consumes');
  eq(s.accept(), '+ 1', 'tab accept text');
  eq(s.ghost, '', 'accept clears');

  // profile reaches backend request (AJ shape)
  let seen = null;
  const s2 = G.createSession(
    { enabled: true, profile: 'l2r-cache' },
    async req => { seen = req; return 'x'; });
  s2.afterChange(0, 7, false, '');
  await s2.due(250, 's := 41\nprint(s)', 7, false);
  eq(seen.format, 'l2r', 'l2r format in request');
  eq(seen.cacheLam, 0.08, 'cache lam in request');
  eq(seen.suffix, '\nprint(s)', 'suffix split');
  eq(seen.cap, 16, 'cap16');

  // stale reply never shows; Esc never re-arms
  let resolve;
  const s3 = G.createSession({ enabled: true },
    () => new Promise(r => { resolve = r; }));
  s3.afterChange(0, 7, false, '');
  const p = s3.due(250, 's := 41', 7, false);
  s3.afterChange(300, 8, false, 'x');   // edit mid-flight
  resolve(' + 9');
  eq(await p, false, 'stale discarded');
  eq(s3.stats.stale, 1, 'stale counted');
  s3.dismiss();
  eq(await s3.due(99999, 's := 41', 7, false), false,
     'esc no rearm');

  // word accept + backend failure counted, no throw
  const s4 = G.createSession({ enabled: true },
    async () => ' + 1 + 2');
  s4.afterChange(0, 7, false, '');
  await s4.due(250, 's := 41', 7, false);
  eq(s4.acceptWord(7), ' +', 'word accept 1');
  eq(s4.acceptWord(9), ' 1', 'word accept 2');
  const s5 = G.createSession({ enabled: true },
    async () => { throw new Error('down'); });
  s5.afterChange(0, 7, false, '');
  eq(await s5.due(250, 's := 41', 7, false), false,
     'backend down = no ghost');
  eq(s5.stats.errors, 1, 'error counted');

  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
