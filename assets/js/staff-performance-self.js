/**
 * Staff portal: My Performance (KPIs, score, approvals for supervisors) and
 * Customer Complaints assigned to me. Loaded after staff-portal-app.js, whose
 * modal, DocFiles and escapeHtml helpers it uses.
 */
var MyPerformance = (function () {
  'use strict';
  var P = '/staff/me/performance', C = '/staff/me/service-complaints', U = HcsUI, esc = U.esc;
  var _month = U.thisMonth(), _card = null, _team = { kpis: [], tasks: [] }, _cases = [], _cats = {}, _case = null;
  var $ = function (id) { return document.getElementById(id); };
  var AREA = 'class="input" style="width:100%" rows="3" maxlength="1000"';
  var KS = { AUTOMATIC: ['Measured by HCS', 'b-blue'], OPEN: ['No result yet', 'b-amber'], SUBMITTED: ['Waiting for supervisor', 'b-amber'], VERIFIED: ['Verified', 'b-green'], RETURNED: ['Sent back', 'b-red'] };
  var CS = { NEW: ['New', 'b-red'], ASSIGNED: ['Assigned', 'b-amber'], UNDER_INVESTIGATION: ['Under investigation', 'b-blue'], RESOLVED: ['Resolved', 'b-green'], CLOSED: ['Closed', 'b-green'] };
  function badge(m, k) { return '<span class="badge ' + m[k][1] + '">' + m[k][0] + '</span>'; }
  function stat(l, v, h) { return '<div class="stat"><div class="stat-lbl">' + esc(l) + '</div><div class="stat-val">' + esc(v) + '</div>' + (h ? '<div class="task-due">' + esc(h) + '</div>' : '') + '</div>'; }
  function bar(v, cls) { return '<div class="pbar ' + (cls || '') + '"><span style="width:' + Math.max(0, Math.min(100, Number(v) || 0)) + '%"></span></div>'; }
  function files(list, key) { return list && list.length ? '<div data-pf="' + key + '" style="margin-top:6px">' + DocFiles.listHtml(list) + '</div>' : ''; }
  function bindFiles(root, find) { root.querySelectorAll('[data-pf]').forEach(function (el) { DocFiles.bind(el, find(el.dataset.pf)); }); }
  function setBadge(id, n) { var b = $(id); if (b) { b.textContent = String(n); b.style.display = n ? '' : 'none'; } }

  // ── Small form in the shared modal ──
  function form(o) {
    $('profile-modal-box').innerHTML = '<div class="oc-modal-error" id="pf-error"></div><h3>' + esc(o.title) + '</h3><div class="oc-modal-sub">' + esc(o.hint || '') + '</div>' +
      (o.value !== undefined ? '<div class="oc-field"><label for="pf-value">' + esc(o.valueLabel) + '</label><input class="input" style="width:100%" type="number" min="0" step="0.01" id="pf-value" value="' + (o.value == null ? '' : o.value) + '"></div>' : '') +
      '<div class="oc-field"><label for="pf-note">' + esc(o.noteLabel) + '</label><textarea ' + AREA + ' id="pf-note">' + esc(o.note || '') + '</textarea></div>' + (o.evidence ? '<div class="oc-field"><label>Evidence</label><div id="pf-files"></div></div>' : '') +
      '<div class="oc-modal-actions"><button class="btn btn-ghost btn-sm" id="pf-cancel">Cancel</button><button class="btn btn-gold btn-sm" id="pf-save">' + esc(o.button) + '</button></div>';
    var picker = o.evidence ? DocFiles.picker($('pf-files'), o.evidence) : null;
    var fail = function (m) { $('pf-error').textContent = m; $('pf-error').style.display = 'block'; };
    $('pf-cancel').onclick = function () { closeProfileModal(); if (picker) load(); };
    $('pf-save').onclick = async function () {
      var note = $('pf-note').value.trim(), v = $('pf-value') ? $('pf-value').value : undefined;
      if (v === '') return fail('Enter the result.');
      if (o.noteRequired && !note) return fail('Write a note first.');
      if (picker && picker.busy()) return fail('Wait for your files to finish uploading.');
      if (picker && picker.failedCount()) return fail('Some files did not upload. Retry or remove them first.');
      this.disabled = true;
      try { await o.save(note || undefined, v === undefined ? undefined : Number(v)); closeProfileModal(); await (o.reload || load)(); } catch (e) { fail(e.message); this.disabled = false; }
    };
    $('profile-modal-overlay').style.display = 'flex';
  }

  // ── My performance ──
  async function load() {
    try {
      var got = await Promise.all([HcsApi.get(P, { month: _month }), HcsApi.get(P + '/team')]);
      _card = got[0]; _team = got[1]; render();
    } catch (e) { $('performance').innerHTML = '<div class="card"><div class="card-b">' + esc(e.message) + '</div></div>'; }
  }
  function kpiHtml(k, locked) {
    var act = !locked && !k.metric && k.status !== 'VERIFIED' ? '<button class="btn btn-gold btn-sm" data-pact="result" data-id="' + k.id + '">' + (k.actual == null ? 'Add result' : 'Update result') + '</button>' : '';
    return '<div class="task"><div style="flex:1;min-width:0"><div class="task-title">' + esc(k.title) + ' ' + badge(KS, k.status) + '</div>' + (k.description ? '<div class="task-due">' + esc(k.description) + '</div>' : '') +
      '<div style="font-size:13px;margin-top:6px">Target ' + U.amount(k.target, k.unit) + (k.direction === 'LOWER_IS_BETTER' ? ' or less' : '') + ' · Actual ' + (k.noData ? 'nothing to measure yet' : U.amount(k.actual, k.unit)) + (k.achievedPercent == null ? '' : ' · ' + U.pct(k.achievedPercent) + ' achieved') + (k.outstanding ? ' · ' + U.amount(k.outstanding, k.unit) + ' to go' : '') + '</div>' + bar(k.achievedPercent, k.achievedPercent >= 100 ? 'green' : '') +
      '<div class="task-due">Weight ' + U.pct(k.weight) + ' · Due ' + U.date(k.deadline) + (k.supervisor ? ' · Supervisor: ' + esc(k.supervisor.name) : '') + '</div>' + (k.verifyNote ? '<div class="task-due">Supervisor said: ' + esc(k.verifyNote) + '</div>' : '') + (locked ? '' : files(k.evidence, k.id)) + '</div>' + act + '</div>';
  }
  function teamHtml() {
    var n = _team.kpis.length + _team.tasks.length;
    if (!n) return '';
    var who = function (s) { return esc(s.name) + (s.currentRole ? ', ' + esc(s.currentRole) : ''); };
    return '<div class="card mb4"><div class="card-h"><h3>Waiting for your approval</h3><span class="badge b-amber">' + n + '</span></div><div class="card-b">' + _team.kpis.map(function (k) {
      return '<div class="task"><div style="flex:1;min-width:0"><div class="task-title">' + esc(k.title) + '</div><div class="task-due">' + who(k.staff) + ' · ' + U.month(k.month) + '</div><div style="font-size:13px;margin-top:4px">Target ' + U.amount(k.target, k.unit) + ' · Result ' + U.amount(k.actual, k.unit) + '</div>' + (k.actualNote ? '<div class="task-due">' + esc(k.actualNote) + '</div>' : '') + files(k.evidence, 'k:' + k.id) + '</div><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-gold btn-sm" data-pact="verify" data-id="' + k.id + '">Verify</button><button class="btn btn-ghost btn-sm" data-pact="return" data-id="' + k.id + '">Send back</button></div></div>';
    }).join('') + _team.tasks.map(function (t) {
      return '<div class="task"><div style="flex:1;min-width:0"><div class="task-title">Task: ' + esc(t.title) + '</div><div class="task-due">' + who(t.targetStaff) + ' · Completed ' + U.date(t.completedAt) + (t.dueDate ? ', due ' + U.date(t.dueDate) : '') + '</div>' + (t.expectedDeliverable ? '<div class="task-due">Expected: ' + esc(t.expectedDeliverable) + '</div>' : '') + (t.successMeasure ? '<div class="task-due">Success is measured by: ' + esc(t.successMeasure) + '</div>' : '') + files(t.evidence, 't:' + t.id) + '</div><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-gold btn-sm" data-pact="approve-task" data-id="' + t.id + '">Approve</button><button class="btn btn-ghost btn-sm" data-pact="return-task" data-id="' + t.id + '">Send back</button></div></div>';
    }).join('') + '</div></div>';
  }
  function render() {
    var c = _card, locked = c.state === 'APPROVED';
    setBadge('performance-badge', _team.kpis.length + _team.tasks.length + c.kpis.filter(function (k) { return k.status === 'RETURNED'; }).length);
    $('performance').innerHTML = teamHtml() + '<div class="card mb4"><div class="card-h" style="gap:10px;flex-wrap:wrap"><h3>My score</h3><input type="month" class="input" style="width:auto" id="pf-month" aria-label="Month" value="' + _month + '"></div><div class="card-b"><div class="g3">' +
      stat('Monthly score', U.pct(c.score), locked ? 'Approved ' + U.date(c.approvedAt) : 'So far') + stat('KPI score', U.pct(c.kpiScore), U.pct(100 - c.taskWeight) + ' of the total') + stat('Task score', U.pct(c.taskScore), c.taskScore == null ? 'No scored tasks' : U.pct(c.taskWeight) + ' of the total') + '</div></div></div>' +
      '<div class="card mb4"><div class="card-h"><h3>My KPIs</h3></div><div class="card-b">' + (c.kpis.map(function (k) { return kpiHtml(k, locked); }).join('') || '<div class="task-due">No KPIs for this month yet.</div>') + '</div></div>' +
      (c.history.length ? '<div class="card"><div class="card-h"><h3>Approved scores</h3></div><div class="card-b">' + c.history.map(function (h) { return '<div style="display:flex;justify-content:space-between;font-size:13px"><span>' + U.month(h.month) + '</span><strong>' + U.pct(h.score) + '</strong></div>' + bar(h.score); }).join('') + '</div></div>' : '');
    $('pf-month').onchange = function () { _month = this.value || U.thisMonth(); load(); };
    bindFiles($('performance'), function (key) {
      var p = key.split(':');
      return (p[0] === 'k' ? _team.kpis.find(function (k) { return k.id === p[1]; }) : p[0] === 't' ? _team.tasks.find(function (t) { return t.id === p[1]; }) : c.kpis.find(function (k) { return k.id === key; })).evidence;
    });
  }
  function act(what, id) {
    var send = function (path, body) { return HcsApi.send('POST', P + '/team/' + path, body); }, k;
    if (what === 'result') {
      k = _card.kpis.find(function (x) { return x.id === id; });
      return form({ title: k.title, hint: 'Your supervisor checks the result before it counts.', value: k.actual, valueLabel: 'Your result', noteLabel: 'Note (optional)', note: k.actualNote, button: 'Send to supervisor',
        evidence: { uploadPath: P + '/kpis/' + id + '/evidence', existing: k.evidence, deferRemoval: false, onRemove: function (d) { return HcsApi.send('DELETE', P + '/kpis/' + id + '/evidence/' + d.id); }, hint: 'Up to ' + DocFiles.MAX_FILES + ' files.' },
        save: function (note, v) { return HcsApi.send('PUT', P + '/kpis/' + id + '/result', { actual: v, note: note }); } });
    }
    k = _team.kpis.find(function (x) { return x.id === id; }) || _team.tasks.find(function (x) { return x.id === id; });
    if (what === 'verify') return form({ title: 'Verify "' + k.title + '"', hint: 'Check the evidence first. If you change the result, say why.', value: k.actual, valueLabel: 'Result', noteLabel: 'Note', button: 'Verify', save: function (note, v) { return send('kpis/' + id + '/verify', { decision: 'VERIFY', actual: v, note: note }); } });
    if (what === 'return') return form({ title: 'Send back "' + k.title + '"', noteLabel: 'What needs correcting?', noteRequired: true, button: 'Send back', save: function (note) { return send('kpis/' + id + '/verify', { decision: 'RETURN', note: note }); } });
    if (what === 'approve-task') return form({ title: 'Approve "' + k.title + '"', noteLabel: 'Note (optional)', button: 'Approve', save: function (note) { return send('tasks/' + id + '/decision', { decision: 'APPROVE', note: note }); } });
    form({ title: 'Send back "' + k.title + '"', noteLabel: 'What is missing?', noteRequired: true, button: 'Send back', save: function (note) { return send('tasks/' + id + '/decision', { decision: 'RETURN', note: note }); } });
  }

  // ── Complaints I investigate ──
  async function loadComplaints() {
    try { var r = await HcsApi.get(C); _cases = r.cases; _cats = r.categories; } catch (e) { return console.error('Failed to load complaints', e); }
    var open = _cases.filter(function (c) { return c.status !== 'RESOLVED' && c.status !== 'CLOSED'; }).length;
    $('sb-nav-complaints').style.display = _cases.length ? '' : 'none'; setBadge('complaints-badge', open);
    if (!_case) renderCases();
  }
  function renderCases() {
    $('complaints').innerHTML = '<div class="card"><div class="card-h"><h3>Complaints you are investigating</h3></div><div class="card-b">' + (_cases.map(function (c) {
      return '<div class="task"><div style="flex:1;min-width:0"><div class="task-title">' + esc(c.code) + ' ' + badge(CS, c.status) + '</div><div class="task-due">' + esc(c.booking.services.join(', ')) + ' · ' + esc(c.branch ? c.branch.name : 'Home service') + ' · open for ' + U.hours(c.hours) + '</div></div><button class="btn btn-ghost btn-sm" data-pcase="' + c.id + '">Open</button></div>';
    }).join('') || '<div class="task-due">Nothing assigned to you.</div>') + '</div></div>';
  }
  async function openCase(id) { try { _case = await HcsApi.get(C + '/' + id); renderCase(); } catch (e) { alert(e.message); } }
  function renderCase() {
    var c = _case, done = c.status === 'RESOLVED' || c.status === 'CLOSED';
    var line = function (l, v) { return '<div style="margin-bottom:8px"><div class="task-due">' + l + '</div><div style="font-size:13px">' + v + '</div></div>'; };
    $('complaints').innerHTML = '<button class="btn btn-ghost btn-sm mb4" data-pcase="back">Back to list</button><div class="card"><div class="card-h"><h3>' + esc(c.code) + '</h3>' + badge(CS, c.status) + '</div><div class="card-b"><div class="g3">' +
      line('Customer', esc(c.customer.name) + (c.customer.phone ? ', ' + esc(c.customer.phone) : '')) + line('Booking', esc(c.booking.code)) + line('Completed', U.dateTime(c.booking.completedAt)) + line('Service', esc(c.booking.services.join(', '))) + line('Branch', esc(c.branch ? c.branch.name : 'Home service')) + line('Staff member', esc(c.staff ? c.staff.name : c.beautician ? c.beautician.name : 'Not assigned')) + '</div>' +
      line('What went wrong', '<span style="white-space:pre-wrap">' + esc(c.description) + '</span>') + files(c.photos, 'photos') + (c.resolution ? line('Resolution', esc(c.resolution)) : '') +
      (done ? '' : '<div class="oc-field" style="margin-top:14px"><label for="pc-cat">Category</label><select id="pc-cat"><option value="">Choose</option>' + Object.keys(_cats).map(function (k) { return '<option value="' + k + '"' + (k === c.category ? ' selected' : '') + '>' + esc(_cats[k]) + '</option>'; }).join('') + '</select></div><div class="oc-field"><label for="pc-note">Notes</label><textarea ' + AREA + ' id="pc-note" placeholder="Action taken, or how it was resolved"></textarea></div><div style="color:var(--red);font-size:13px;min-height:1.2em" id="pc-err" role="alert"></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-ghost btn-sm" data-pstep="action">Record action</button>' + (c.status === 'ASSIGNED' ? '<button class="btn btn-ghost btn-sm" data-pstep="UNDER_INVESTIGATION">Start investigation</button>' : '') + '<button class="btn btn-gold btn-sm" data-pstep="RESOLVED">Mark resolved</button></div>') +
      '<h3 style="font-size:14px;margin:20px 0 8px">History</h3>' + c.events.map(function (e) {
        var v = e.action === 'STATUS' ? CS[e.toValue][0] : e.action === 'CATEGORY' ? _cats[e.toValue] : e.action === 'ASSIGNED' ? e.toValue : '';
        return line(esc(e.actorName) + ' · ' + U.dateTime(e.createdAt), esc({ CREATED: 'Reported', ASSIGNED: 'Assigned', STATUS: 'Status changed', ACTION: 'Action taken', CATEGORY: 'Category set' }[e.action]) + (v ? ': ' + esc(v) : '') + (e.note ? '<br>' + esc(e.note) : ''));
      }).join('') + '</div></div>';
    bindFiles($('complaints'), function () { return c.photos; });
    if ($('pc-cat')) $('pc-cat').onchange = function () { if (this.value) step('PUT', 'category', { category: this.value }, true); };
  }
  async function step(method, path, body, keep) {
    var note = $('pc-note').value;
    try { _case = await HcsApi.send(method, C + '/' + _case.id + '/' + path, body); renderCase(); if (keep && $('pc-note')) $('pc-note').value = note; loadComplaints(); } catch (e) { $('pc-err').textContent = e.message; }
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-pact],[data-pcase],[data-pstep]'); if (!t) return;
    if (t.dataset.pact) return act(t.dataset.pact, t.dataset.id);
    if (t.dataset.pcase === 'back') { _case = null; return renderCases(); }
    if (t.dataset.pcase) return openCase(t.dataset.pcase);
    var note = $('pc-note').value.trim() || undefined;
    if (t.dataset.pstep !== 'action') return step('POST', 'status', { status: t.dataset.pstep, note: note });
    if (!note) { $('pc-err').textContent = 'Write what was done first.'; return; }
    step('POST', 'actions', { note: note });
  });
  return { load: load, loadComplaints: loadComplaints };
})();
