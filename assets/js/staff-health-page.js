/**
 * Staff Health Declarations page (staff-health.html). Confidential: the list
 * shows only who has declared; opening someone's details is recorded.
 * Requires: auth.js, rbac.js, simple-pager.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var $ = function (id) { return document.getElementById(id); };
    var STATUS = { declared: ['bg-azure-lt', 'Condition declared'], none: ['bg-success-lt', 'No known health challenges'], missing: ['bg-secondary-lt', 'No declaration'] };
    var pager;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function date(d) { return d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'; }
    function dateTime(d) { return new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }

    async function api(path) {
        var res = await Auth.fetch('/admin/staff-health' + path);
        var raw = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(Array.isArray(raw.message) ? raw.message.join(' ') : raw.message || 'Request failed (' + res.status + ')');
        return raw.data;
    }

    async function loadSummary() {
        try {
            var s = await api('/summary');
            ['declared', 'none', 'missing'].forEach(function (k) { $('sum-' + k).textContent = s[k]; });
            $('f-branch').innerHTML += s.branches.map(function (b) { return '<option value="' + b.id + '">' + esc(b.name) + '</option>'; }).join('');
        } catch (e) { /* the table shows the error */ }
    }

    async function load() {
        var q = new URLSearchParams({ page: pager.page, limit: pager.perPage });
        [['status', 'f-status'], ['branchId', 'f-branch'], ['search', 'f-search']].forEach(function (p) {
            var v = $(p[1]).value.trim();
            if (v) q.set(p[0], v);
        });
        try {
            var res = await api('?' + q);
            pager.setTotal(res.meta.total);
            $('tbody').innerHTML = res.data.length ? res.data.map(function (s) {
                return '<tr><td><div class="fw-semibold">' + esc(s.name) + '</div><div class="small text-secondary">' + esc(s.staffCode) + ' &middot; ' + esc(s.currentRole) + '</div></td>' +
                    '<td>' + esc(s.location && s.location.name) + '</td><td><span class="badge ' + STATUS[s.status][0] + '">' + STATUS[s.status][1] + '</span></td>' +
                    '<td class="text-nowrap">' + date(s.updatedAt) + '</td><td class="text-end">' +
                    (s.status === 'declared' ? '<button class="btn btn-sm" data-open="' + s.id + '">Open</button>' : '') + '</td></tr>';
            }).join('') : '<tr><td colspan="5" class="text-center text-secondary py-4">No staff match.</td></tr>';
        } catch (e) {
            $('tbody').innerHTML = '<tr><td colspan="5" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
        }
    }

    async function open(id) {
        $('oc-title').textContent = 'Health declaration';
        $('oc-body').innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
        bootstrap.Offcanvas.getOrCreateInstance($('oc-health')).show();
        try {
            var r = await api('/' + id), d = r.declaration;
            $('oc-title').textContent = r.staff.name;
            var part = function (k, v) { return '<div class="mb-3"><div class="text-secondary small">' + k + '</div><div style="white-space:pre-line;overflow-wrap:anywhere">' + esc(v || 'Not given') + '</div></div>'; };
            $('oc-body').innerHTML = '<div class="text-secondary small mb-3">' + esc(r.staff.staffCode) + ' &middot; ' + esc(r.staff.currentRole) + ' &middot; ' + esc(r.staff.location && r.staff.location.name) + '</div>' +
                (!d ? '<p>This declaration has been withdrawn.</p>' : !d.hasConditions ? '<p>No known health challenges.</p>'
                    : part('Condition or challenge', d.conditions) + part('Support needed at work', d.supportNeeded) + part('What to do in an emergency', d.emergencyNotes)) +
                (d ? '<div class="text-secondary small mb-4">Last updated ' + date(d.updatedAt) + '</div>' : '') +
                (r.accessLog.length ? '<h4 class="mb-2">Opened by</h4>' + r.accessLog.map(function (a) { return '<div class="small d-flex justify-content-between border-bottom py-1"><span>' + esc(a.viewerName) + '</span><span class="text-secondary">' + dateTime(a.viewedAt) + '</span></div>'; }).join('') : '');
        } catch (e) { $('oc-body').innerHTML = '<div class="text-danger">' + esc(e.message) + '</div>'; }
    }

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard('staff_health:read')) return;
        pager = SimplePager.attach('#pager', { onChange: load });
        var reload = function () { pager.reset(); load(); };
        var debounce;
        $('f-search').addEventListener('input', function () { clearTimeout(debounce); debounce = setTimeout(reload, 300); });
        ['f-status', 'f-branch'].forEach(function (id) { $(id).addEventListener('change', reload); });
        $('tbody').addEventListener('click', function (e) { var b = e.target.closest('[data-open]'); if (b) open(b.dataset.open); });
        // Nothing confidential stays on the page once the panel is closed.
        $('oc-health').addEventListener('hidden.bs.offcanvas', function () { $('oc-body').innerHTML = ''; });
        loadSummary();
        load();
    });
})();
