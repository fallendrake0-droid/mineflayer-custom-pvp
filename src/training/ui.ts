/**
 * The dashboard, as one self-contained page.
 *
 * No build step, no framework, no CDN: the page talks to the local JSON API only, so it works
 * offline and inside the preview sandbox. Client code avoids template literals so the whole page can
 * live in a single TS string without escaping soup.
 */
export const DASHBOARD_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Minecraft PvP Skills Trainer</title>
<style>
  :root {
    --bg: #0f1218; --panel: #171c25; --panel2: #1f2632; --line: #2b3442;
    --text: #e8edf5; --muted: #93a1b5; --accent: #58c4ff; --good: #4ade80; --warn: #fbbf24; --bad: #f87171;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.45 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  header { position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between;
    padding: 12px 20px; background: rgba(15,18,24,.92); border-bottom: 1px solid var(--line); backdrop-filter: blur(6px); }
  header h1 { font-size: 17px; margin: 0; letter-spacing: .2px; }
  header .sub { color: var(--muted); font-size: 12px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; font-size: 12px; color: var(--muted); }
  .pill b { color: var(--text); font-weight: 600; }
  main { padding: 18px 20px 64px; display: grid; gap: 18px; max-width: 1280px; margin: 0 auto; }
  section.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 16px; }
  section.panel > h2 { margin: 0 0 4px; font-size: 16px; }
  .desc { color: var(--muted); font-size: 13px; margin: 0 0 12px; }
  .grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
  .card { background: var(--panel2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: grid; gap: 8px; }
  .card h3 { margin: 0; font-size: 14px; }
  .card .meta { color: var(--muted); font-size: 12px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  label { font-size: 12px; color: var(--muted); display: grid; gap: 3px; }
  select, input, button { font: inherit; color: var(--text); background: #121821; border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; }
  button { cursor: pointer; }
  button.primary { background: linear-gradient(180deg, #1d6fa5, #14507a); border-color: #2a86c4; }
  button.stop { background: #4a1d21; border-color: #7f2b31; }
  button:disabled { opacity: .5; cursor: not-allowed; }
  .bar { height: 6px; background: #0c1117; border-radius: 999px; overflow: hidden; }
  .bar > span { display: block; height: 100%; background: var(--accent); }
  .stat-grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
  .stat { background: #121821; border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; }
  .stat span { display: block; color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  .stat b { font-size: 18px; }
  .live { border-color: var(--accent); }
  .good { color: var(--good); } .warn { color: var(--warn); } .bad { color: var(--bad); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 6px 4px; border-bottom: 1px solid var(--line); }
  th { color: var(--muted); font-weight: 500; }
  .history { display: flex; align-items: flex-end; gap: 3px; height: 70px; }
  .history > div { flex: 1; background: #2a6f9b; border-radius: 3px 3px 0 0; min-height: 2px; }
  .badge { display: inline-block; font-size: 11px; padding: 2px 7px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); }
  .badge.on { color: #0b1220; background: var(--good); border-color: var(--good); }
  .kv { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; font-size: 13px; }
  .kv div:nth-child(odd) { color: var(--muted); }
  .scroll { max-height: 260px; overflow: auto; }
  .toast { position: fixed; right: 16px; bottom: 16px; background: var(--panel2); border: 1px solid var(--line);
    padding: 10px 14px; border-radius: 10px; opacity: 0; transition: opacity .2s; pointer-events: none; max-width: 340px; }
  .toast.show { opacity: 1; }
  nav.tabs { display: flex; flex-wrap: wrap; gap: 6px; }
  nav.tabs a { color: var(--muted); text-decoration: none; font-size: 12px; border: 1px solid var(--line); border-radius: 999px; padding: 4px 10px; }
  nav.tabs a:hover { color: var(--text); border-color: var(--accent); }
  @media (max-width: 620px) { main { padding: 12px; } section.panel { padding: 12px; } header { padding: 10px 12px; } }
</style>
</head>
<body>
<header>
  <div>
    <h1>Minecraft PvP Skills Trainer</h1>
    <div class="sub" id="mode-line">connecting…</div>
  </div>
  <div class="row" id="headline"></div>
  <nav class="tabs" id="tabs"></nav>
</header>
<main id="app">
  <section class="panel" id="live-panel" hidden>
    <h2>Live session</h2>
    <p class="desc" id="live-title"></p>
    <div class="bar"><span id="live-progress" style="width:0%"></span></div>
    <div class="stat-grid" id="live-stats" style="margin-top:12px"></div>
  </section>
  <div id="sections"></div>
</main>
<div class="toast" id="toast"></div>
<script>
(function () {
  var state = null;
  var busy = false;

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) for (var key in attrs) {
      if (key === 'class') node.className = attrs[key];
      else if (key === 'text') node.textContent = attrs[key];
      else if (key.indexOf('on') === 0) node.addEventListener(key.slice(2), attrs[key]);
      else if (key === 'html') node.innerHTML = attrs[key];
      else node.setAttribute(key, attrs[key]);
    }
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }

  function toast(message) {
    var box = document.getElementById('toast');
    box.textContent = message;
    box.className = 'toast show';
    clearTimeout(box._timer);
    box._timer = setTimeout(function () { box.className = 'toast'; }, 3200);
  }

  function api(path, options) {
    return fetch(path, Object.assign({ headers: { 'content-type': 'application/json' } }, options || {}))
      .then(function (response) { return response.json().then(function (body) { return { ok: response.ok, body: body }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.body && result.body.error ? result.body.error : 'request failed');
        return result.body;
      });
  }

  function difficultySelect(value) {
    var select = el('select', { name: 'difficulty' });
    ['1 Beginner', '2 Intermediate', '3 Advanced', '4 Expert', '5 Insane'].forEach(function (label, index) {
      var option = el('option', { value: String(index + 1), text: label });
      if (index + 1 === Number(value)) option.selected = true;
      select.appendChild(option);
    });
    return select;
  }

  function modeSelect(drill) {
    var select = el('select', { name: 'mode' });
    (drill.modes && drill.modes.length ? drill.modes : ['default']).forEach(function (mode) {
      var option = el('option', { value: mode, text: mode });
      if (mode === drill.defaultMode) option.selected = true;
      select.appendChild(option);
    });
    return select;
  }

  function durationSelect(defaultTicks) {
    var select = el('select', { name: 'duration' });
    [[600, '30 s'], [1200, '60 s'], [1800, '90 s'], [2400, '2 min'], [3600, '3 min']].forEach(function (pair) {
      var option = el('option', { value: String(pair[0]), text: pair[1] });
      if (pair[0] === defaultTicks) option.selected = true;
      select.appendChild(option);
    });
    return select;
  }

  function drillCard(drill, section) {
    var mode = modeSelect(drill);
    var difficulty = difficultySelect(section.recommendedDifficulty || 3);
    var duration = durationSelect(drill.defaultDurationTicks);
    var best = state.profile.personalBests.filter(function (entry) { return entry.drillId === drill.id; })[0];
    var startButton = el('button', {
      class: 'primary',
      text: 'Start',
      onclick: function () {
        if (busy) return;
        busy = true;
        api('/api/start', {
          method: 'POST',
          body: JSON.stringify({ drillId: drill.id, mode: mode.value, difficulty: Number(difficulty.value), durationTicks: Number(duration.value) })
        }).then(refresh).catch(function (error) { toast(error.message); }).then(function () { busy = false; });
      }
    });
    var requiresServer = section.available === false;
    if (requiresServer) startButton.disabled = true;
    return el('div', { class: 'card' }, [
      el('h3', { text: drill.name }),
      requiresServer ? el('span', { class: 'badge', text: 'needs a server with terrain/rails' }) : null,
      el('div', { class: 'meta', text: drill.description }),
      el('div', { class: 'row' }, [el('span', { class: 'badge', text: 'focus: ' + drill.focus.join(', ') })]),
      el('div', { class: 'row' }, [el('label', { text: 'mode' }, [mode]), el('label', { text: 'difficulty' }, [difficulty]), el('label', { text: 'length' }, [duration])]),
      el('div', { class: 'row' }, [
        startButton,
        el('span', { class: 'badge' + (best ? ' on' : ''), text: best ? 'PB ' + best.score.toFixed(0) : 'no PB yet' })
      ])
    ]);
  }

  function sectionPanel(section) {
    var body = el('div', { class: 'grid' }, section.drills.map(function (drill) { return drillCard(drill, section); }));
    var summary = el('p', { class: 'desc', text: section.best ? 'Best score ' + section.best.toFixed(0) + ' · recommended difficulty ' + section.recommendedDifficulty : 'Recommended difficulty ' + section.recommendedDifficulty });
    var extra = null;
    if (section.key === 'statistics') extra = statistics();
    if (section.key === 'progression') extra = progression();
    if (section.key === 'custom') extra = customSection();
    if (section.key === 'world') extra = worldSection();
    if (section.key === 'config') extra = configSection();
    if (section.key === 'bot') extra = el('div', null, [kitSection(), botSection()]);
    return el('section', { class: 'panel', id: 'sec-' + section.key }, [
      el('h2', { text: section.title }),
      section.drills.length ? summary : null,
      section.drills.length ? body : null,
      extra
    ]);
  }

  function statistics() {
    var sessions = state.profile.sessions;
    var rows = state.profile.personalBests.slice(0, 12).map(function (entry) {
      return el('tr', null, [el('td', { text: entry.drillId }), el('td', { text: entry.score.toFixed(0) })]);
    });
    var history = el('div', { class: 'history' });
    var points = state.history.slice(-40);
    var max = Math.max.apply(null, points.map(function (p) { return p.score; }).concat([1]));
    points.forEach(function (point) {
      var bar = el('div', { title: point.drillId + ': ' + point.score.toFixed(0) });
      bar.style.height = Math.max(2, Math.round((point.score / max) * 100)) + '%';
      history.appendChild(bar);
    });
    return el('div', null, [
      el('div', { class: 'stat-grid' }, [
        el('div', { class: 'stat' }, [el('span', { text: 'sessions' }), el('b', { text: String(sessions) })]),
        el('div', { class: 'stat' }, [el('span', { text: 'minutes' }), el('b', { text: String(state.profile.minutes) })]),
        el('div', { class: 'stat' }, [el('span', { text: 'total xp' }), el('b', { text: String(state.profile.xp) })]),
        el('div', { class: 'stat' }, [el('span', { text: 'streak' }), el('b', { text: state.profile.streak.current + ' / ' + state.profile.streak.best })])
      ]),
      el('h3', { text: 'Score history' }),
      points.length ? history : el('p', { class: 'desc', text: 'No sessions yet — start a drill above.' }),
      el('h3', { text: 'Personal bests' }),
      el('table', null, [el('thead', null, [el('tr', null, [el('th', { text: 'drill' }), el('th', { text: 'best score' })])]), el('tbody', null, rows)])
    ]);
  }

  function progression() {
    var level = state.profile.level;
    var skills = state.skills.map(function (skill) {
      return el('div', { class: 'card' }, [
        el('div', { class: 'row' }, [el('h3', { text: skill.label }), el('span', { class: 'badge' + (skill.average >= 75 ? ' on' : ''), text: skill.average.toFixed(1) })]),
        el('div', { class: 'bar' }, [el('span', { style: 'width:' + Math.min(100, skill.average) + '%' })]),
        el('div', { class: 'meta', text: 'best ' + skill.best.toFixed(0) + ' · ' + skill.sessions + ' sessions · trend ' + (skill.trend >= 0 ? '+' : '') + skill.trend })
      ]);
    });
    var achievements = state.profile.achievements.map(function (achievement) {
      return el('div', { class: 'row' }, [
        el('span', { class: 'badge' + (achievement.unlockedAt ? ' on' : ''), text: achievement.unlockedAt ? 'unlocked' : 'locked' }),
        el('span', { text: achievement.name + ' — ' + achievement.description })
      ]);
    });
    var challenges = state.profile.challenges.daily.concat(state.profile.challenges.weekly).map(function (challenge) {
      return el('div', { class: 'row' }, [
        el('span', { class: 'badge' + (challenge.completed ? ' on' : ''), text: challenge.period }),
        el('span', { text: challenge.label + ' · ' + challenge.progress + '/' + challenge.target })
      ]);
    });
    var recommendations = state.recommendations.map(function (item) {
      var button = el('button', {
        class: 'primary',
        text: 'Start',
        onclick: function () {
          api('/api/start', { method: 'POST', body: JSON.stringify({ drillId: item.drillId, difficulty: item.difficulty }) })
            .then(refresh).catch(function (error) { toast(error.message); });
        }
      });
      return el('div', { class: 'card' }, [el('h3', { text: item.name }), el('div', { class: 'meta', text: item.reason }), button]);
    });
    return el('div', null, [
      el('div', { class: 'stat-grid' }, [
        el('div', { class: 'stat' }, [el('span', { text: 'level' }), el('b', { text: String(level.level) })]),
        el('div', { class: 'stat' }, [el('span', { text: 'xp into level' }), el('b', { text: level.xp + ' / ' + level.xpForNext })]),
        el('div', { class: 'stat' }, [el('span', { text: 'best streak' }), el('b', { text: String(state.profile.streak.best) })])
      ]),
      el('div', { class: 'bar' }, [el('span', { style: 'width:' + Math.round(level.progress * 100) + '%' })]),
      el('h3', { text: 'Recommended next' }),
      el('div', { class: 'grid' }, recommendations),
      el('h3', { text: 'Skills' }),
      el('div', { class: 'grid' }, skills),
      el('h3', { text: 'Challenges' }),
      el('div', { class: 'scroll' }, challenges.length ? challenges : [el('p', { class: 'desc', text: 'Challenges appear after your first session.' })]),
      el('h3', { text: 'Achievements' }),
      el('div', { class: 'scroll' }, achievements)
    ]);
  }

  function customDrillForm() {
    var drillSelect = el('select', { name: 'custom-drill' });
    (state.drills || []).forEach(function (drill) {
      drillSelect.appendChild(el('option', { value: drill.id, text: drill.name }));
    });
    var duration = el('input', { type: 'number', min: '100', step: '100', value: '600', name: 'custom-duration' });
    var target = el('input', { type: 'number', min: '0', max: '100', step: '5', value: '0', name: 'custom-target' });
    var attempts = el('input', { type: 'number', min: '0', step: '5', value: '0', name: 'custom-attempts' });
    var start = el('button', {
      class: 'primary',
      text: 'Start custom drill',
      onclick: function () {
        api('/api/start', {
          method: 'POST',
          body: JSON.stringify({
            drillId: drillSelect.value,
            durationTicks: Number(duration.value) || 600,
            targetScore: Number(target.value) || 0,
            maxAttempts: Number(attempts.value) || 0
          })
        }).then(refresh).catch(function (error) { toast(error.message); });
      }
    });
    return el('div', { class: 'card' }, [
      el('h3', { text: 'Custom drill' }),
      el('div', { class: 'meta', text: 'Pick a base drill and set your own duration, attempt limit or score target.' }),
      el('div', { class: 'row' }, [el('label', { text: 'drill' }, [drillSelect]), el('label', { text: 'ticks' }, [duration]), el('label', { text: 'target score' }, [target]), el('label', { text: 'attempts' }, [attempts])]),
      start
    ]);
  }

  function customSection() {
    var routineName = el('input', { placeholder: 'Warm-up routine', name: 'routine-name' });
    var steps = el('input', { placeholder: 'aim,spacing,combo', name: 'routine-steps' });
    var create = el('button', {
      class: 'primary',
      text: 'Save routine',
      onclick: function () {
        var list = steps.value.split(',').map(function (part) { return part.trim(); }).filter(Boolean).map(function (drillId) { return { drillId: drillId }; });
        api('/api/routines', { method: 'POST', body: JSON.stringify({ name: routineName.value || 'Routine', steps: list }) })
          .then(refresh).catch(function (error) { toast(error.message); });
      }
    });
    var routines = (state.routines || []).map(function (routine) {
      return el('div', { class: 'card' }, [
        el('h3', { text: routine.name }),
        el('div', { class: 'meta', text: routine.steps.map(function (step) { return step.drillId; }).join(' → ') }),
        el('button', {
          class: 'primary',
          text: 'Run routine',
          onclick: function () { api('/api/routines/' + routine.id + '/start', { method: 'POST' }).then(refresh).catch(function (error) { toast(error.message); }); }
        })
      ]);
    });
    return el('div', null, [
      customDrillForm(),
      el('h3', { text: 'Custom routines' }),
      el('p', { class: 'desc', text: 'Chain drills into a routine. Each step runs after the previous one finishes.' }),
      el('div', { class: 'row' }, [routineName, steps, create]),
      el('div', { class: 'grid' }, routines)
    ]);
  }

  function worldAction(action, payload) {
    return api('/api/world', { method: 'POST', body: JSON.stringify(Object.assign({ action: action }, payload || {})) })
      .then(function (body) {
        toast(body.action ? body.action.detail : action);
        return refresh();
      })
      .catch(function (error) {
        toast(error.message);
        return refresh();
      });
  }

  function worldButton(label, action, payload, enabled) {
    return el('button', {
      class: 'primary',
      text: label,
      disabled: enabled ? undefined : 'disabled',
      title: enabled ? label : 'requires a live server connection with operator rights',
      onclick: function () { worldAction(action, payload); }
    });
  }

  function worldSection() {
    var world = state.world;
    var status = el('div', { class: 'card' }, [
      el('h3', { text: 'World connection' }),
      el('div', { class: 'badge' + (world.linked ? ' on' : ''), text: world.linked ? 'live command blocks' : 'offline — sandbox only' }),
      el('div', { class: 'meta', text: world.connection }),
      el('p', { class: 'desc', text: 'These buttons send the data pack functions generated by src/world (the same ones the map ships with). Offline they refuse to send anything and say so — no world command is faked.' }),
      el('p', { class: 'desc', text: 'Each arena row has Stage: teleport you in, reset that arena and hand out its kit, in one go. Starting a drill with staging enabled does the same automatically.' })
    ]);
    var general = el('div', { class: 'card' }, [
      el('h3', { text: 'General' }),
      el('div', { class: 'row' }, [
        worldButton('Return to hub', 'hub', {}, world.linked),
        worldButton('Reset all arenas', 'resetAll', {}, world.linked),
        worldButton('Start reaction drill', 'reaction', {}, world.linked),
        worldButton('Start final exam', 'exam', {}, world.linked),
        worldButton('Verify build', 'verify', {}, world.linked),
        worldButton('Rebuild academy', 'rebuild', {}, world.linked)
      ])
    ]);
    var kitRow = el('div', { class: 'row' }, world.kits.map(function (kit) {
      return worldButton('kit: ' + kit, 'kit', { kitId: kit }, world.linked);
    }));
    var arenas = (world.arenas || []).map(function (arena) {
      return el('div', { class: 'card' }, [
        el('div', { class: 'row' }, [el('h3', { text: arena.name }), el('span', { class: 'badge', text: arena.id })]),
        el('div', { class: 'meta', text: arena.summary }),
        el('div', { class: 'meta', text: 'drills: ' + (arena.drills.join(', ') || '—') + ' · kit: ' + arena.kit }),
        el('div', { class: 'row' }, [
          worldButton('Stage (teleport + reset + kit)', 'stage', { arenaId: arena.id }, world.linked),
          worldButton('Teleport', 'teleport', { arenaId: arena.id }, world.linked),
          worldButton('Reset arena', 'reset', { arenaId: arena.id }, world.linked)
        ]),
        el('code', { text: '/' + arena.teleport })
      ]);
    });
    var log = (world.log || []).slice().reverse().map(function (entry) {
      return el('div', { class: 'row' }, [
        el('span', { class: 'badge' + (entry.ok ? ' on' : ''), text: entry.ok ? 'sent' : 'refused' }),
        el('span', { text: entry.command + ' — ' + entry.detail })
      ]);
    });
    return el('div', null, [
      status,
      general,
      el('h3', { text: 'Kits' }),
      kitRow,
      el('h3', { text: 'Arenas in the generated world' }),
      el('div', { class: 'grid' }, arenas),
      el('h3', { text: 'Command log' }),
      log.length ? el('div', null, log) : el('p', { class: 'desc', text: 'No world commands yet.' })
    ]);
  }

  function kitSection() {
    var bot = state.bot || {};
    var kits = bot.kits || [];
    var selected = bot.kit;
    var detail = bot.kitDetail;
    function select(kitId, personality, difficulty) {
      return api('/api/kit', {
        method: 'POST',
        body: JSON.stringify({ kitId: kitId, personality: personality, difficulty: difficulty })
      })
        .then(refresh)
        .catch(function (error) { toast(error.message); refresh(); });
    }
    var personalityRow = el('div', { class: 'row' }, (bot.personalities || []).map(function (entry) {
      return el('button', {
        class: entry.id === bot.personality ? 'primary' : '',
        text: entry.name,
        title: entry.description,
        onclick: function () { select(selected || (kits.length ? kits[0].id : null), entry.id, null); }
      });
    }));
    var difficultyRow = el('div', { class: 'row' }, (bot.difficulties || []).map(function (entry) {
      return el('button', {
        text: entry.name + ' (L' + entry.level + ')',
        title: entry.description,
        onclick: function () { select(selected || (kits.length ? kits[0].id : null), null, entry.id); }
      });
    }));
    var cards = kits.map(function (kit) {
      var isOn = selected === kit.id;
      var stars = '★★★★★'.slice(0, kit.difficulty) + '☆☆☆☆☆'.slice(0, 5 - kit.difficulty);
      return el('div', { class: 'card' + (isOn ? ' live' : '') }, [
        el('div', { class: 'row' }, [
          el('h3', { text: kit.name }),
          el('span', { class: 'badge' + (isOn ? ' on' : ''), text: isOn ? 'equipped' : stars })
        ]),
        el('div', { class: 'meta', text: kit.description }),
        el('div', { class: 'meta', text: 'category ' + kit.category + ' · ' + kit.items + ' slots · arenas ' + (kit.arenas.join(', ') || 'none') }),
        el('div', { class: 'meta', text: 'offhand: ' + (kit.offhand || '—') }),
        el('div', { class: 'meta', text: 'hotbar: ' + (kit.hotbar.slice(0, 5).join(' | ') || '—') }),
        kit.limitations ? el('div', { class: 'meta', text: 'limitation: ' + kit.limitations }) : null,
        el('div', { class: 'row' }, [
          el('button', {
            class: 'primary',
            text: isOn ? 'Re-apply kit' : 'Select kit',
            onclick: function () { select(kit.id, null, null); }
          }),
          el('button', {
            text: 'Stage in arena',
            disabled: !(state.world && state.world.linked),
            title: state.world && state.world.linked ? 'teleport, reset and hand out this kit' : 'needs a live server connection',
            onclick: function () {
              worldAction('stage', { arenaId: (kit.arenas[0] || 'bot') }).then(refresh).catch(function (error) { toast(error.message); });
            }
          })
        ])
      ]);
    });
    return el('div', null, [
      el('div', { class: 'card' }, [
        el('h3', { text: 'Kit selection' }),
        el('div', { class: 'meta', text: selected ? 'Selected: ' + selected + ' — the bot uses this kit\'s strategy.' : 'No kit selected: the bot uses its default loadout.' }),
        bot.kitProblem ? el('div', { class: 'meta', text: 'Problem: ' + bot.kitProblem }) : null,
        el('div', { class: 'row' }, [
          el('button', { text: 'Clear selection', onclick: function () { select(null, null, null); } }),
          el('a', { class: 'pill', href: '/config', text: 'Edit kits →' })
        ]),
        el('h4', { text: 'Personality' }),
        personalityRow,
        el('h4', { text: 'Difficulty (never changes damage or gear)' }),
        difficultyRow,
        detail ? el('div', { class: 'stat-grid' }, [
          el('div', { class: 'stat' }, [el('span', { text: 'armour' }), el('b', { text: String(detail.armour.length) + ' pieces' })]),
          el('div', { class: 'stat' }, [el('span', { text: 'drills' }), el('b', { text: detail.drills.join(', ') || '—' })]),
          el('div', { class: 'stat' }, [el('span', { text: 'strategy' }), el('b', { text: detail.category })])
        ]) : null
      ]),
      el('div', { class: 'grid' }, cards)
    ]);
  }

  function botSection() {
    var bot = state.bot;
    var cards = (bot.profiles || []).map(function (profile) {
      return el('div', { class: 'card' }, [
        el('div', { class: 'row' }, [
          el('h3', { text: profile.name }),
          el('span', { class: 'badge' + (bot.active === profile.id ? ' on' : ''), text: bot.active === profile.id ? 'selected' : 'available' })
        ]),
        el('div', { class: 'meta', text: profile.description }),
        el('div', { class: 'meta', text: 'aggression ' + profile.aggression.toFixed(2) + ' · id ' + profile.id }),
        el('div', { class: 'row' }, [
          el('button', {
            class: 'primary',
            text: 'Use this opponent',
            onclick: function () {
              api('/api/settings', { method: 'POST', body: JSON.stringify({ opponentProfile: profile.id }) })
                .then(refresh).catch(function (error) { toast(error.message); });
            }
          }),
          el('button', {
            text: 'Start bot arena warm-up',
            onclick: function () {
              api('/api/start', { method: 'POST', body: JSON.stringify({ drillId: 'combo', durationTicks: 1200, opponentProfile: profile.id }) })
                .then(refresh).catch(function (error) { toast(error.message); });
            }
          })
        ])
      ]);
    });
    var caps = Object.keys(bot.capabilities || {}).map(function (key) {
      return el('div', { class: 'stat' }, [el('span', { text: key }), el('b', { text: String(bot.capabilities[key]) })]);
    });
    return el('div', null, [
      el('div', { class: 'card' }, [
        el('h3', { text: 'Opponent engine' }),
        el('div', { class: 'meta', text: bot.simulated ? 'Sandbox opponents: legitimate client-side actions only, configurable reaction time and aim error.' : 'Live opponents: a real mineflayer bot on your server, same directive system.' }),
        el('div', { class: 'stat-grid' }, caps)
      ]),
      el('div', { class: 'grid' }, cards)
    ]);
  }

  function configSection() {
    var settings = state.settings || {};
    var difficulty = difficultySelect(String(settings.difficulty || 3));
    var apply = el('button', {
      class: 'primary',
      text: 'Save settings',
      onclick: function () {
        api('/api/settings', { method: 'POST', body: JSON.stringify({ difficulty: Number(difficulty.value) }) })
          .then(function () { toast('settings saved'); return refresh(); })
          .catch(function (error) { toast(error.message); });
      }
    });
    var wipe = el('button', {
      class: 'stop',
      text: 'Wipe all progress',
      onclick: function () {
        if (!window.confirm('Delete every stored session, XP and achievement?')) return;
        api('/api/reset', { method: 'POST', body: JSON.stringify({ confirm: true }) })
          .then(function () { toast('progress wiped'); return refresh(); })
          .catch(function (error) { toast(error.message); });
      }
    });
    return el('div', null, [
      el('div', { class: 'card' }, [
        el('h3', { text: 'Training configuration' }),
        el('div', { class: 'row' }, [el('label', { text: 'difficulty' }, [difficulty]), apply]),
        el('div', { class: 'meta', text: 'default opponent: ' + (settings.opponentProfile || 'adaptive') + ' · mode: ' + (state.simulated ? 'sandbox (simulated learner)' : 'live (real player)') })
      ]),
      el('div', { class: 'card' }, [
        el('h3', { text: 'Where the numbers come from' }),
        el('p', { class: 'desc', text: 'Sessions are stored in a local JSON store; xp is derived from session score, duration and difficulty. In-world scoreboards only count what vanilla commands can observe (dummy hits, kills, deaths, jumps, sprint distance, damage, reaction/exam timers); swings, combos and critical hits are measured by the trainer from real client events.' }),
        el('div', { class: 'meta', text: 'dashboard ' + location.host + ' · store ' + (settings.opponentProfile ? 'json' : 'json') })
      ]),
      el('div', { class: 'card' }, [el('h3', { text: 'Danger zone' }), el('p', { class: 'desc', text: 'Wiping deletes local progress only; it never touches the Minecraft world or your builds.' }), wipe])
    ]);
  }

  function renderLive() {
    var panel = document.getElementById('live-panel');
    if (!state.active) { panel.hidden = true; return; }
    panel.hidden = false;
    panel.classList.add('live');
    document.getElementById('live-title').textContent = state.active.drillName + ' · ' + state.active.mode + ' · difficulty ' + state.active.difficulty + (state.active.simulated ? ' · simulated learner' : '');
    var progress = Math.min(100, Math.round((state.active.elapsedTicks / Math.max(1, state.active.durationTicks)) * 100));
    document.getElementById('live-progress').style.width = progress + '%';
    var metrics = state.active.snapshot;
    var stats = [
      ['score', metrics ? metrics.score.toFixed(1) : '—'],
      ['attempts', metrics ? String(metrics.metrics.attempts) : '0'],
      ['hits', metrics ? String(metrics.metrics.hits) : '0'],
      ['accuracy', metrics ? Math.round(metrics.metrics.accuracy * 100) + '%' : '0%'],
      ['damage dealt', metrics ? metrics.metrics.damageDealt : 0],
      ['damage taken', metrics ? metrics.metrics.damageTaken : 0]
    ];
    var host = document.getElementById('live-stats');
    host.innerHTML = '';
    stats.forEach(function (pair) {
      host.appendChild(el('div', { class: 'stat' }, [el('span', { text: pair[0] }), el('b', { text: String(pair[1]) })]));
    });
    var extraKeys = metrics ? Object.keys(metrics.metrics.extra).slice(0, 8) : [];
    extraKeys.forEach(function (key) {
      host.appendChild(el('div', { class: 'stat' }, [el('span', { text: key }), el('b', { text: String(metrics.metrics.extra[key]) })]));
    });
  }

  function renderHeadline() {
    var line = document.getElementById('headline');
    line.innerHTML = '';
    var level = state.profile.level;
    line.appendChild(el('span', { class: 'pill' }, [el('b', { text: 'Lv ' + level.level }), document.createTextNode(level.xp + '/' + level.xpForNext + ' xp')]));
    line.appendChild(el('span', { class: 'pill' }, [el('b', { text: state.profile.sessions + ' sessions' })]));
    line.appendChild(el('span', { class: 'pill' }, [el('b', { text: 'streak ' + state.profile.streak.current })]));
    if (state.active) {
      line.appendChild(el('button', { class: 'stop', text: 'Stop session', onclick: function () {
        api('/api/stop', { method: 'POST' }).then(refresh).catch(function (error) { toast(error.message); });
      } }));
    }
    document.getElementById('mode-line').textContent = state.simulated
      ? 'Sandbox mode — a simulated learner stands in for you; results are marked simulated. Connect a bot for live training.'
      : 'Live mode — measuring your real player entity.';
  }

  function renderTabs() {
    var tabs = document.getElementById('tabs');
    tabs.innerHTML = '';
    state.sections.forEach(function (section) {
      tabs.appendChild(el('a', { href: '#sec-' + section.key, text: section.title }));
    });
  }

  function render() {
    renderHeadline();
    renderTabs();
    renderLive();
    var host = document.getElementById('sections');
    host.innerHTML = '';
    state.sections.forEach(function (section) { host.appendChild(sectionPanel(section)); });
    var stats = state.lastResult;
    if (stats) toast('Last session: ' + stats.drillName + ' — score ' + stats.score.toFixed(1) + ' (' + stats.status + ')');
  }

  function refresh() {
    return api('/api/state').then(function (body) {
      state = body;
      render();
    }).catch(function (error) { toast(error.message); });
  }

  refresh();
  setInterval(refresh, 1000);
})();
</script>
</body>
</html>`;
