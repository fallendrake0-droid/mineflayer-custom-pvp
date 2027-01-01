/**
 * The kit configuration website (`/config` on the dashboard server).
 *
 * Same rules as the dashboard: no framework, no CDN, no build step, and no template literals in the
 * client code so the whole page can live in one `String.raw` string. All validation and all writes
 * happen server-side through `src/kits/config.ts` — the browser never decides what a valid kit is.
 */
export const CONFIG_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Kit configuration — PvP Skills Trainer</title>
<style>
  :root {
    --bg: #0f1218; --panel: #171c25; --panel2: #1f2632; --line: #2b3442;
    --text: #e8edf5; --muted: #93a1b5; --accent: #58c4ff; --good: #4ade80; --warn: #fbbf24; --bad: #f87171;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.45 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  header { position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
    padding: 10px 18px; background: rgba(15,18,24,.94); border-bottom: 1px solid var(--line); backdrop-filter: blur(6px); }
  header h1 { font-size: 16px; margin: 0; }
  header .sub { color: var(--muted); font-size: 12px; }
  header .spacer { flex: 1 1 40px; }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border: 1px solid var(--line);
    border-radius: 999px; font-size: 12px; color: var(--muted); max-width: 46ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pill b { color: var(--text); font-weight: 600; }
  button { font: inherit; color: var(--text); background: #121821; border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; cursor: pointer; }
  button:hover { border-color: #3b475c; }
  button.primary { background: linear-gradient(180deg, #1d6fa5, #14507a); border-color: #2a86c4; }
  button:disabled { opacity: .5; cursor: not-allowed; }
  input { font: inherit; color: var(--text); background: #121821; border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; }
  .shell { display: grid; grid-template-columns: 250px minmax(0, 1fr) 380px; gap: 14px; padding: 14px 18px 40px; align-items: start; }
  @media (max-width: 1180px) { .shell { grid-template-columns: 220px minmax(0, 1fr); } .side { grid-column: 1 / -1; } }
  @media (max-width: 760px) { .shell { grid-template-columns: 1fr; } }
  .panel { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; }
  .panel > h2 { margin: 0; padding: 10px 12px; font-size: 13px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted);
    border-bottom: 1px solid var(--line); }
  #kits { padding: 8px; display: grid; gap: 4px; max-height: calc(100vh - 190px); overflow: auto; }
  .kit { display: grid; gap: 2px; padding: 7px 9px; border-radius: 9px; border: 1px solid transparent; cursor: pointer; }
  .kit:hover { background: var(--panel2); }
  .kit.sel { background: var(--panel2); border-color: var(--accent); }
  .kit .n { font-size: 13px; }
  .kit .i { font-size: 11px; color: var(--muted); }
  .kit .tags { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 2px; }
  .tag { font-size: 10px; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); }
  .tag.mod { color: #0b1220; background: var(--accent); border-color: var(--accent); }
  .tag.dis { color: #0b1220; background: var(--warn); border-color: var(--warn); }
  .tag.err { color: #0b1220; background: var(--bad); border-color: var(--bad); }
  .tools { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--line); align-items: center; }
  .tools .grow { flex: 1 1 20px; }
  textarea { display: block; width: 100%; min-height: calc(100vh - 250px); border: 0; border-radius: 0 0 12px 12px; resize: vertical;
    background: #0c1117; color: #dbe7f5; padding: 14px; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    tab-size: 2; outline: none; }
  .side .tabs { display: flex; gap: 6px; padding: 8px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  .tabs button { font-size: 12px; padding: 4px 9px; }
  .tabs button.on { border-color: var(--accent); color: var(--text); background: #16222e; }
  .pane { padding: 12px; max-height: calc(100vh - 230px); overflow: auto; }
  .hidden { display: none !important; }
  .issue { display: grid; gap: 2px; padding: 7px 9px; border-radius: 8px; margin-bottom: 6px; background: var(--panel2);
    border-left: 3px solid var(--line); font-size: 12px; }
  .issue.error { border-left-color: var(--bad); }
  .issue.warning { border-left-color: var(--warn); }
  .issue .k { font-weight: 600; }
  .issue .m { color: var(--muted); }
  pre { margin: 0; white-space: pre-wrap; word-break: break-word; background: #0c1117; border: 1px solid var(--line);
    border-radius: 8px; padding: 10px; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .muted { color: var(--muted); font-size: 12px; }
  .good { color: var(--good); } .warn { color: var(--warn); } .bad { color: var(--bad); }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 5px 10px; font-size: 12px; margin: 0; }
  dt { color: var(--accent); font-family: ui-monospace, Menlo, monospace; }
  dd { margin: 0; color: var(--muted); }
  .toast { position: fixed; right: 14px; bottom: 14px; background: var(--panel2); border: 1px solid var(--line); border-radius: 10px;
    padding: 9px 13px; font-size: 13px; box-shadow: 0 10px 30px rgba(0,0,0,.45); max-width: 60ch; }
  .toast.ok { border-color: var(--good); } .toast.bad { border-color: var(--bad); }
</style>
</head>
<body>
<header>
  <h1>Kit configuration</h1>
  <span class="pill" id="pathPill">config: <b id="path">…</b></span>
  <span class="spacer"></span>
  <span class="pill" id="statePill">state: <b id="state">loading</b></span>
  <a href="/">&larr; dashboard</a>
  <button class="primary" id="saveBtn" title="Ctrl/Cmd+S">Save &amp; apply</button>
</header>

<div class="shell">
  <aside class="panel">
    <h2>Kits</h2>
    <div style="padding:8px 8px 0"><input id="search" placeholder="filter kits…" style="width:100%" /></div>
    <div id="kits"></div>
  </aside>

  <section class="panel">
    <div class="tools">
      <button id="validateBtn">Validate</button>
      <button id="formatBtn">Format</button>
      <button id="templateBtn">Insert template</button>
      <button id="downloadBtn">Download</button>
      <span class="grow"></span>
      <button id="reloadBtn">Reload from disk</button>
      <button id="resetBtn" title="write an empty config and apply the built-in catalogue">Reset</button>
    </div>
    <textarea id="editor" spellcheck="false" autocomplete="off"></textarea>
  </section>

  <aside class="panel side">
    <div class="tabs">
      <button id="tabProblems" class="on">Problems <span id="problemCount"></span></button>
      <button id="tabPreview">Preview</button>
      <button id="tabGuide">Schema</button>
    </div>
    <div class="pane" id="paneProblems"></div>
    <div class="pane hidden" id="panePreview"></div>
    <div class="pane hidden" id="paneGuide">
      <p class="muted">Top level: <code>{ "disabled": ["id", …], "kits": { "&lt;kitId&gt;": { …override } } }</code>.
      Objects merge with the built-in kit, arrays replace it. A kit that fails validation is never loaded —
      it disappears from the list and the reason shows in Problems.</p>
      <dl>
        <dt>name</dt><dd>string — display name</dd>
        <dt>description</dt><dd>string — one line shown on the dashboard</dd>
        <dt>difficulty</dt><dd>1-5</dd>
        <dt>category</dt><dd>mace · sword · axe · crystal · anchor · uhc · pot · smp · shield · bow · crossbow · trident · elytra · starter · custom</dd>
        <dt>strategy</dt><dd>sword · axe · mace · crystal · anchor · pot · uhc · shield · bow · crossbow · trident · elytra</dd>
        <dt>armour</dt><dd>{ head, chest, legs, feet } — item or <code>null</code> for none</dd>
        <dt>offhand</dt><dd>item, or omit</dd>
        <dt>hotbar</dt><dd>array of 0-9 items (index = slot)</dd>
        <dt>inventory</dt><dd>array of 0-27 items</dd>
        <dt>effects</dt><dd>[{ id, seconds, amplifier }]</dd>
        <dt>arenas</dt><dd>[arenaId] — see the dashboard world section</dd>
        <dt>drills</dt><dd>[drillId]</dd>
        <dt>item</dt><dd>{ id, count?, enchants?: [{ id, level }], potion?: { base: "&lt;variant&gt;", kind: "splash" | "lingering" | "drinkable" } }</dd>
      </dl>
      <p class="muted">Slot limits: 9 hotbar + 27 inventory. Stack sizes come from the 26.1 item registry, so
      <code>splash_potion x4</code> is refused before it becomes a command — one potion per slot. A potion
      names its variant in <code>base</code> and its form in <code>kind</code>:
      <code>{ "id": "splash_potion", "count": 1, "potion": { "base": "strong_healing", "kind": "splash" } }</code>.</p>
    </div>
  </aside>
</div>

<script>
(function () {
  'use strict';
  var state = { report: null, catalogue: [], selected: null, saved: '', path: '', tab: 'problems' };

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function api(url, body) {
    var options = body === undefined ? undefined : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    };
    return fetch(url, options).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { status: response.status, data: data };
      });
    });
  }
  function toast(text, kind) {
    var node = document.createElement('div');
    node.className = 'toast ' + (kind || '');
    node.textContent = text;
    document.body.appendChild(node);
    setTimeout(function () { node.remove(); }, 4200);
  }
  function markDirty() {
    var dirty = $('editor').value !== state.saved;
    $('state').textContent = dirty ? 'unsaved changes' : 'in sync with disk';
    $('state').className = dirty ? 'warn' : 'good';
  }

  function renderKits() {
    var filter = $('search').value.trim().toLowerCase();
    var report = state.report || { problems: [], overridden: [], disabled: [] };
    var bad = {};
    (report.problems || []).forEach(function (problem) {
      if (problem.severity === 'error') bad[problem.kit] = true;
    });
    var html = '';
    state.catalogue.forEach(function (kit) {
      if (filter && kit.id.toLowerCase().indexOf(filter) < 0 && kit.name.toLowerCase().indexOf(filter) < 0) return;
      var tags = '';
      if ((report.overridden || []).indexOf(kit.id) >= 0) tags += '<span class="tag mod">modified</span>';
      if ((report.disabled || []).indexOf(kit.id) >= 0) tags += '<span class="tag dis">disabled</span>';
      if (bad[kit.id]) tags += '<span class="tag err">invalid</span>';
      var cls = state.selected === kit.id ? 'kit sel' : 'kit';
      html += '<div class="' + cls + '" data-kit="' + esc(kit.id) + '">' +
        '<div class="n">' + esc(kit.name) + '</div>' +
        '<div class="i">' + esc(kit.id) + ' · ' + esc(kit.category) + ' · ' + esc(kit.difficulty) + '/5</div>' +
        (tags ? '<div class="tags">' + tags + '</div>' : '') +
        '</div>';
    });
    $('kits').innerHTML = html || '<p class="muted" style="padding:8px">no kit matches</p>';
  }

  function renderProblems() {
    var report = state.report;
    var pane = $('paneProblems');
    if (!report) { pane.innerHTML = '<p class="muted">validating…</p>'; return; }
    var problems = report.problems || [];
    $('problemCount').textContent = problems.length ? '(' + problems.length + ')' : '';
    if (!problems.length) {
      pane.innerHTML = '<p class="good">No problems. ' + (report.enabled || []).length +
        ' kits enabled' + ((report.overridden || []).length ? ', ' + report.overridden.length + ' modified' : '') +
        ((report.disabled || []).length ? ', ' + report.disabled.length + ' disabled' : '') + '.</p>';
      return;
    }
    pane.innerHTML = problems.map(function (problem) {
      return '<div class="issue ' + esc(problem.severity) + '">' +
        '<span class="k">' + esc(problem.kit) + '</span>' +
        '<span class="m">' + esc(problem.message) + '</span></div>';
    }).join('');
  }

  function renderPreview() {
    var pane = $('panePreview');
    if (!state.selected) { pane.innerHTML = '<p class="muted">Pick a kit on the left.</p>'; return; }
    pane.innerHTML = '<p class="muted">building preview…</p>';
    api('/api/config/preview', { text: $('editor').value, kitId: state.selected }).then(function (result) {
      if (result.status !== 200) {
        pane.innerHTML = '<p class="bad">' + esc(result.data.error || 'preview failed') + '</p>';
        return;
      }
      var detail = result.data.detail || {};
      var html = '<p class="muted">' + esc(detail.name) + ' — ' + esc((result.data.commands || []).length) + ' commands</p>';
      html += '<pre>' + esc((result.data.commands || []).join('\n')) + '</pre>';
      if (result.data.limitations) html += '<p class="muted" style="margin-top:10px">' + esc(result.data.limitations) + '</p>';
      pane.innerHTML = html;
    });
  }

  function validate() {
    return api('/api/config/validate', { text: $('editor').value }).then(function (result) {
      state.report = result.data.report || result.data;
      if (result.data.error && !(state.report.problems || []).length) {
        state.report.problems = [{ severity: 'error', kit: 'config', message: result.data.error }];
      }
      renderKits();
      renderProblems();
      markDirty();
      return state.report;
    });
  }

  function setTab(name) {
    state.tab = name;
    $('tabProblems').className = name === 'problems' ? 'on' : '';
    $('tabPreview').className = name === 'preview' ? 'on' : '';
    $('tabGuide').className = name === 'guide' ? 'on' : '';
    $('paneProblems').className = name === 'problems' ? 'pane' : 'pane hidden';
    $('panePreview').className = name === 'preview' ? 'pane' : 'pane hidden';
    $('paneGuide').className = name === 'guide' ? 'pane' : 'pane hidden';
    if (name === 'preview') renderPreview();
  }

  function load() {
    return api('/api/config').then(function (result) {
      var data = result.data || {};
      state.catalogue = data.catalogue || [];
      state.path = data.path || '';
      state.saved = data.text || '';
      state.report = data.report || null;
      $('path').textContent = state.path;
      $('editor').value = state.saved || ($('editor').value || '');
      renderKits();
      renderProblems();
      markDirty();
      return validate();
    });
  }

  function save() {
    $('saveBtn').disabled = true;
    api('/api/config/save', { text: $('editor').value, apply: true }).then(function (result) {
      $('saveBtn').disabled = false;
      if (result.status === 200) {
        state.saved = $('editor').value;
        state.report = result.data.report || state.report;
        markDirty();
        renderProblems();
        renderKits();
        toast('Saved to ' + result.data.path + (result.data.applied ? ' and applied to the running trainer' : ''), 'ok');
      } else {
        if (result.data.report) state.report = result.data.report;
        renderProblems();
        renderKits();
        setTab('problems');
        toast('Not saved: ' + (result.data.error || 'fix the errors first'), 'bad');
      }
    });
  }

  function wire() {
    $('editor').addEventListener('input', function () { markDirty(); });
    $('editor').addEventListener('keydown', function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); save(); }
      if (event.key === 'Tab') {
        event.preventDefault();
        var area = event.target, start = area.selectionStart, end = area.selectionEnd;
        area.value = area.value.slice(0, start) + '  ' + area.value.slice(end);
        area.selectionStart = area.selectionEnd = start + 2;
        markDirty();
      }
    });
    $('kits').addEventListener('click', function (event) {
      var row = event.target.closest ? event.target.closest('.kit') : null;
      if (!row) return;
      state.selected = row.getAttribute('data-kit');
      renderKits();
      setTab('preview');
    });
    $('search').addEventListener('input', renderKits);
    $('validateBtn').addEventListener('click', function () {
      validate().then(function (report) {
        toast((report && report.ok ? 'Valid' : 'Problems found') + ' — see the Problems tab', report && report.ok ? 'ok' : 'bad');
      });
    });
    $('formatBtn').addEventListener('click', function () {
      try {
        var parsed = JSON.parse($('editor').value || '{}');
        $('editor').value = JSON.stringify(parsed, null, 2) + '\n';
        markDirty();
        validate();
        toast('Formatted', 'ok');
      } catch (error) {
        toast('Cannot format: ' + error.message, 'bad');
      }
    });
    $('templateBtn').addEventListener('click', function () {
      if (!state.selected) { toast('Pick a kit first', 'bad'); return; }
      api('/api/config/template', { text: $('editor').value, kitId: state.selected }).then(function (result) {
        if (result.status !== 200) { toast(result.data.error || 'template failed', 'bad'); return; }
        $('editor').value = result.data.text;
        markDirty();
        validate();
        toast('Inserted a starter override for ' + state.selected, 'ok');
      });
    });
    $('downloadBtn').addEventListener('click', function () {
      var blob = new Blob([$('editor').value], { type: 'application/json' });
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'kits.json';
      link.click();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    });
    $('reloadBtn').addEventListener('click', function () {
      load().then(function () { toast('Reloaded from ' + state.path, 'ok'); });
    });
    $('resetBtn').addEventListener('click', function () {
      if (!confirm('Write an empty config (built-in catalogue) and apply it?')) return;
      api('/api/config/reset', {}).then(function (result) {
        if (result.status !== 200) { toast(result.data.error || 'reset failed', 'bad'); return; }
        $('editor').value = result.data.text || '{}\n';
        state.saved = $('editor').value;
        markDirty();
        validate();
        toast('Reset to the built-in catalogue', 'ok');
      });
    });
    $('saveBtn').addEventListener('click', save);
    $('tabProblems').addEventListener('click', function () { setTab('problems'); });
    $('tabPreview').addEventListener('click', function () { setTab('preview'); });
    $('tabGuide').addEventListener('click', function () { setTab('guide'); });
    window.addEventListener('beforeunload', function (event) {
      if ($('editor').value !== state.saved) { event.preventDefault(); event.returnValue = ''; }
    });
  }

  wire();
  load().catch(function (error) { toast('Cannot reach the server: ' + error.message, 'bad'); });
})();
</script>
</body>
</html>
`;
