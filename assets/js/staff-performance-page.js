/** Performance & KPIs page (staff-performance.html). */
(function () {
    'use strict';
    var bootstrap = window.tabler.bootstrap, U = HcsUI, esc = U.esc, B = '/admin/performance';
    var P = { read: 'performance:read', kpis: 'performance:manage_kpis', verify: 'performance:verify', approve: 'performance:approve_scores', policy: 'performance:manage_policy', approvePolicy: 'performance:approve_policy' };
    var STATE = { NO_KPIS: ['No KPIs yet', 'bg-secondary-lt'], IN_PROGRESS: ['In progress', 'bg-yellow-lt'], READY: ['Ready to approve', 'bg-blue-lt'], APPROVED: ['Approved', 'bg-green-lt'] };
    var KSTATE = { AUTOMATIC: ['Measured by HCS', 'bg-azure-lt'], OPEN: ['No result yet', 'bg-secondary-lt'], SUBMITTED: ['To verify', 'bg-yellow-lt'], VERIFIED: ['Verified', 'bg-green-lt'], RETURNED: ['Sent back', 'bg-red-lt'] };
    var _tab = 'overview', _dash = null, _card = null, _metrics = [], _staff = [], _editing = null, _policies = null, _policyEdit = null, _seq = 0;
    var $ = function (id) { return document.getElementById(id); };
    var can = function (p) { return RBAC.can(p); };
    var badge = function (m, k) { var x = m[k] || [k, 'bg-secondary-lt']; return '<span class="badge ' + x[1] + '">' + esc(x[0]) + '</span>'; };
    var panel = function (n) { return document.querySelector('[data-panel="' + n + '"]'); };
    var ok = function (m) { U.alert($('page-alert'), m, 'success'); setTimeout(function () { U.alert($('page-alert')); }, 5000); };
    var modal = function (id) { return bootstrap.Modal.getOrCreateInstance($(id)); };

    async function load() {
        var seq = ++_seq;
        U.alert($('page-alert'));
        try {
            if (_tab === 'policy') return await loadPolicies();
            if (_tab === 'settings') return await loadSettings();
            var d = await HcsApi.get(B + '/dashboard', { month: $('f-month').value, branchId: RBAC.scopeBranchId($('f-branch').value) });
            if (seq !== _seq) return; // a newer choice is loading
            _dash = d;
            renderOverview(); renderCards();
        } catch (e) { if (seq === _seq) U.alert($('page-alert'), e.message); }
    }

    // ── Overview ──
    function renderOverview() {
        var s = _dash.summary;
        var table = function (title, first, rows) {
            return '<div class="col-lg-6"><div class="card"><div class="card-header"><h3 class="card-title">' + title + '</h3></div><div class="table-responsive"><table class="table table-vcenter card-table"><thead><tr><th>' + first +
                '</th><th>Staff scored</th><th style="min-width:160px">Average score</th></tr></thead><tbody>' + (rows.length ? rows.map(function (r) {
                    return '<tr><td>' + esc(r.name) + '</td><td>' + r.scored + ' of ' + r.staff + '</td><td>' + (r.averageScore == null ? '<span class="text-secondary">No scores yet</span>' : U.bar(r.averageScore, U.pct(r.averageScore))) + '</td></tr>';
                }).join('') : U.empty(3, 'No staff here.')) + '</tbody></table></div></div></div>';
        };
        panel('overview').innerHTML = '<div class="row row-cards mb-3">' +
            U.stat('Average score', U.pct(s.averageScore), 'So far, for ' + U.month(_dash.month)) +
            U.stat('Scores approved', s.approved + ' of ' + s.withKpis, s.ready + ' ready to approve') +
            U.stat('KPIs on target', s.kpisOnTarget + ' of ' + s.kpis, s.waitingVerification + ' results to verify') +
            U.stat('Tasks completed', U.pct(s.taskCompletionRate), s.tasksCompleted + ' of ' + s.tasks + ' due this month') + '</div>' +
            (s.withKpis < s.staff ? '<div class="alert alert-info">' + (s.staff - s.withKpis) + ' of ' + s.staff + ' staff have no KPIs for this month.</div>' : '') +
            '<div class="row row-cards">' + table('Branches', 'Branch', _dash.byBranch) + table('Departments (by job title)', 'Job title', _dash.byRole) +
            '<div class="col-12"><div class="card"><div class="card-header"><h3 class="card-title">Approved scores, last 6 months</h3></div><div class="table-responsive"><table class="table card-table"><thead><tr><th>Month</th><th>Staff</th><th style="min-width:160px">Average score</th></tr></thead><tbody>' +
            _dash.trend.map(function (t) { return '<tr><td>' + U.month(t.month) + '</td><td>' + t.staff + '</td><td>' + (t.averageScore == null ? '<span class="text-secondary">None approved</span>' : U.bar(t.averageScore, U.pct(t.averageScore))) + '</td></tr>'; }).join('') +
            '</tbody></table></div></div></div></div>';
    }

    // ── Scorecards ──
    function renderCards() {
        var q = $('c-search').value.trim().toLowerCase(), st = $('c-state').value;
        var rows = (_dash ? _dash.staff : []).filter(function (r) { return (!st || r.state === st) && (!q || (r.staff.name + ' ' + r.staff.role).toLowerCase().indexOf(q) !== -1); });
        $('cards-body').innerHTML = rows.length ? rows.map(function (r) {
            return '<tr><td><div class="fw-semibold">' + esc(r.staff.name) + '</div><div class="text-secondary small">' + esc(r.staff.role) + '</div></td><td>' + esc(r.staff.branchName) + '</td><td>' + r.kpis +
                (r.kpis && r.weightTotal !== 100 ? '<div class="small text-warning">' + U.pct(r.weightTotal) + ' of weight set</div>' : '') + '</td><td>' + U.pct(r.kpiScore) + '</td><td>' + U.pct(r.taskScore) + '</td><td>' +
                (r.score == null ? '-' : U.bar(r.score, U.pct(r.score))) + '</td><td>' + badge(STATE, r.state) + '</td><td class="text-end"><button class="btn btn-sm" data-card="' + r.staff.id + '">Open</button></td></tr>';
        }).join('') : U.empty(8, 'No staff match.');
    }

    async function openCard(id) {
        $('card-title').textContent = 'Scorecard'; $('card-foot').innerHTML = ''; U.alert($('card-alert'));
        $('card-body').innerHTML = '<div class="text-center text-secondary py-5">Loading...</div>';
        modal('modal-card').show();
        await refreshCard(id);
    }
    async function refreshCard(id) {
        try { _card = await HcsApi.get(B + '/staff/' + id, { month: $('f-month').value }); renderCard(); } catch (e) { U.alert($('card-alert'), e.message); $('card-body').innerHTML = ''; }
    }
    function renderCard() {
        var c = _card, locked = c.state === 'APPROVED';
        $('card-title').textContent = c.staff.name + ': ' + U.month(c.month);
        var kpis = c.kpis.map(function (k) {
            var acts = '';
            if (!locked) {
                if (!k.metric && k.status !== 'VERIFIED' && can(P.kpis)) acts += '<button class="btn btn-sm" data-do="result" data-id="' + k.id + '">Enter result</button> ';
                if (!k.metric && k.status !== 'VERIFIED' && k.actual != null && can(P.verify)) acts += '<button class="btn btn-sm btn-primary" data-do="verify" data-id="' + k.id + '">Verify</button> ';
                if (!k.metric && (k.status === 'SUBMITTED' || k.status === 'VERIFIED') && can(P.verify)) acts += '<button class="btn btn-sm" data-do="return" data-id="' + k.id + '">Send back</button> ';
                if (can(P.kpis)) acts += '<button class="btn btn-sm btn-ghost-secondary" data-do="edit" data-id="' + k.id + '">Edit</button> <button class="btn btn-sm btn-ghost-danger" data-do="delete" data-id="' + k.id + '">Delete</button>';
            }
            var files = locked ? (k.evidence || []).map(function (f) { return '<div class="small">' + esc(f.fileName || f) + '</div>'; }).join('') : (k.evidence || []).length ? '<div data-files="' + k.id + '">' + DocFiles.listHtml(k.evidence) + '</div>' : '';
            return '<tr><td><div class="fw-semibold">' + esc(k.title) + '</div><div class="text-secondary small text-wrap">' + esc(k.description || '') + '</div><div class="text-secondary small">Due ' + U.date(k.deadline) + (k.supervisor ? ' · Supervisor: ' + esc(k.supervisor.name) : ' · <span class="text-warning">No supervisor</span>') + '</div>' +
                (k.actualNote ? '<div class="small">Note: ' + esc(k.actualNote) + '</div>' : '') + (k.verifyNote ? '<div class="small">Supervisor: ' + esc(k.verifyNote) + '</div>' : '') + files + '</td>' +
                '<td>' + U.amount(k.target, k.unit) + (k.direction === 'LOWER_IS_BETTER' ? '<div class="small text-secondary">or less</div>' : '') + '</td><td>' + (k.noData ? '<span class="text-secondary">Nothing to measure yet</span>' : U.amount(k.actual, k.unit)) + '</td><td>' + U.pct(k.achievedPercent) + '</td><td>' + (k.outstanding ? U.amount(k.outstanding, k.unit) : '-') + '</td><td>' + U.pct(k.weight) + '</td><td>' + U.num(k.points) + '</td><td>' + badge(KSTATE, k.status) + '</td><td class="text-end">' + acts + '</td></tr>';
        }).join('');
        var tasks = c.tasks.map(function (t) {
            return '<tr><td>' + esc(t.title) + '</td><td>' + U.date(t.dueDate) + '</td><td>' + U.date(t.completedAt) + (t.late ? ' <span class="badge bg-orange-lt">Late</span>' : '') + '</td><td>' + ({ APPROVED: 'Approved', PENDING: 'Waiting for approval', RETURNED: 'Sent back', NOT_SUBMITTED: 'Not completed' }[t.approvalStatus] || '') + '</td></tr>';
        }).join('');
        $('card-body').innerHTML = '<div class="row row-cards mb-3">' + U.stat('Monthly score', U.pct(c.score), locked ? 'Approved by ' + (c.approvedBy || '-') + ', ' + U.date(c.approvedAt) : 'So far') + U.stat('KPI score', U.pct(c.kpiScore), U.pct(100 - c.taskWeight) + ' of the total') + U.stat('Task score', U.pct(c.taskScore), c.taskScore == null ? 'No scored tasks' : U.pct(c.taskWeight) + ' of the total') + U.stat('Status', (STATE[c.state] || [''])[0]) + '</div>' +
            (c.blockers.length ? '<div class="alert alert-warning"><div class="fw-semibold">Before this score can be approved</div><ul class="mb-0">' + c.blockers.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul></div>' : '') +
            '<div id="card-form"></div><div class="table-responsive"><table class="table table-vcenter"><thead><tr><th style="min-width:220px">KPI</th><th>Target</th><th>Actual</th><th>Achieved</th><th>Outstanding</th><th>Weight</th><th>Points</th><th>Result</th><th></th></tr></thead><tbody>' + (kpis || U.empty(9, 'No KPIs for this month yet.')) + '</tbody></table></div>' +
            '<h4 class="mt-3">Tasks that count towards the score</h4><div class="table-responsive"><table class="table"><thead><tr><th>Task</th><th>Due</th><th>Completed</th><th>Approval</th></tr></thead><tbody>' + (tasks || U.empty(4, 'None this month.')) + '</tbody></table></div>' +
            (c.history.length ? '<h4 class="mt-3">Approved scores</h4>' + c.history.map(function (h) { return '<div class="row align-items-center mb-1"><div class="col-4 col-md-3 small">' + U.month(h.month) + '</div><div class="col">' + U.bar(h.score, U.pct(h.score)) + '</div></div>'; }).join('') : '');
        document.querySelectorAll('#card-body [data-files]').forEach(function (el) { DocFiles.bind(el, c.kpis.find(function (k) { return k.id === el.dataset.files; }).evidence); });
        $('card-foot').innerHTML = !can(P.approve) ? '' : locked ? '<button class="btn" data-do="reopen">Reopen score</button>' : '<button class="btn btn-primary" data-do="approve"' + (c.state === 'READY' ? '' : ' disabled') + '>Approve score</button>';
    }
    /** One small form at the top of the scorecard for every action that needs typing. */
    function askInCard(opts) {
        $('card-form').innerHTML = '<div class="card bg-body-tertiary mb-3"><div class="card-body"><h4>' + esc(opts.title) + '</h4>' + (opts.hint ? '<p class="text-secondary">' + esc(opts.hint) + '</p>' : '') +
            (opts.value !== undefined ? '<label class="form-label" for="cf-value">' + esc(opts.valueLabel) + '</label><input type="number" step="0.01" min="0" class="form-control mb-2" id="cf-value" style="max-width:240px" value="' + (opts.value == null ? '' : opts.value) + '">' : '') +
            '<label class="form-label" for="cf-note">' + esc(opts.noteLabel) + '</label><textarea class="form-control" id="cf-note" rows="2" maxlength="1000"></textarea><div class="text-danger small mt-2" id="cf-error"></div>' +
            '<div class="mt-2 btn-list"><button class="btn btn-primary" id="cf-save">' + esc(opts.button) + '</button><button class="btn btn-link" id="cf-cancel">Cancel</button></div></div></div>';
        $('card-form').scrollIntoView({ block: 'nearest' });
        $('cf-cancel').onclick = function () { $('card-form').innerHTML = ''; };
        $('cf-save').onclick = async function () {
            var note = $('cf-note').value.trim(), v = $('cf-value') ? $('cf-value').value : undefined;
            if (opts.noteRequired && !note) { $('cf-error').textContent = 'Write a note first.'; return; }
            if (v === '') { $('cf-error').textContent = 'Enter the result.'; return; }
            this.disabled = true;
            try { var r = await opts.save(note || undefined, v === undefined ? undefined : Number(v)); await refreshCard(_card.staff.id); U.alert($('card-alert'), (opts.after && opts.after(r)) || opts.done, 'success'); load(); } catch (e) { $('cf-error').textContent = e.message; this.disabled = false; }
        };
    }
    async function cardAction(what, id) {
        U.alert($('card-alert'));
        var k = id && _card.kpis.find(function (x) { return x.id === id; }), who = B + '/staff/' + _card.staff.id + '/' + _card.month;
        if (what === 'result') askInCard({ title: 'Result for "' + k.title + '"', value: k.actual, valueLabel: 'Actual result', noteLabel: 'Note (optional)', button: 'Save result', done: 'Result saved. It still needs verifying.', save: function (note, v) { return HcsApi.send('PUT', B + '/kpis/' + id + '/result', { actual: v, note: note }); } });
        if (what === 'verify') askInCard({ title: 'Verify "' + k.title + '"', hint: 'Check the evidence first. If you change the result, say why in the note.', value: k.actual, valueLabel: 'Actual result', noteLabel: 'Note', button: 'Verify result', done: 'Result verified.', save: function (note, v) { return HcsApi.send('POST', B + '/kpis/' + id + '/verify', { decision: 'VERIFY', actual: v, note: note }); } });
        if (what === 'return') askInCard({ title: 'Send back "' + k.title + '"', noteLabel: 'What needs correcting?', noteRequired: true, button: 'Send back', done: 'Sent back to ' + _card.staff.name + '.', save: function (note) { return HcsApi.send('POST', B + '/kpis/' + id + '/verify', { decision: 'RETURN', note: note }); } });
        if (what === 'approve') askInCard({ title: 'Approve ' + U.pct(_card.score), hint: 'The score is then fixed, and payroll can pay on it.', noteLabel: 'Note (optional)', button: 'Approve score', done: 'Score approved.', save: function (note) { return HcsApi.send('POST', who + '/approve', { note: note }); } });
        if (what === 'reopen') askInCard({ title: 'Reopen this score', hint: 'Payroll stops paying on it until it is approved again.', noteLabel: 'Why?', noteRequired: true, button: 'Reopen score', done: 'Score reopened.', save: function (note) { return HcsApi.send('POST', who + '/reopen', { reason: note }); }, after: function (r) { return r.payslipAlreadyPublished ? 'Score reopened. A published payslip already used it: correct that payslip in Payroll after approving the new score.' : null; } });
        if (what === 'edit') openKpi(k);
        if (what === 'delete' && confirm('Delete "' + k.title + '"? Its result and evidence are deleted too.')) {
            try { await HcsApi.send('DELETE', B + '/kpis/' + id); await refreshCard(_card.staff.id); load(); } catch (e) { U.alert($('card-alert'), e.message); }
        }
    }

    // ── Add / edit a KPI ──
    function metricChanged() {
        var m = _metrics.find(function (x) { return x.key === $('k-metric').value; });
        $('k-metric-hint').textContent = m ? m.help + (m.revenue ? ' Only for revenue roles and staff on commission.' : '') : 'The employee types the result in with evidence, then the supervisor verifies it.';
        $('k-unit').disabled = $('k-direction').disabled = !!m || !!(_editing && _editing.metric);
        if (m) { $('k-unit').value = m.unit; $('k-direction').value = m.direction; if (!$('k-title').value) $('k-title').value = m.label; }
    }
    function openKpi(k) {
        _editing = k || null; U.alert($('kpi-alert'));
        $('kpi-title').textContent = k ? 'Edit KPI' : 'Add KPI for ' + U.month($('f-month').value);
        $('k-staff-wrap').hidden = $('k-metric-wrap').hidden = !!k;
        $('k-title').value = k ? k.title : ''; $('k-desc').value = k ? k.description || '' : ''; $('k-target').value = k ? k.target : ''; $('k-weight').value = k ? k.weight : '';
        $('k-deadline').value = k ? k.deadline : ''; $('k-unit').value = k ? k.unit : 'NUMBER'; $('k-direction').value = k ? k.direction : 'HIGHER_IS_BETTER'; $('k-supervisor').value = k && k.supervisor ? k.supervisor.id : ''; $('k-metric').value = '';
        if (!k) { $('k-staff').innerHTML = staffOptions(_staff.filter(function (s) { var b = RBAC.scopeBranchId($('f-branch').value); return !b || s.locationId === b; })); MultiSelectDropdown.attach('k-staff', { placeholder: 'Choose employees' }); }
        metricChanged();
        if (k) { modal('modal-card').hide(); }
        modal('modal-kpi').show();
    }
    async function saveKpi() {
        var btn = $('btn-kpi-save'), p = { title: $('k-title').value.trim(), description: $('k-desc').value.trim(), target: Number($('k-target').value), weight: Number($('k-weight').value) };
        var ids = Array.from($('k-staff').selectedOptions).map(function (o) { return o.value; });
        var err = !_editing && !ids.length ? 'Choose at least one employee.' : !p.title ? 'Name the KPI.' : $('k-target').value === '' ? 'Enter a target.' : !p.weight ? 'Enter a weight.' : '';
        if (err) return U.alert($('kpi-alert'), err);
        if ($('k-deadline').value) p.deadline = $('k-deadline').value;
        if ($('k-supervisor').value) p.supervisorId = $('k-supervisor').value;
        if (!$('k-unit').disabled) { p.unit = $('k-unit').value; p.direction = $('k-direction').value; }
        btn.disabled = true;
        try {
            if (_editing) await HcsApi.send('PATCH', B + '/kpis/' + _editing.id, p);
            else await HcsApi.send('POST', B + '/kpis', Object.assign(p, { staffIds: ids, month: $('f-month').value, metric: $('k-metric').value || undefined }));
            modal('modal-kpi').hide(); ok('KPI saved.'); load();
        } catch (e) { U.alert($('kpi-alert'), e.message); } finally { btn.disabled = false; }
    }
    function staffOptions(list) { return list.map(function (s) { return '<option value="' + s.id + '">' + esc(Staff.fullName(s)) + '</option>'; }).join(''); }

    // ── Payout policy ──
    async function loadPolicies() {
        _policies = await HcsApi.get(B + '/policies');
        var ST = { DRAFT: ['Draft', 'bg-yellow-lt'], APPROVED: ['Approved', 'bg-green-lt'], RETIRED: ['Replaced', 'bg-secondary-lt'] };
        panel('policy').innerHTML = '<div class="d-flex mb-3"><p class="text-secondary mb-0 me-3">Payroll pays a performance bonus only when a policy here is approved and the employee\'s monthly score is approved. An approved policy never changes: to change it, create a new one with its own start month.</p>' +
            (can(P.policy) ? '<button class="btn btn-primary ms-auto flex-shrink-0 align-self-start" data-policy="new">New policy</button>' : '') + '</div><div id="policy-form"></div>' +
            (_policies.policies.length ? _policies.policies.map(function (p) {
                return '<div class="card mb-3"><div class="card-header"><div><h3 class="card-title">' + esc(p.name) + ' ' + badge(ST, p.status) + '</h3><div class="text-secondary small">From ' + U.month(p.effectiveFrom) + ' payroll · paid on ' + (p.monthsBehind ? 'the month before' : 'the same month') + "'s score · bonus from a score of " + U.pct(p.minQualifyingScore) + (p.createdBy ? ' · written by ' + esc(p.createdBy) : '') + (p.approvedBy ? ' · approved by ' + esc(p.approvedBy) + ', ' + U.date(p.approvedAt) : '') + '</div></div><div class="card-actions btn-list">' +
                    (p.status === 'DRAFT' ? (can(P.policy) ? '<button class="btn btn-sm" data-policy="edit" data-id="' + p.id + '">Edit</button><button class="btn btn-sm btn-ghost-danger" data-policy="delete" data-id="' + p.id + '">Delete</button>' : '') + (can(P.approvePolicy) ? '<button class="btn btn-sm btn-primary" data-policy="approve" data-id="' + p.id + '">Approve</button>' : '') : can(P.policy) ? '<button class="btn btn-sm" data-policy="copy" data-id="' + p.id + '">Copy to new</button>' : '') +
                    '</div></div><div class="table-responsive"><table class="table card-table"><thead><tr><th>Score</th><th>Bonus (% of basic salary earned)</th><th>Salary adjustment</th></tr></thead><tbody>' + p.bands.map(function (b) {
                        return '<tr><td>' + b.minScore + '-' + b.maxScore + '%</td><td>' + (b.minScore < p.minQualifyingScore && b.maxScore < p.minQualifyingScore ? '<span class="text-secondary">Below qualifying score</span>' : U.pct(b.bonusPercent)) + '</td><td>' + (p.salaryAdjustmentsEnabled ? U.pct(b.salaryAdjustmentPercent) : '<span class="text-secondary">Off</span>') + '</td></tr>';
                    }).join('') + '</tbody></table></div><div class="card-footer text-secondary small">' + (p.commissionStaffBonus ? 'Commission-only staff get the bonus on their commission. ' : 'Commission-only staff get no performance bonus. ') + (p.salaryAdjustmentsEnabled ? 'Salary adjustments legally reviewed by ' + esc(p.legalReviewedBy || 'nobody yet') + (p.legalReviewedOn ? ', ' + U.date(p.legalReviewedOn) : '') + '.' : 'Basic salary is never changed.') + '</div></div>';
            }).join('') : '<div class="card"><div class="card-body text-center text-secondary py-5">No policy yet, so payroll pays no performance bonus.</div></div>');
    }
    function nextMonth() { var d = new Date($('f-month').value + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); }
    function policyForm(p, id) {
        _policyEdit = id || null;
        $('policy-form').innerHTML = '<div class="card mb-3"><div class="card-body"><h3>' + (id ? 'Edit draft' : 'New policy') + '</h3><div class="row g-3">' +
            '<div class="col-md-6"><label class="form-label required" for="p-name">Name</label><input class="form-control" id="p-name" maxlength="120" value="' + esc(p.name) + '"></div>' +
            '<div class="col-6 col-md-3"><label class="form-label required" for="p-from">First payroll month</label><input type="month" class="form-control" id="p-from" value="' + esc(p.effectiveFrom) + '"></div>' +
            '<div class="col-6 col-md-3"><label class="form-label required" for="p-min">Qualifying score (%)</label><input type="number" min="0" max="100" class="form-control" id="p-min" value="' + p.minQualifyingScore + '"></div>' +
            '<div class="col-md-6"><label class="form-label" for="p-behind">Pay on</label><select class="form-select" id="p-behind"><option value="0">The same month\'s score</option><option value="1"' + (p.monthsBehind ? ' selected' : '') + '>The score of the month before</option></select></div>' +
            '<div class="col-12"><label class="form-check"><input type="checkbox" class="form-check-input" id="p-comm"' + (p.commissionStaffBonus ? ' checked' : '') + '><span class="form-check-label">Commission-only staff also get the bonus, on the commission they earned</span></label>' +
            '<label class="form-check"><input type="checkbox" class="form-check-input" id="p-adj"' + (p.salaryAdjustmentsEnabled ? ' checked' : '') + '><span class="form-check-label">Allow salary adjustments</span></label></div>' +
            '<div class="col-12" id="p-legal"><div class="alert alert-warning mb-2">Changing basic salary can break an employment contract. Have the policy legally reviewed before approving it. No band can take more than 33% off.</div><div class="row g-2"><div class="col-md-5"><label class="form-label" for="p-lby">Legally reviewed by</label><input class="form-control" id="p-lby" maxlength="200" value="' + esc(p.legalReviewedBy || '') + '"></div><div class="col-md-3"><label class="form-label" for="p-lon">Reviewed on</label><input type="date" class="form-control" id="p-lon" value="' + esc(p.legalReviewedOn || '') + '"></div><div class="col-md-4"><label class="form-label" for="p-lnote">Note</label><input class="form-control" id="p-lnote" maxlength="1000" value="' + esc(p.legalReviewNote || '') + '"></div></div></div>' +
            '</div><div class="table-responsive mt-3"><table class="table"><thead><tr><th>From (%)</th><th>To (%)</th><th>Bonus (%)</th><th class="p-adjcol">Salary adjustment (%)</th><th></th></tr></thead><tbody id="p-bands"></tbody></table></div><button class="btn btn-sm" id="p-add">Add band</button><div class="text-danger mt-2" id="p-error"></div><div class="mt-3 btn-list"><button class="btn btn-primary" id="p-save">Save draft</button><button class="btn btn-link" id="p-cancel">Cancel</button></div></div></div>';
        p.bands.forEach(addBand);
        var sync = function () { $('p-legal').hidden = !$('p-adj').checked; document.querySelectorAll('.p-adjcol').forEach(function (e) { e.hidden = !$('p-adj').checked; }); };
        $('p-adj').onchange = sync; sync();
        $('p-add').onclick = function () { addBand({ minScore: '', maxScore: '', bonusPercent: 0, salaryAdjustmentPercent: 0 }); sync(); };
        $('p-cancel').onclick = function () { $('policy-form').innerHTML = ''; };
        $('p-save').onclick = savePolicy;
        $('policy-form').scrollIntoView({ block: 'start' });
    }
    function addBand(b) {
        var cell = function (k, v, min) { return '<td' + (k === 'salaryAdjustmentPercent' ? ' class="p-adjcol"' : '') + '><input type="number" step="' + (k.indexOf('Score') > 0 ? 1 : 0.01) + '" min="' + min + '" class="form-control form-control-sm" data-k="' + k + '" value="' + v + '" aria-label="' + k + '"></td>'; };
        var tr = document.createElement('tr');
        tr.innerHTML = cell('minScore', b.minScore, 0) + cell('maxScore', b.maxScore, 0) + cell('bonusPercent', b.bonusPercent, 0) + cell('salaryAdjustmentPercent', b.salaryAdjustmentPercent, -33) + '<td class="text-end"><button class="btn btn-sm btn-ghost-danger" aria-label="Remove band">Remove</button></td>';
        tr.querySelector('button').onclick = function () { tr.remove(); };
        $('p-bands').appendChild(tr);
    }
    async function savePolicy() {
        var btn = $('p-save'), adj = $('p-adj').checked;
        var bands = Array.from(document.querySelectorAll('#p-bands tr')).map(function (tr) { var b = {}; tr.querySelectorAll('[data-k]').forEach(function (i) { b[i.dataset.k] = Number(i.value); }); if (!adj) b.salaryAdjustmentPercent = 0; return b; });
        var p = { name: $('p-name').value.trim(), effectiveFrom: $('p-from').value, minQualifyingScore: Number($('p-min').value), monthsBehind: Number($('p-behind').value), commissionStaffBonus: $('p-comm').checked, salaryAdjustmentsEnabled: adj, bands: bands };
        if (adj) { p.legalReviewedBy = $('p-lby').value.trim(); p.legalReviewNote = $('p-lnote').value.trim(); if ($('p-lon').value) p.legalReviewedOn = $('p-lon').value; }
        if (!p.name || !p.effectiveFrom) { $('p-error').textContent = 'Give the policy a name and a first month.'; return; }
        btn.disabled = true;
        try { await HcsApi.send(_policyEdit ? 'PUT' : 'POST', B + '/policies' + (_policyEdit ? '/' + _policyEdit : ''), p); await loadPolicies(); ok('Draft saved. It pays nothing until it is approved.'); } catch (e) { $('p-error').textContent = e.message; btn.disabled = false; }
    }
    async function policyAction(what, id) {
        var p = id && _policies.policies.find(function (x) { return x.id === id; });
        if (what === 'new') return policyForm({ name: 'Performance payout policy', effectiveFrom: nextMonth(), minQualifyingScore: 0, bands: _policies.defaultBands });
        if (what === 'edit') return policyForm(p, id);
        if (what === 'copy') return policyForm(Object.assign({}, p, { effectiveFrom: nextMonth(), legalReviewedBy: '', legalReviewedOn: '', legalReviewNote: '' }));
        if (!confirm(what === 'delete' ? 'Delete this draft?' : 'Approve "' + p.name + '"? Payroll applies it from ' + U.month(p.effectiveFrom) + ', and it can no longer be edited.')) return;
        try { await HcsApi.send(what === 'delete' ? 'DELETE' : 'POST', B + '/policies/' + id + (what === 'approve' ? '/approve' : '')); await loadPolicies(); ok(what === 'approve' ? 'Policy approved.' : 'Draft deleted.'); } catch (e) { U.alert($('page-alert'), e.message); }
    }

    // ── Settings ──
    async function loadSettings() {
        var s = await HcsApi.get(B + '/settings'), ro = can(P.policy) ? '' : ' disabled';
        var roles = Array.from(new Set(s.jobTitles.concat(s.revenueRoles))).sort();
        panel('settings').innerHTML = '<div class="card"><div class="card-body"><div class="row g-3"><div class="col-md-6"><label class="form-label" for="s-task">Share of the score that comes from tasks (%)</label><input type="number" min="0" max="100" class="form-control" id="s-task" value="' + s.taskWeight + '"' + ro + '><div class="form-hint">Only in months when the employee has scored tasks. The rest comes from KPIs.</div></div>' +
            '<div class="col-md-6"><label class="form-label" for="s-late">Credit for an approved task finished late (%)</label><input type="number" min="0" max="100" class="form-control" id="s-late" value="' + s.lateTaskPercent + '"' + ro + '></div>' +
            '<div class="col-12"><div class="form-label">Job titles that may have revenue targets</div><div class="form-hint mb-2">Staff paid commission always may. Everyone else is measured on their own duties.</div><div class="row">' + (roles.length ? roles.map(function (r) { return '<div class="col-md-4"><label class="form-check"><input type="checkbox" class="form-check-input" data-role="' + esc(r) + '"' + (s.revenueRoles.indexOf(r) !== -1 ? ' checked' : '') + ro + '><span class="form-check-label">' + esc(r) + '</span></label></div>'; }).join('') : '<div class="text-secondary">No job titles found.</div>') + '</div></div></div></div>' +
            (ro ? '' : '<div class="card-footer text-end"><button class="btn btn-primary" id="s-save">Save settings</button></div>') + '</div>';
        if (ro) return;
        $('s-save').onclick = async function () {
            this.disabled = true;
            try { await HcsApi.send('PUT', B + '/settings', { taskWeight: Number($('s-task').value), lateTaskPercent: Number($('s-late').value), revenueRoles: Array.from(document.querySelectorAll('[data-role]:checked')).map(function (c) { return c.dataset.role; }) }); ok('Settings saved.'); } catch (e) { U.alert($('page-alert'), e.message); }
            this.disabled = false;
        };
    }

    document.addEventListener('click', function (e) {
        var t = e.target.closest('[data-tab],[data-card],[data-do],[data-policy]'); if (!t) return;
        if (t.dataset.tab) {
            e.preventDefault(); _tab = t.dataset.tab;
            document.querySelectorAll('#tabs .nav-link').forEach(function (n) { n.classList.toggle('active', n === t); });
            document.querySelectorAll('[data-panel]').forEach(function (p) { p.hidden = p.dataset.panel !== _tab; });
            return load();
        }
        if (t.dataset.card) return openCard(t.dataset.card);
        if (t.dataset.policy) return policyAction(t.dataset.policy, t.dataset.id);
        cardAction(t.dataset.do, t.dataset.id);
    });

    document.addEventListener('DOMContentLoaded', async function () {
        if (RBAC.applyPageGuard(P.read) === false) return;
        $('f-month').value = U.thisMonth();
        $('kpi-actions').hidden = !can(P.kpis);
        $('f-month').onchange = function () { if (!this.value) this.value = U.thisMonth(); load(); };
        $('f-branch').onchange = load; $('c-search').oninput = renderCards; $('c-state').onchange = renderCards;
        $('btn-add').onclick = function () { openKpi(null); }; $('btn-kpi-save').onclick = saveKpi; $('k-metric').onchange = metricChanged;
        $('btn-copy').onclick = async function () {
            var to = $('f-month').value, d = new Date(to + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); var from = d.toISOString().slice(0, 7);
            if (!confirm('Copy KPIs from ' + U.month(from) + ' to ' + U.month(to) + '? People who already have KPIs this month are left alone.')) return;
            this.disabled = true;
            try { var r = await HcsApi.send('POST', B + '/kpis/copy', { fromMonth: from, toMonth: to }); ok(r.kpis ? 'Copied ' + r.kpis + ' KPIs for ' + r.staff + ' staff.' : 'Nothing to copy.'); load(); } catch (e) { U.alert($('page-alert'), e.message); }
            this.disabled = false;
        };
        try {
            var got = await Promise.all([Staff.getLocations(), Staff.getOptions(), HcsApi.get(B + '/metrics')]);
            var branches = RBAC.filterBranches(got[0]), ids = branches.map(function (b) { return b.id; });
            _staff = got[1].filter(function (s) { return !RBAC.isManagerScoped() || ids.indexOf(s.locationId) !== -1; }); _metrics = got[2];
            $('f-branch').innerHTML += branches.map(function (b) { return '<option value="' + b.id + '">' + esc(b.name) + '</option>'; }).join('');
            RBAC.applyBranchScope($('f-branch'));
            $('k-supervisor').innerHTML = '<option value="">Who they report to (automatic)</option>' + staffOptions(got[1]);
            var groups = {}; _metrics.forEach(function (m) { (groups[m.group] = groups[m.group] || []).push(m); });
            $('k-metric').innerHTML = '<option value="">Typed in by the employee</option>' + Object.keys(groups).map(function (g) { return '<optgroup label="Measured by HCS: ' + esc(g) + '">' + groups[g].map(function (m) { return '<option value="' + m.key + '">' + esc(m.label) + '</option>'; }).join('') + '</optgroup>'; }).join('');
        } catch (e) { U.alert($('page-alert'), e.message); }
        load();
    });
})();
