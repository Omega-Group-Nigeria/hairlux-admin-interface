/**
 * Staff Certificates page (staff-certificates.html): HR checks the
 * certificates staff upload in the Staff Portal.
 * Requires: auth.js, rbac.js, doc-files.js, simple-pager.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var $ = function (id) { return document.getElementById(id); };
    var STATUS = { PENDING: ['bg-warning-lt', 'Pending'], VERIFIED: ['bg-success-lt', 'Verified'], REJECTED: ['bg-danger-lt', 'Rejected'] };
    var TYPE = { ACADEMIC: 'Academic', PROFESSIONAL: 'Professional' };
    var METHOD = { INSTITUTION: 'Confirmed by the institution', DOCUMENT: 'Document checked by HR' };
    var EVENT = {
        SUBMITTED: 'Uploaded', UPDATED: 'Changed by the staff member', INSTITUTION_CONTACTED: 'Institution contacted',
        VERIFIED: 'Verified', REJECTED: 'Rejected', REOPENED: 'Reopened',
    };
    var canVerify = false;
    var current = null;
    var formSubmit = null;
    var pager;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function date(d) { return d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'; }
    function dateTime(d) { return new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    function badge(s) { return '<span class="badge ' + STATUS[s][0] + '">' + STATUS[s][1] + '</span>'; }

    async function api(path, body) {
        var res = await Auth.fetch('/admin/staff-certificates' + path, body
            ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
        var raw = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(Array.isArray(raw.message) ? raw.message.join(' ') : raw.message || 'Request failed (' + res.status + ')');
        return raw.data;
    }

    async function loadSummary(fillBranches) {
        try {
            var s = await api('/summary');
            $('sum-pending').textContent = s.pending;
            $('sum-verified').textContent = s.verified;
            $('sum-rejected').textContent = s.rejected;
            if (fillBranches) $('f-branch').innerHTML += s.branches.map(function (b) { return '<option value="' + b.id + '">' + esc(b.name) + '</option>'; }).join('');
        } catch (e) { /* the table shows the error */ }
    }

    async function load() {
        var q = new URLSearchParams({ page: pager.page, limit: pager.perPage });
        [['status', 'f-status'], ['type', 'f-type'], ['branchId', 'f-branch'], ['search', 'f-search']].forEach(function (p) {
            var v = $(p[1]).value.trim();
            if (v) q.set(p[0], v);
        });
        try {
            var res = await api('?' + q);
            pager.setTotal(res.meta.total);
            $('tbody').innerHTML = res.data.length ? res.data.map(function (c) {
                return '<tr><td><div class="fw-semibold">' + esc(c.staff.name) + '</div><div class="small text-secondary">' + esc(c.staff.staffCode) + ' &middot; ' + esc(c.staff.location && c.staff.location.name) + '</div></td>' +
                    '<td>' + esc(c.title) + '<div class="small text-secondary">' + TYPE[c.type] + ' &middot; ' + c.yearObtained + '</div></td>' +
                    '<td>' + esc(c.institution) + (c.status === 'PENDING' && c.institutionContactedAt ? '<div class="small text-azure">Contacted ' + date(c.institutionContactedAt) + '</div>' : '') + '</td>' +
                    '<td class="text-nowrap">' + date(c.updatedAt) + '</td><td>' + badge(c.status) + '</td>' +
                    '<td class="text-end"><button class="btn btn-sm" data-open="' + c.id + '">' + (canVerify && c.status === 'PENDING' ? 'Review' : 'View') + '</button></td></tr>';
            }).join('') : '<tr><td colspan="6" class="text-center text-secondary py-4">No certificates here.</td></tr>';
        } catch (e) {
            $('tbody').innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
        }
    }

    async function open(id) {
        $('oc-title').textContent = 'Certificate';
        $('oc-body').innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
        bootstrap.Offcanvas.getOrCreateInstance($('oc-cert')).show();
        try { render(await api('/' + id)); } catch (e) { $('oc-body').innerHTML = '<div class="text-danger">' + esc(e.message) + '</div>'; }
    }

    function render(c) {
        current = c;
        $('oc-title').textContent = c.title;
        var row = function (k, v) { return '<dt class="col-5 text-secondary">' + k + '</dt><dd class="col-7">' + v + '</dd>'; };
        var actions = !canVerify ? '' : '<div class="d-flex flex-wrap gap-2 mb-3">' + (c.status === 'PENDING'
            ? '<button class="btn btn-sm btn-success" data-act="verify">Verify</button><button class="btn btn-sm btn-outline-danger" data-act="reject">Reject</button><button class="btn btn-sm" data-act="contact">Record institution contact</button>'
            : '<button class="btn btn-sm" data-act="reopen">Reopen</button>') + '</div>';
        $('oc-body').innerHTML = actions + (c.file ? DocFiles.listHtml([c.file]) : '<div class="text-danger mb-2">The file is missing.</div>') +
            '<dl class="row small my-3">' +
            row('Status', badge(c.status) + (c.decidedAt ? '<div class="text-secondary">' + esc(c.decidedByName) + ', ' + date(c.decidedAt) + '</div>' : '')) +
            (c.verificationMethod ? row('How', METHOD[c.verificationMethod]) : '') +
            (c.rejectionReason ? row('Reason', esc(c.rejectionReason)) : '') +
            row('Staff member', esc(c.staff.name) + ' (' + esc(c.staff.staffCode) + ')<div class="text-secondary">' + esc(c.staff.currentRole) + ', ' + esc(c.staff.location && c.staff.location.name) + '</div>') +
            row('Type', TYPE[c.type]) + row('Institution', esc(c.institution)) + row('Year obtained', c.yearObtained) +
            row('Certificate number', esc(c.certificateNumber || '-')) + row('Expires', date(c.expiresAt)) + '</dl>' +
            '<h4 class="mb-2">History</h4>' + c.events.map(function (e) {
                return '<div class="border-start ps-3 pb-3 small"><div class="fw-semibold">' + EVENT[e.type] + '</div>' +
                    (e.contact ? '<div>' + esc(e.contact) + '</div>' : '') + (e.note ? '<div style="white-space:pre-line">' + esc(e.note) + '</div>' : '') +
                    '<div class="text-secondary">' + esc(e.actorName) + ', ' + dateTime(e.createdAt) + '</div></div>';
            }).join('');
        if (c.file) DocFiles.bind($('oc-body'), [c.file]);
    }

    // ── Decision form ──────────────────────────────────────────────────────

    var area = function (name, label, max) { return '<label class="form-label" for="mf-' + name + '">' + label + '</label><textarea class="form-control" rows="3" id="mf-' + name + '" maxlength="' + max + '"></textarea>'; };
    var FORMS = {
        verify: {
            title: 'Verify certificate', button: 'Verify', path: '/verify',
            html: '<label class="form-label" for="mf-method">How was it confirmed?</label><select class="form-select mb-3" id="mf-method"><option value="">Choose...</option>' +
                Object.keys(METHOD).map(function (k) { return '<option value="' + k + '">' + METHOD[k] + '</option>'; }).join('') + '</select>' + area('note', 'Note for HR (optional)', 1000),
            body: function () { return { revision: current.revision, method: $('mf-method').value, note: $('mf-note').value }; },
        },
        reject: {
            title: 'Reject certificate', button: 'Reject', path: '/reject', html: area('reason', 'Reason (the staff member will see this)', 500),
            body: function () { return { revision: current.revision, reason: $('mf-reason').value }; },
        },
        contact: {
            title: 'Record institution contact', button: 'Save', path: '/contact-institution',
            html: '<p class="text-secondary small">Use this after you have called, emailed or visited the institution. Nothing is sent from here.</p><label class="form-label" for="mf-contact">Who was contacted</label><input class="form-control mb-3" id="mf-contact" maxlength="200" placeholder="Office, email or phone">' + area('note', 'What was asked or answered (optional)', 1000),
            body: function () { return { contact: $('mf-contact').value, note: $('mf-note').value }; },
        },
        reopen: {
            title: 'Reopen certificate', button: 'Reopen', path: '/reopen', html: '<p class="text-secondary small">It goes back to Pending so it can be checked again.</p>' + area('note', 'Why it needs checking again (HR only)', 1000),
            body: function () { return { note: $('mf-note').value }; },
        },
    };

    function showForm(key) {
        var f = FORMS[key], id = current.id;
        $('mf-title').textContent = f.title;
        $('mf-body').innerHTML = f.html;
        $('mf-submit').textContent = f.button;
        $('mf-error').classList.add('d-none');
        var modal = bootstrap.Modal.getOrCreateInstance($('modal-form'));
        formSubmit = async function () {
            $('mf-submit').disabled = true;
            try {
                render(await api('/' + id + f.path, f.body()));
                modal.hide();
                load();
                loadSummary();
            } catch (e) {
                $('mf-error').textContent = e.message;
                $('mf-error').classList.remove('d-none');
            }
            $('mf-submit').disabled = false;
        };
        modal.show();
    }

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard('staff_certificates:read')) return;
        canVerify = RBAC.can('staff_certificates:verify');
        pager = SimplePager.attach('#pager', { onChange: load });
        var reload = function () { pager.reset(); load(); };
        var debounce;
        $('f-search').addEventListener('input', function () { clearTimeout(debounce); debounce = setTimeout(reload, 300); });
        ['f-status', 'f-type', 'f-branch'].forEach(function (id) { $(id).addEventListener('change', reload); });
        $('mf-submit').addEventListener('click', function () { formSubmit(); });
        $('tbody').addEventListener('click', function (e) { var b = e.target.closest('[data-open]'); if (b) open(b.dataset.open); });
        $('oc-body').addEventListener('click', function (e) { var b = e.target.closest('[data-act]'); if (b) showForm(b.dataset.act); });
        loadSummary(true);
        load();
    });
})();
