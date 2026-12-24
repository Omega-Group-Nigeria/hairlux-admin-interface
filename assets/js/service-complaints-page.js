/** Customer feedback & complaints page (service-complaints.html). */
(function () {
    'use strict';
    var bootstrap = window.tabler.bootstrap, U = HcsUI, esc = U.esc, B = '/admin/service-complaints';
    var MANAGE = 'service_complaints:manage';
    var STATUS = { NEW: ['New', 'bg-red-lt'], ASSIGNED: ['Assigned', 'bg-yellow-lt'], UNDER_INVESTIGATION: ['Under investigation', 'bg-blue-lt'], RESOLVED: ['Resolved', 'bg-green-lt'], CLOSED: ['Closed', 'bg-secondary-lt'] };
    var _tab = 'cases', _page = 1, _case = null, _cats = {}, _staff = [], _seq = 0;
    var $ = function (id) { return document.getElementById(id); };
    var badge = function (s) { return '<span class="badge ' + STATUS[s][1] + '">' + STATUS[s][0] + '</span>'; };
    var who = function (c) { return c.staff ? esc(c.staff.name) : c.beautician ? esc(c.beautician.name) + ' <span class="text-secondary small">Hairlux Mobile</span>' : '<span class="text-secondary">Not assigned</span>'; };

    async function load() {
        var seq = ++_seq; U.alert($('page-alert'));
        try { await (_tab === 'cases' ? loadCases(seq) : loadDashboard(seq)); } catch (e) { if (seq === _seq) U.alert($('page-alert'), e.message); }
    }
    async function loadCases(seq) {
        var st = $('c-status').value;
        var r = await HcsApi.raw(B, { page: _page, limit: 20, status: st === 'open' ? '' : st, unresolved: st === 'open' ? 'true' : '', category: $('c-category').value, search: $('c-search').value.trim(), branchId: RBAC.scopeBranchId($('f-branch').value) });
        if (seq !== _seq) return;
        _cats = r.meta.categories;
        if ($('c-category').options.length === 1) Object.keys(_cats).forEach(function (k) { $('c-category').add(new Option(_cats[k], k)); });
        Array.from($('c-status').options).forEach(function (o) { if (STATUS[o.value]) o.textContent = STATUS[o.value][0] + ' (' + (r.meta.counts[o.value] || 0) + ')'; });
        $('cases-body').innerHTML = r.data.length ? r.data.map(function (c) {
            return '<tr><td><div class="fw-semibold">' + esc(c.code) + '</div><div class="text-secondary small">' + U.date(c.createdAt) + '</div></td><td>' + esc(c.customer.name) + '</td><td><div>' + esc(c.booking.services.join(', ') || '-') + '</div><div class="text-secondary small">' + esc(c.booking.code) + '</div></td><td>' + (c.branch ? esc(c.branch.name) : 'Home service') + '</td><td>' + who(c) + '</td><td>' + (c.assignedTo ? esc(c.assignedTo.name) : '<span class="text-secondary">Nobody yet</span>') + '</td><td>' + U.hours(c.hours) + '</td><td>' + badge(c.status) + '</td><td class="text-end"><button class="btn btn-sm" data-case="' + c.id + '">Open</button></td></tr>';
        }).join('') : U.empty(9, 'No complaints here.');
        $('c-total').textContent = r.meta.total + (r.meta.total === 1 ? ' complaint' : ' complaints');
        $('c-prev').disabled = _page <= 1; $('c-next').disabled = _page >= r.meta.totalPages;
    }

    async function loadDashboard(seq) {
        var d = await HcsApi.get(B + '/dashboard', { from: $('d-from').value, to: $('d-to').value, branchId: RBAC.scopeBranchId($('f-branch').value) });
        if (seq !== _seq) return;
        $('d-from').value = d.from; $('d-to').value = d.to;
        var s = d.summary;
        var table = function (title, first, rows) {
            return '<div class="col-lg-6"><div class="card"><div class="card-header"><h3 class="card-title">' + title + '</h3></div><div class="table-responsive" style="max-height:420px"><table class="table table-vcenter card-table"><thead><tr><th>' + first + '</th><th>Answers</th><th>Complaints</th><th style="min-width:150px">Satisfied</th></tr></thead><tbody>' + (rows.length ? rows.map(function (r) {
                return '<tr><td>' + esc(r.name) + '</td><td>' + r.answers + '</td><td>' + r.complaints + '</td><td>' + U.bar(r.satisfactionRate, U.pct(r.satisfactionRate)) + '</td></tr>';
            }).join('') : U.empty(4, 'No answers in this period.')) + '</tbody></table></div></div></div>';
        };
        $('dash-body').innerHTML = '<div class="row row-cards mb-3">' + U.stat('Satisfied customers', U.pct(s.satisfactionRate), s.satisfied + ' satisfied, ' + s.notSatisfied + ' not satisfied') + U.stat('Answers', s.answered, s.asked + ' services asked about') + U.stat('Open complaints now', s.openNow, s.openOver3Days + ' open for more than 3 days') + U.stat('Average time to resolve', U.hours(s.averageResolutionHours), s.resolved + ' of ' + s.complaints + ' complaints resolved') + '</div><div class="row row-cards">' +
            table('Branches', 'Branch', d.byBranch) + table('Services', 'Service', d.byService) + table('Employees', 'Employee', d.byStaff) +
            '<div class="col-lg-6"><div class="card"><div class="card-header"><h3 class="card-title">Complaint categories</h3></div><div class="table-responsive"><table class="table card-table"><tbody>' + (d.categories.length ? d.categories.map(function (c) { return '<tr><td>' + esc(c.label) + '</td><td>' + U.bar(c.count / s.complaints * 100, String(c.count)) + '</td></tr>'; }).join('') : U.empty(2, 'No complaints in this period.')) + '</tbody></table></div></div></div></div>';
    }

    // ── One case ──
    async function openCase(id) {
        U.alert($('case-alert')); $('case-title').textContent = 'Complaint'; $('case-body').innerHTML = '<div class="text-center text-secondary py-5">Loading...</div>';
        bootstrap.Modal.getOrCreateInstance($('modal-case')).show();
        try { _case = await HcsApi.get(B + '/' + id); renderCase(); } catch (e) { U.alert($('case-alert'), e.message); $('case-body').innerHTML = ''; }
    }
    var EVENT = { CREATED: 'Reported', ASSIGNED: 'Assigned', STATUS: 'Status changed', ACTION: 'Action taken', CATEGORY: 'Category set' };
    function renderCase() {
        var c = _case, manage = RBAC.can(MANAGE), closed = c.status === 'CLOSED', finished = closed || c.status === 'RESOLVED';
        var row = function (l, v) { return '<div class="col-6 col-md-4"><div class="text-secondary small">' + l + '</div><div>' + v + '</div></div>'; };
        $('case-title').innerHTML = esc(c.code) + ' ' + badge(c.status);
        var tools = '';
        if (manage) {
            tools = '<div class="card bg-body-tertiary my-3"><div class="card-body"><div class="row g-3">';
            if (!closed) tools += '<div class="col-md-6"><label class="form-label" for="x-cat">Category</label><select class="form-select" id="x-cat"><option value="">Choose</option>' + Object.keys(_cats).map(function (k) { return '<option value="' + k + '"' + (c.category === k ? ' selected' : '') + '>' + esc(_cats[k]) + '</option>'; }).join('') + '</select></div>';
            if (!finished) tools += '<div class="col-md-6"><label class="form-label" for="x-staff">Who investigates</label><div class="d-flex gap-2"><select class="form-select" id="x-staff"><option value="">Choose</option>' + _staff.filter(function (s) { return !c.staff || s.id !== c.staff.id; }).map(function (s) { return '<option value="' + s.id + '"' + (c.assignedTo && c.assignedTo.id === s.id ? ' selected' : '') + '>' + esc(Staff.fullName(s)) + '</option>'; }).join('') + '</select><button class="btn" data-act="assign">Assign</button></div></div>';
            tools += '<div class="col-12"><label class="form-label" for="x-note">Notes</label><textarea class="form-control" id="x-note" rows="2" maxlength="3000" placeholder="' + (finished ? 'Why it is being reopened' : 'Action taken, or how it was resolved') + '"></textarea></div><div class="col-12 btn-list">' + (closed ? '' : '<button class="btn" data-act="action">Record action</button>');
            c.nextStatuses.forEach(function (s) { tools += '<button class="btn ' + (s === 'RESOLVED' || s === 'CLOSED' ? 'btn-primary' : '') + '" data-act="' + s + '">' + (s === 'RESOLVED' ? 'Mark resolved' : s === 'CLOSED' ? 'Close case' : finished ? 'Reopen' : 'Start investigation') + '</button>'; });
            tools += '</div></div></div></div>';
        }
        $('case-body').innerHTML = '<div class="row g-3 mb-3">' + row('Customer', esc(c.customer.name) + (c.customer.phone ? '<br><a href="tel:' + esc(c.customer.phone) + '">' + esc(c.customer.phone) + '</a>' : '')) + row('Booking', esc(c.booking.code)) + row('Completed', U.dateTime(c.booking.completedAt)) + row('Service', esc(c.booking.services.join(', ') || '-')) + row('Branch', c.branch ? esc(c.branch.name) : 'Home service') + row('Staff member', who(c)) + row('Reported', U.dateTime(c.createdAt)) + row(c.resolvedAt ? 'Resolved in' : 'Open for', U.hours(c.hours)) + row('Investigating', c.assignedTo ? esc(c.assignedTo.name) : 'Nobody yet') + '</div>' +
            '<div class="text-secondary small">What went wrong</div><div class="mb-3" style="white-space:pre-wrap">' + esc(c.description) + '</div>' + (c.photos.length ? '<div id="x-photos" class="mb-3">' + DocFiles.listHtml(c.photos) + '</div>' : '') +
            (c.resolution ? '<div class="alert alert-success"><div class="fw-semibold">Resolution</div><div style="white-space:pre-wrap">' + esc(c.resolution) + '</div></div>' : '') + tools +
            '<h4>History</h4><ul class="list-unstyled">' + c.events.map(function (e) {
                var v = e.action === 'STATUS' ? (STATUS[e.toValue] || [e.toValue])[0] : e.action === 'CATEGORY' ? _cats[e.toValue] : e.action === 'ASSIGNED' ? e.toValue : '';
                return '<li class="mb-2"><div><strong>' + EVENT[e.action] + '</strong>' + (v ? ': ' + esc(v) : '') + '</div>' + (e.note ? '<div style="white-space:pre-wrap">' + esc(e.note) + '</div>' : '') + '<div class="text-secondary small">' + esc(e.actorName) + ' · ' + U.dateTime(e.createdAt) + '</div></li>';
            }).join('') + '</ul>';
        if (c.photos.length) DocFiles.bind($('x-photos'), c.photos);
        if ($('x-cat')) $('x-cat').onchange = function () { if (this.value) act('PUT', '/category', { category: this.value }); };
    }
    async function act(method, path, payload) {
        U.alert($('case-alert'));
        // Notes typed but not saved yet survive a change of category or person.
        var note = path === '/category' || path === '/assign' ? $('x-note').value : '';
        try { _case = await HcsApi.send(method, B + '/' + _case.id + path, payload); renderCase(); if (note && $('x-note')) $('x-note').value = note; load(); } catch (e) { U.alert($('case-alert'), e.message); $('case-alert').scrollIntoView({ block: 'nearest' }); }
    }
    function caseAction(a) {
        var note = $('x-note').value.trim() || undefined;
        if (a === 'assign') return $('x-staff').value ? act('POST', '/assign', { staffId: $('x-staff').value }) : U.alert($('case-alert'), 'Choose who investigates.');
        if (a === 'action') return note ? act('POST', '/actions', { note: note }) : U.alert($('case-alert'), 'Write what was done first.');
        act('POST', '/status', { status: a, note: note });
    }

    document.addEventListener('click', function (e) {
        var t = e.target.closest('[data-tab],[data-case],[data-act]'); if (!t) return;
        if (t.dataset.case) return openCase(t.dataset.case);
        if (t.dataset.act) return caseAction(t.dataset.act);
        e.preventDefault(); _tab = t.dataset.tab;
        document.querySelectorAll('#tabs .nav-link').forEach(function (n) { n.classList.toggle('active', n === t); });
        document.querySelectorAll('[data-panel]').forEach(function (p) { p.hidden = p.dataset.panel !== _tab; });
        load();
    });
    document.addEventListener('DOMContentLoaded', async function () {
        if (RBAC.applyPageGuard('service_complaints:read') === false) return;
        $('c-status').innerHTML = '<option value="open">Not resolved yet</option><option value="all">Every status</option>' + Object.keys(STATUS).map(function (k) { return '<option value="' + k + '">' + STATUS[k][0] + '</option>'; }).join('');
        $('c-status').querySelector('[value="all"]').value = '';
        var again = function () { _page = 1; load(); }, timer;
        ['c-status', 'c-category', 'f-branch', 'd-from', 'd-to'].forEach(function (id) { $(id).onchange = again; });
        $('c-search').oninput = function () { clearTimeout(timer); timer = setTimeout(again, 300); };
        $('c-prev').onclick = function () { _page--; load(); }; $('c-next').onclick = function () { _page++; load(); };
        try {
            var got = await Promise.all([Staff.getLocations(), Staff.getOptions()]);
            var branches = RBAC.filterBranches(got[0]), ids = branches.map(function (b) { return b.id; });
            _staff = got[1].filter(function (s) { return !RBAC.isManagerScoped() || ids.indexOf(s.locationId) !== -1; });
            $('f-branch').innerHTML += branches.map(function (b) { return '<option value="' + b.id + '">' + esc(b.name) + '</option>'; }).join('');
            RBAC.applyBranchScope($('f-branch'));
        } catch (e) { U.alert($('page-alert'), e.message); }
        load();
        var id = new URLSearchParams(location.search).get('id'); if (id) openCase(id);
    });
})();
