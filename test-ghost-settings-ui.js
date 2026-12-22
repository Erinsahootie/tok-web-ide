// Tests for ghost-settings-ui.js (round AN) — pure, Map shim
// for localStorage, no DOM. Run: node test-ghost-settings-ui.js
'use strict';
const U = require('./ghost-settings-ui.js');
let passed = 0, failed = 0;
function ok(c, n) { if (c) passed++; else { failed++; console.log('FAIL', n); } }
function eq(a, b, n) { ok(a === b, n + ' — got ' + JSON.stringify(a)); }
function shim(seed) {
  const m = new Map(Object.entries(seed || {}));
  return { getItem: k => m.has(k) ? m.get(k) : null,
           setItem: (k, v) => m.set(k, v), map: m };
}

// absent = defaults, off, no error
let loaded = U.loadSettings(shim());
eq(loaded.settings.enabled, false, 'absent = off');
eq(loaded.error, null, 'absent = no error');
eq(loaded.present, false, 'absent flagged');

// round-trip through its own key only; AI key untouched
const store = shim({ 'tok-ai-settings-v1': '{"key":"secret"}' });
eq(U.saveSettings(store, { enabled: true, profile: 'l2r-cache',
     render: 'overlay', debounceMs: 250, minPrefix: 3 }).saved,
   true, 'save ok');
eq(store.map.get('tok-ai-settings-v1'), '{"key":"secret"}',
   'AI settings blob untouched');
loaded = U.loadSettings(store);
eq(loaded.settings.profile, 'l2r-cache', 'round-trip profile');
eq(loaded.settings.enabled, true, 'round-trip enabled');
ok(!store.map.get(U.STORAGE_KEY).includes('secret'),
   'no AI key material in ghost blob');

// corrupt / unknown / bad = off + named reason
loaded = U.loadSettings(shim({ [U.STORAGE_KEY]: '{oops' }));
ok(loaded.error && !loaded.settings.enabled, 'corrupt JSON off+reason');
loaded = U.loadSettings(shim({ [U.STORAGE_KEY]:
  '{"enabled":true,"bogus":1}' }));
ok(loaded.error && !loaded.settings.enabled, 'unknown key off+reason');
eq(U.saveSettings(shim(), { enabled: 'yes' }).saved, false,
   'bad save writes nothing');

// applyChange: DOM strings in, strict settings out
let r = U.applyChange({ enabled: false }, 'enabled', 'true');
eq(r.settings.enabled, true, 'toggle on');
r = U.applyChange(r.settings, 'profile', 'l2r-cache');
eq(r.settings.profile, 'l2r-cache', 'profile change');
r = U.applyChange(r.settings, 'profile', 'banana');
ok(r.error && !r.settings.enabled, 'bad profile off+reason');
r = U.applyChange({ enabled: true }, 'debounceMs', '100');
eq(r.settings.debounceMs, 100, 'numeric string parsed');
r = U.applyChange({ enabled: true }, 'debounceMs', 'soon');
ok(r.error && !r.settings.enabled, 'junk number off+reason');
r = U.applyChange({ enabled: true }, 'nope', 'x');
ok(r.error, 'unknown control refused');

// status always names the live state
eq(U.statusText({ enabled: false }, null, 'unknown'),
   'Ghost off', 'status off');
eq(U.statusText({ enabled: true, profile: 'psm',
     render: 'overlay' }, null, 'unknown'),
   'Ghost on · PSM · overlay · helper not checked',
   'status on, helper unprobed');
ok(U.statusText({ enabled: true, profile: 'l2r-cache',
     render: 'push' }, null, 'stub').includes('stub backend'),
   'status names stub');
ok(U.statusText({ enabled: true }, 'bad thing', 'elf')
     .startsWith('Ghost off: '), 'status names error as off');

// view model: profile/render disabled while off
let vm = U.viewModel({ enabled: false, profile: 'psm',
                       render: 'overlay' }, null, 'unknown');
eq(vm.controls[0].disabled, false, 'toggle always live');
eq(vm.controls[1].disabled, true, 'profile disabled while off');
vm = U.viewModel({ enabled: true, profile: 'l2r-cache',
                   render: 'push' }, null, 'elf');
eq(vm.controls[1].disabled, false, 'profile live while on');

// HTML: escaped, selected/checked, no inline handlers
const html = U.renderHtml(vm);
ok(html.includes('data-ghost-setting="enabled" checked'),
   'checkbox checked + data attr');
ok(html.includes('value="l2r-cache" selected'), 'profile selected');
ok(!html.includes('onclick'), 'no inline handlers');
const evil = U.renderHtml(U.viewModel(
  { enabled: false, profile: 'psm', render: 'overlay' },
  '<script>alert(1)</script>', 'unknown'));
ok(!evil.includes('<script>') && evil.includes('&lt;script&gt;'),
   'error text escaped');

console.log('ghost-settings-ui: ' + passed + '/' +
            (passed + failed) + ' PASS');
if (failed) process.exit(1);
