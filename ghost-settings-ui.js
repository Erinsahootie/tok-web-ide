// Ghost settings UI seam (round AN, 2026-12-22; wired flag-off
// in round AO, mount in AI settings, GHOST_PLACEMENT flips it
// to the footer -- placement remains a design decision).
// This is the pure half -- storage adapter, view
// model, escaped HTML, change application -- so the wiring
// round is one mount point + one change listener, and every
// behaviour below is node-testable without a DOM.
//
// Storage rule (slice 2): its own localStorage key, never
// inside tok-ai-settings-v1 -- the AI key must not share a
// blob a ghost toggle rewrites. Same split as native
// ghost.conf vs ai.conf. Strict rule throughout: corrupt /
// unknown / bad = off + named reason, never a guess.
'use strict';
const TokGhostSettingsUi = (() => {
  const G = typeof TokGhost !== 'undefined' ? TokGhost
    : (typeof require !== 'undefined'
       ? require('./ghost-seam.js') : null);
  const STORAGE_KEY = 'tok-ghost-settings-v1';

  // storage = anything with getItem/setItem (localStorage in
  // the page, a Map shim in tests). Never throws.
  function loadSettings(storage) {
    let raw = null;
    try { raw = storage.getItem(STORAGE_KEY); } catch (e) {}
    if (raw == null)
      return { settings: Object.assign({}, G.DEFAULTS),
               error: null, present: false };
    let obj;
    try { obj = JSON.parse(raw); }
    catch (e) {
      return { settings: Object.assign({}, G.DEFAULTS),
               error: 'ghost settings are not valid JSON',
               present: true };
    }
    const parsed = G.parseSettings(obj);
    return { settings: parsed.settings, error: parsed.error,
             present: true };
  }

  // Writes only the known keys, only after strict parse; a bad
  // settings object writes nothing and names why.
  function saveSettings(storage, settings) {
    const parsed = G.parseSettings(settings);
    if (parsed.error) return { saved: false, error: parsed.error };
    const s = parsed.settings;
    const blob = { enabled: s.enabled, profile: s.profile,
                   render: s.render, debounceMs: s.debounceMs,
                   minPrefix: s.minPrefix };
    try { storage.setItem(STORAGE_KEY, JSON.stringify(blob)); }
    catch (e) { return { saved: false,
                         error: 'ghost settings not saved: ' +
                                (e && e.message || e) }; }
    return { saved: true, error: null };
  }

  // One control change -> new strict settings. Values arrive
  // as DOM strings; anything unrecognised = off + reason
  // (the parseSettings contract), not a silent coercion.
  function applyChange(settings, key, value) {
    const next = Object.assign({}, settings);
    if (key === 'enabled') {
      if (value !== true && value !== false &&
          value !== 'true' && value !== 'false')
        return { settings: Object.assign({}, G.DEFAULTS),
                 error: 'enabled must be true or false' };
      next.enabled = value === true || value === 'true';
    } else if (key === 'profile' || key === 'render') {
      next[key] = value;
    } else if (key === 'debounceMs' || key === 'minPrefix') {
      next[key] = /^-?\d+$/.test(String(value))
        ? Number(value) : value;  // parseSettings refuses junk
    } else {
      return { settings: Object.assign({}, G.DEFAULTS),
               error: 'unknown ghost setting: ' + key };
    }
    return G.parseSettings(next);
  }

  // Status line: the live state is always named, never silent
  // (native rule). backend: 'elf' | 'stub' | 'unavailable' |
  // 'unknown' (helper not probed yet -- probing only happens
  // once enabled, flag-off fetches nothing).
  function statusText(settings, error, backend) {
    if (error) return 'Ghost off: ' + error;
    if (!settings.enabled) return 'Ghost off';
    const profile = settings.profile === 'l2r-cache'
      ? 'L2R+cache0.08' : 'PSM';
    let text = 'Ghost on · ' + profile + ' · ' + settings.render;
    if (backend === 'stub') text += ' · stub backend (no model)';
    else if (backend === 'unavailable')
      text += ' · helper unavailable';
    else if (backend !== 'elf') text += ' · helper not checked';
    return text;
  }

  // View model for the ghost settings controls and status line.
  function viewModel(settings, error, backend) {
    const s = settings;
    return {
      status: statusText(s, error, backend),
      error: error || null,
      controls: [
        { key: 'enabled', kind: 'checkbox',
          label: 'Ghost autocomplete', value: s.enabled,
          disabled: false,
          hint: 'Off by default. Tab accepts, Esc dismisses, ' +
                'Ctrl+Right accepts one word — only while a ' +
                'ghost is showing.' },
        { key: 'profile', kind: 'select', label: 'Model profile',
          value: s.profile, disabled: !s.enabled,
          options: [
            { value: 'psm', label: 'PSM (default)' },
            { value: 'l2r-cache',
              label: 'L2R + cache 0.08 (opt-in)' },
          ] },
        { key: 'render', kind: 'select', label: 'Ghost layout',
          value: s.render, disabled: !s.enabled,
          options: [
            { value: 'overlay', label: 'Overlay (default)' },
            { value: 'push',
              label: 'Push text down (needs web spacer)' },
          ] },
      ],
    };
  }

  // Escape text for safe insertion into the settings HTML.
  function esc(text) {
    return String(text).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;',
      '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Escaped HTML for the mount point. No inline handlers: the
  // wiring round adds one delegated change listener reading
  // data-ghost-setting. Class names only -- Bright & Cool
  // styling lands with the mount, in template CSS.
  function renderHtml(vm) {
    const rows = vm.controls.map(c => {
      const dis = c.disabled ? ' disabled' : '';
      if (c.kind === 'checkbox')
        return '<label class="ghost-setting">' +
          '<input type="checkbox" data-ghost-setting="enabled"' +
          (c.value ? ' checked' : '') + dis + '> ' +
          esc(c.label) + '</label>' +
          '<p class="ghost-hint">' + esc(c.hint) + '</p>';
      const opts = c.options.map(o =>
        '<option value="' + esc(o.value) + '"' +
        (o.value === c.value ? ' selected' : '') + '>' +
        esc(o.label) + '</option>').join('');
      return '<label class="ghost-setting">' + esc(c.label) +
        ' <select data-ghost-setting="' + esc(c.key) + '"' +
        dis + '>' + opts + '</select></label>';
    }).join('');
    return '<div class="ghost-settings" role="group" ' +
      'aria-label="Ghost autocomplete settings">' + rows +
      '<p class="ghost-status" role="status">' +
      esc(vm.status) + '</p></div>';
  }

  return { STORAGE_KEY, loadSettings, saveSettings, applyChange,
           statusText, viewModel, renderHtml };
})();
if (typeof module !== 'undefined')
  module.exports = TokGhostSettingsUi;
