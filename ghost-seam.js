// Ghost autocomplete seam for the web IDE (round AL, 2026-12-22;
// wired into the page flag-off in round AO -- inlined by
// build.py, default off, no session/fetch until enabled).
// It is the pure, testable half of the plan in GHOST_SEAM.md,
// mirroring the native IDE state machine (ide.tok rounds
// AE/AG/AI/AJ/AK) and ide_host.py GhostSession so the web
// wiring round is DOM glue, not a second design.
//
// Backend is injected: async ({prefix,suffix,profile}) -> string.
// The browser has no elf subprocess; candidate backends (local
// helper, WASM model) are a design decision -- see GHOST_SEAM.md.
// No network, no storage, no DOM in this file.
'use strict';
const TokGhost = (() => {
  const DEFAULTS = Object.freeze({
    enabled: false,          // off until explicitly enabled
    debounceMs: 250,
    minPrefix: 3,
    profile: 'psm',          // 'psm' | 'l2r-cache' (AJ: opt-in)
    render: 'overlay',       // 'overlay' | 'push' (AK; web push
                             // spacer prototyped AQ, flag-off)
    maxLines: 6,             // round-AI render cap
    maxChars: 512,           // suppression cap, as native
  });

  // Strict settings, native rule: unknown key / bad value =
  // feature off + named reason, never a guess.
  function parseSettings(obj) {
    const s = Object.assign({}, DEFAULTS);
    if (obj == null) return { settings: s, error: null };
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'enabled' || k === 'push') {
        if (typeof v !== 'boolean')
          return { settings: Object.assign({}, DEFAULTS),
                   error: k + ' must be true or false' };
        if (k === 'enabled') s.enabled = v;
        else s.render = v ? 'push' : 'overlay';
      } else if (k === 'debounceMs') {
        if (!Number.isInteger(v) || v < 0 || v > 5000)
          return bad('debounceMs must be 0..5000');
        s.debounceMs = v;
      } else if (k === 'minPrefix') {
        if (!Number.isInteger(v) || v < 0 || v > 1000)
          return bad('minPrefix must be 0..1000');
        s.minPrefix = v;
      } else if (k === 'profile') {
        if (v !== 'psm' && v !== 'l2r-cache')
          return bad('profile must be psm or l2r-cache');
        s.profile = v;
      } else if (k === 'render') {
        if (v !== 'overlay' && v !== 'push')
          return bad('render must be overlay or push');
        s.render = v;
      } else if (k === 'maxLines') {
        // Accepted so a full settings object round-trips
        // through parseSettings (round AN applyChange).
        if (!Number.isInteger(v) || v < 1 || v > 20)
          return bad('maxLines must be 1..20');
        s.maxLines = v;
      } else if (k === 'maxChars') {
        if (!Number.isInteger(v) || v < 1 || v > 4096)
          return bad('maxChars must be 1..4096');
        s.maxChars = v;
      } else {
        return bad('unknown ghost setting: ' + k);
      }
    }
    return { settings: s, error: null };
    // Settings-parse failure result carrying the error message.
    function bad(error) {
      return { settings: Object.assign({}, DEFAULTS), error };
    }
  }

  // Whether ghost text should be suppressed (empty, too long, or echoing code).
  function suppressed(text, maxChars) {
    return !text || text.length > maxChars ||
      !/\S/.test(text) || /<fim_(pre|suf|mid)>/.test(text);
  }

  // Render model for the #hl highlight layer. The textarea
  // (#code) holds only real text, transparent over #hl, so a
  // ghost is spliced into the highlighted HTML at the cursor
  // and never enters code.value: tokens/asm/save stay clean,
  // same invariant as native. Returns segments the caller
  // escapes/highlights; ghost segments get class "ghost".
  // 'push' adds virtual blank rows to the gutter model; the
  // textarea cannot push its own text, so push on web also
  // needs a synced spacer in #code -- not assumed (doc §3).
  function renderModel(src, cursor, ghost, settings) {
    const s = settings || DEFAULTS;
    if (!ghost) return { segments: [{ text: src, ghost: false }],
                         ghostRows: 0, truncated: false };
    const lines = ghost.split('\n');
    const shown = lines.slice(0, s.maxLines);
    // Trailing newline adds no empty rendered line (round AI).
    if (shown.length > 1 && shown[shown.length - 1] === '')
      shown.pop();
    const text = shown.join('\n');
    return {
      segments: [
        { text: src.slice(0, cursor), ghost: false },
        { text, ghost: true },
        { text: src.slice(cursor), ghost: false },
      ],
      ghostRows: s.render === 'push'
        ? Math.max(0, shown.length - 1) : 0,
      truncated: lines.length > shown.length,
    };
  }

  // Push spacer model (round AQ prototype, flag-off in the
  // page: GHOST_PUSH_SPACER=false). The #hl splice already
  // pushes real suffix text down/right visually; what push
  // was missing is everything the transparent <textarea>
  // still owns -- gutter rows, scroll range, and click
  // geometry. This pure model prices all three: blank gutter
  // rows under the cursor line, a bottom/right padding spacer
  // for #code so its scroll range matches #hl exactly, and
  // visual<->logical row/col mapping for clicks. Inactive
  // unless render='push' and a ghost is showing; overlay and
  // flag-off pages never consult it.
  function pushSpacerModel(src, cursor, ghost, settings) {
    const s = settings || DEFAULTS;
    const lines = src.split('\n');
    const inactive = { active: false, ghostRows: 0,
      cursorLine: 0, cursorCol: 0, firstGhostLen: 0,
      lastGhostLen: 0, spacerRows: 0, spacerCols: 0,
      gutter: lines.map((_, i) => i + 1) };
    if (!ghost || s.render !== 'push') return inactive;
    const m = renderModel(src, cursor, ghost, s);
    const shown = m.segments[1].text.split('\n');
    const before = src.slice(0, cursor);
    const cursorLine = before.split('\n').length - 1;
    const cursorCol = cursor - (before.lastIndexOf('\n') + 1);
    const ghostRows = m.ghostRows;
    // Exact horizontal spacer: widest visual line (ghost
    // spliced in) minus widest logical line, floored at 0.
    const visual = m.segments.map(x => x.text).join('')
      .split('\n');
    const widest = a => a.reduce((n, l) =>
      Math.max(n, l.length), 0);
    const gutter = [];
    for (let v = 0; v < lines.length + ghostRows; v++)
      gutter.push(v > cursorLine && v <= cursorLine + ghostRows
        ? '' : (v <= cursorLine ? v + 1 : v - ghostRows + 1));
    return { active: true, ghostRows, cursorLine, cursorCol,
      firstGhostLen: shown[0].length,
      lastGhostLen: shown[shown.length - 1].length,
      spacerRows: ghostRows,
      spacerCols: Math.max(0, widest(visual) - widest(lines)),
      gutter };
  }

  // Click geometry while push is showing: a visual row/col
  // (from mouse + line-height/char-width in the page) to the
  // logical row/col/offset in src. Clicks inside ghost text
  // resolve to the anchor (insideGhost) so the page can keep
  // the ghost instead of dismissing it.
  function pushVisualToLogical(model, src, vRow, vCol) {
    const lines = src.split('\n');
    const L = model.cursorLine, G = model.ghostRows;
    const anchor = { row: L, col: model.cursorCol,
                     insideGhost: true };
    let r;
    vRow = Math.max(0, Math.min(vRow,
      lines.length + G - 1));
    vCol = Math.max(0, vCol);
    if (vRow < L) r = { row: vRow, col: vCol };
    else if (vRow === L) {
      if (vCol <= model.cursorCol)
        r = { row: L, col: vCol };
      else if (G === 0 && vCol >=
               model.cursorCol + model.firstGhostLen)
        r = { row: L, col: vCol - model.firstGhostLen };
      else r = anchor;
    } else if (vRow < L + G) r = anchor;
    else if (vRow === L + G) {
      if (vCol < model.lastGhostLen) r = anchor;
      else r = { row: L, col: model.cursorCol +
                 (vCol - model.lastGhostLen) };
    } else r = { row: vRow - G, col: vCol };
    r.col = Math.min(r.col, lines[r.row].length);
    r.offset = r.col;
    for (let i = 0; i < r.row; i++)
      r.offset += lines[i].length + 1;
    if (!r.insideGhost) r.insideGhost = false;
    return r;
  }

  // Inverse, for caret/selection reasoning and tests: where
  // a logical position paints while push is showing.
  function pushLogicalToVisual(model, row, col) {
    const L = model.cursorLine, G = model.ghostRows;
    if (row < L || (row === L && col <= model.cursorCol))
      return { row, col };
    if (row === L)
      return { row: L + G, col: model.lastGhostLen +
               (col - model.cursorCol) };
    return { row: row + G, col };
  }

  // One-word accept length, native ghost_word_len shape:
  // leading spaces + one word (or one punctuation run).
  function wordLen(text) {
    let i = 0;
    while (i < text.length && text[i] === ' ') i++;
    if (i >= text.length) return text.length;
    const word = /[A-Za-z0-9_]/.test(text[i]);
    while (i < text.length && text[i] !== '\n' &&
           /[A-Za-z0-9_]/.test(text[i]) === word &&
           text[i] !== ' ') i++;
    return i;
  }

  // Session: disabled -> idle -> debouncing -> pending -> ghost.
  // Clock and backend injected; caller owns timers/DOM and
  // calls due() when its timer fires. Generation tokens make
  // stale backend replies unshowable, as native.
  function createSession(settings, backend) {
    const parsed = parseSettings(settings);
    const s = parsed.settings;
    let gen = 0, pending = -1, deadline = -1;
    let ghost = '', anchor = -1;
    const stats = { requests: 0, shown: 0, accepted: 0,
                    partial: 0, dismissed: 0, stale: 0,
                    suppressed: 0, errors: 0 };
    // Clear the current ghost text and its anchor position.
    function invalidate() { ghost = ''; anchor = -1;
                            pending = -1; gen++; }
    return {
      settings: s, error: parsed.error, stats,
      get ghost() { return ghost; },
      get anchor() { return anchor; },
      visible(cursor, hasSelection) {
        return s.enabled && ghost.length > 0 &&
               !hasSelection && cursor === anchor;
      },
      // After any edit/cursor move. Typing the ghost head
      // consumes it; anything else invalidates + re-arms.
      afterChange(now, cursor, hasSelection, typed) {
        if (!s.enabled) return;
        if (ghost && typed && typed === ghost[0] &&
            cursor === anchor + 1 && !hasSelection) {
          ghost = ghost.slice(1); anchor = cursor;
          if (!ghost) invalidate();
          return;
        }
        invalidate();
        if (!hasSelection) deadline = now + s.debounceMs;
        else deadline = -1;
      },
      // Timer fired: start a request if due. Returns a
      // promise for true iff a ghost was shown, else false.
      // Disabled / not due / short prefix: no backend call.
      async due(now, src, cursor, hasSelection) {
        if (!s.enabled || deadline < 0 || now < deadline ||
            hasSelection) return false;
        deadline = -1;
        if (cursor < s.minPrefix) return false;
        const token = ++gen; pending = token;
        stats.requests++;
        let text;
        try {
          text = await backend({
            prefix: src.slice(0, cursor),
            suffix: src.slice(cursor),
            profile: s.profile,
            format: s.profile === 'l2r-cache' ? 'l2r' : 'psm',
            cacheLam: s.profile === 'l2r-cache' ? 0.08 : 0,
            cap: 16,
          });
        } catch (e) { stats.errors++;
                      if (pending === token) pending = -1;
                      return false; }
        if (pending !== token) { stats.stale++; return false; }
        pending = -1;
        if (suppressed(text, s.maxChars)) {
          stats.suppressed++; return false;
        }
        ghost = text; anchor = cursor; stats.shown++;
        return true;
      },
      // Tab: whole ghost, caller inserts as ONE undo step
      // (execCommand insertText, as aiApplyEdit already does).
      accept() {
        if (!ghost) return null;
        const text = ghost; invalidate(); stats.accepted++;
        return text;
      },
      // Ctrl+Right: one word, rest stays anchored after it.
      acceptWord(cursor) {
        if (!ghost) return null;
        const n = wordLen(ghost);
        const text = ghost.slice(0, n);
        ghost = ghost.slice(n); anchor = cursor + n;
        if (!ghost) invalidate();
        stats.partial++;
        return text;
      },
      dismiss() {   // Esc: never re-arms
        if (ghost) stats.dismissed++;
        invalidate(); deadline = -1;
      },
    };
  }

  return { DEFAULTS, parseSettings, suppressed, renderModel,
           pushSpacerModel, pushVisualToLogical,
           pushLogicalToVisual, wordLen, createSession };
})();
if (typeof module !== 'undefined') module.exports = TokGhost;
