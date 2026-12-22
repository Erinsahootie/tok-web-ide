// Tests for round-AO wiring: template/build/index invariants
// plus the inlined ghost modules run in a vm with a fetch that
// must never be called while flag-off. No DOM, no network.
// Run: node test-ghost-wiring.js   (after python3 build.py)
'use strict';
const fs = require('fs');
const vm = require('vm');
let passed = 0, failed = 0;
function ok(c, n) { if (c) passed++; else { failed++; console.log('FAIL', n); } }

const tpl = fs.readFileSync('template.html', 'utf8');
const idx = fs.readFileSync('index.html', 'utf8');
const build = fs.readFileSync('build.py', 'utf8');

// build inlines seam+settings+client, in dependency order
ok(build.includes("'ghost-seam.js', 'ghost-settings-ui.js', " +
                  "'ghost-client.js'"), 'build inlines ghost trio in order');
ok(tpl.includes('<script>/*__GHOST__*/</script>'), 'template placeholder');
ok(!idx.includes('/*__'), 'index has no unreplaced placeholder');
for (const marker of ['const TokGhost =', 'const TokGhostSettingsUi =',
                      'const TokGhostClient =', 'id="ghostMount"',
                      "const GHOST_PLACEMENT='ai-settings'",
                      'ghostInit();'])
  ok(idx.includes(marker), 'index contains ' + marker);

// placement reversible: one constant, footer move is one branch
ok(tpl.includes("GHOST_PLACEMENT==='footer'"), 'footer placement branch');
ok((tpl.match(/id="ghostMount"/g) || []).length === 1,
   'exactly one mount node to move');

// flag-off: session/fetch/timer only behind enabled checks
ok(tpl.includes('if(!settings.enabled)return; // flag off'),
   'applySettings returns before session/fetch when off');
ok(tpl.includes('if(!ghostSession||!ghostSettings.enabled)return;'),
   'afterChange inert when off');
ok(tpl.includes('if(ghostKeydown(e))return;') &&
   tpl.indexOf('if(ghostKeydown(e))return;') <
   tpl.indexOf("if(e.key==='Tab')", tpl.indexOf('keydown')),
   'ghost keys consulted before Tab-as-spaces, only when visible');
ok(tpl.includes('if(!ghostVisible())return false;'),
   'keydown falls through byte-for-byte with no ghost');
ok(tpl.includes('compositionstart') && tpl.includes('compositionend'),
   'IME composition hides ghost');
ok(tpl.includes('ghostSuppressInput=true;'),
   'accept suppresses synthetic input (word remainder survives)');
ok(tpl.includes("'<span class=\"ghost\">'"), 'ghost spliced into #hl only');
ok(!/code\.value\s*=[^;]*ghost/i.test(tpl),
   'ghost text never written into code.value');
ok(tpl.includes('push needs web spacer, showing overlay'),
   'push honestly labelled overlay until spacer exists');
// round AQ spacer prototype: flag off, glue present but inert
ok(tpl.includes('const GHOST_PUSH_SPACER=false;'),
   'push spacer flag off by default');
ok(tpl.includes('if(!GHOST_PUSH_SPACER||!ghostVisible()||'),
   'spacer model consulted only behind flag + visible ghost');
ok(tpl.includes("code.style.paddingBottom=push&&push.spacerRows"),
   'textarea bottom spacer wired');
ok(tpl.includes("code.addEventListener('mousedown'") &&
   tpl.includes('pushVisualToLogical'),
   'click remap wired behind push model');
ok(tpl.includes('push spacer prototype'),
   'status labels spacer prototype when flag flipped on');

// inlined modules: defaults off, creating things fetches nothing
const scripts = [...idx.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map(m => m[1]);
scripts.forEach((s, i) => {
  try { new Function(s); ok(true, 'inline script ' + i + ' parses'); }
  catch (e) { ok(false, 'inline script ' + i + ' parses: ' + e.message); }
});
let fetches = 0;
const sandbox = { console, setTimeout, clearTimeout,
  fetch: async () => { fetches++; throw new Error('must not fetch'); } };
vm.createContext(sandbox);
const G = vm.runInContext(scripts[2] +
  ';({TokGhost,TokGhostSettingsUi,TokGhostClient})', sandbox);
ok(G.TokGhost.DEFAULTS.enabled === false, 'default off in page');
const backend = G.TokGhostClient.helperBackend();
const session = G.TokGhost.createSession(
  G.TokGhost.DEFAULTS, backend);
session.afterChange(0, 10, false, 'x');
ok(fetches === 0, 'disabled session + backend creation fetch nothing');
(async () => {
  const shown = await session.due(1e9, 'fn main() {}', 10, false);
  ok(shown === false && fetches === 0,
     'disabled due() never calls backend/fetch');
  console.log('ghost-wiring: ' + passed + '/' +
              (passed + failed) + (failed ? ' FAIL' : ' PASS'));
  process.exit(failed ? 1 : 0);
})();
