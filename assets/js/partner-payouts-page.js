/**
 * Partner Payouts page (partner-payouts.html): balances, payout runs
 * (prepare, approve by a different admin, cancel) and individual payouts
 * (mark a manual payout paid or failed, check a Paystack transfer).
 * Requires: auth.js, rbac.js, partners.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var U = PartnerUI;
    var esc = U.esc;
    var P = { read: 'partners:read', prepare: 'partners:prepare_payouts', approve: 'partners:approve_payouts' };
    var RUN = { DRAFT: { label: 'Waiting for approval', cls: 'bg-yellow-lt' }, APPROVED: { label: 'Sending', cls: 'bg-blue-lt' }, COMPLETED: { label: 'Completed', cls: 'bg-green-lt' }, CANCELLED: { label: 'Cancelled', cls: 'bg-secondary-lt' } };
    var PAYOUT = { PENDING: { label: 'Waiting for approval', cls: 'bg-yellow-lt' }, PROCESSING: { label: 'On its way', cls: 'bg-blue-lt' }, PAID: { label: 'Paid', cls: 'bg-green-lt' }, FAILED: { label: 'Failed', cls: 'bg-red-lt' }, CANCELLED: { label: 'Cancelled', cls: 'bg-secondary-lt' } };

    var _tab = 'balances';
    var _run = null;
    var _formAction = null;
    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function showAlert(msg, type) { U.alertBox($('page-alert'), msg, type); }

    async function loadSummary() {
        try {
            var [s, b] = await Promise.all([Partners.payoutSummary(), Partners.balances({})]);
            renderAuto(s.automatic);
            $('kpi-payable').textContent = U.naira(b.totals.payable);
            $('kpi-payable-sub').textContent = b.totals.payableCount + ' partner' + (b.totals.payableCount === 1 ? '' : 's') + ' can be paid';
            $('kpi-pending').textContent = U.naira(b.totals.pending);
            $('kpi-drafts').textContent = s.drafts;
            $('kpi-progress').textContent = s.transfersInProgress + s.manualToPay;
            $('kpi-progress-sub').textContent = s.manualToPay ? s.manualToPay + ' manual payout(s) to pay from the bank' : 'Paystack transfers settling';
        } catch (e) { /* the list still loads */ }
    }

    /** What the schedule does next, and how the last one went. */
    function renderAuto(a) {
        var on = a && a.mode !== 'OFF';
        $('auto-note').hidden = !on;
        if (!on) return;
        $('auto-note').innerHTML = '<div><strong>Automatic payouts are on.</strong> Next: ' + U.dateTime(a.nextRunAt) + (a.mode === 'SEND' ? ', sent by Paystack within the limits' : ', prepared for an admin to approve') + '.' +
            (a.lastRunAt ? '<div class="small text-secondary">Last: ' + U.dateTime(a.lastRunAt) + '. ' + esc(a.lastResult || '') + '</div>' : '') +
            ' <a href="partner-settings.html">Change</a></div>';
    }

    async function load() {
        var body = $('list-body');
        body.innerHTML = '<tr><td class="text-center text-secondary py-5">Loading...</td></tr>';
        try {
            if (_tab === 'balances') {
                var b = await Partners.balances({});
                $('list-head').innerHTML = '<tr><th>Partner</th><th class="text-end">Available</th><th class="text-end">On hold</th><th>Payout account</th><th>Can be paid?</th></tr>';
                body.innerHTML = b.data.length ? b.data.map(function (r) {
                    return '<tr><td><a href="partners.html?id=' + esc(r.partnerId) + '">' + esc(r.businessName) + '</a></td><td class="text-end">' + U.naira(r.available) + '</td><td class="text-end">' + U.naira(r.pending) + '</td>' +
                        '<td>' + (r.payoutAccount ? esc(r.payoutAccount.bankName) + ' ' + esc(r.payoutAccount.accountNumber) + '<div class="small text-secondary">' + esc(r.payoutAccount.accountName) + '</div>' : '<span class="text-danger">None</span>') + '</td>' +
                        '<td>' + (r.canBePaid ? '<span class="badge bg-green-lt">Yes</span>' : '<span class="small text-secondary">' + esc(r.blockers.join('; ')) + '</span>') + '</td></tr>';
                }).join('') : '<tr><td colspan="5" class="text-center text-secondary py-5">No partner has earnings yet.</td></tr>';
            } else if (_tab === 'runs') {
                var runs = await Partners.runs({ limit: 50 });
                $('list-head').innerHTML = '<tr><th>Run</th><th>Status</th><th class="text-end">Payouts</th><th class="text-end">Total</th><th>Prepared</th><th>Approved</th><th></th></tr>';
                body.innerHTML = runs.data.length ? runs.data.map(function (r) {
                    return '<tr><td class="font-monospace">' + esc(r.code) + '</td><td>' + U.badge(RUN, r.status) + '</td><td class="text-end">' + r.payoutCount + '</td><td class="text-end">' + U.naira(r.totalAmount) + '</td>' +
                        '<td>' + U.dateTime(r.preparedAt) + '<div class="small text-secondary">' + esc(r.preparedBy || '') + '</div></td><td>' + (r.approvedAt ? U.dateTime(r.approvedAt) + '<div class="small text-secondary">' + esc(r.approvedBy || '') + '</div>' : '-') + '</td>' +
                        '<td class="text-end"><button class="btn btn-sm" data-run="' + esc(r.id) + '">Open</button></td></tr>';
                }).join('') : '<tr><td colspan="7" class="text-center text-secondary py-5">No payout runs yet.</td></tr>';
            } else {
                var p = await Partners.payouts({ limit: 100 });
                $('list-head').innerHTML = '<tr><th>Partner</th><th>Status</th><th class="text-end">Amount</th><th>Account</th><th>Run</th><th>Date</th><th></th></tr>';
                body.innerHTML = p.data.length ? p.data.map(payoutRow).join('') : '<tr><td colspan="7" class="text-center text-secondary py-5">No payouts yet.</td></tr>';
            }
        } catch (e) {
            body.innerHTML = '<tr><td class="text-center text-danger py-5">' + esc(e.message) + '</td></tr>';
        }
    }

    function payoutActions(p) {
        if (p.status !== 'PROCESSING' || !can(P.prepare)) return '';
        return p.method === 'MANUAL'
            ? '<div class="btn-list justify-content-end"><button class="btn btn-sm btn-success" data-paid="' + esc(p.id) + '">Mark paid</button><button class="btn btn-sm btn-outline-danger" data-failed="' + esc(p.id) + '">Mark failed</button></div>'
            : '<button class="btn btn-sm" data-check="' + esc(p.id) + '">Check status</button>';
    }
    function payoutRow(p) {
        return '<tr><td>' + esc(p.partner ? p.partner.businessName : '') + '</td><td>' + U.badge(PAYOUT, p.status) + (p.failureReason ? '<div class="small text-danger">' + esc(p.failureReason) + '</div>' : '') +
            (p.status === 'PENDING' && p.holdReason ? '<div class="small text-secondary">' + esc(p.holdReason) + '</div>' : '') + '</td>' +
            '<td class="text-end">' + U.naira(p.amount) + '</td><td>' + (p.bankName ? esc(p.bankName) + ' ' + esc(p.accountNumber) + '<div class="small text-secondary">' + esc(p.accountName || '') + '</div>' : '-') + '</td>' +
            '<td class="font-monospace small">' + esc(p.runCode || '-') + '</td><td>' + U.dateTime(p.paidAt || p.approvedAt || p.createdAt) + '</td><td class="text-end">' + payoutActions(p) + '</td></tr>';
    }

    async function openRun(id) {
        $('run-title').textContent = 'Loading...';
        $('run-body').innerHTML = '';
        $('run-footer').innerHTML = '';
        bootstrap.Modal.getOrCreateInstance($('modal-run')).show();
        try { _run = await Partners.run(id); renderRun(); } catch (e) { $('run-body').innerHTML = '<div class="alert alert-danger">' + esc(e.message) + '</div>'; }
    }
    function renderRun() {
        var r = _run;
        $('run-title').innerHTML = '<span class="font-monospace">' + esc(r.code) + '</span> ' + U.badge(RUN, r.status);
        $('run-body').innerHTML = '<p>' + r.payoutCount + ' payout(s), ' + U.naira(r.totalAmount) + '. Prepared by ' + esc(r.preparedBy || '-') + ' on ' + U.dateTime(r.preparedAt) + (r.note ? ' · ' + esc(r.note) : '') + '.</p>' +
            '<div class="table-responsive"><table class="table table-sm"><thead><tr><th>Partner</th><th>Status</th><th class="text-end">Amount</th><th>Account</th><th>Run</th><th>Date</th><th></th></tr></thead><tbody>' + (r.payouts || []).map(payoutRow).join('') + '</tbody></table></div>';
        var b = [];
        if (r.status === 'DRAFT') {
            if (can(P.prepare)) b.push('<button class="btn btn-outline-danger" data-run-cancel>Cancel run</button>');
            if (can(P.approve)) b.push('<button class="btn btn-success" data-run-approve>Approve and send money</button>');
        }
        $('run-footer').innerHTML = '<button class="btn btn-link link-secondary me-auto" data-bs-dismiss="modal">Close</button>' + b.join('');
    }

    function openForm(title, help, fields, label, cls, action) {
        $('form-title').textContent = title; $('form-help').innerHTML = help; $('form-fields').innerHTML = fields; $('form-error').hidden = true;
        $('btn-form-confirm').textContent = label; $('btn-form-confirm').className = 'btn ' + cls; _formAction = action;
        bootstrap.Modal.getOrCreateInstance($('modal-form')).show();
    }
    function val(id) { var el = $(id); return el ? el.value.trim() : ''; }
    function refresh() { loadSummary(); load(); if (_run && $('modal-run').classList.contains('show')) openRun(_run.id); }

    $('btn-form-confirm').addEventListener('click', async function () {
        var btn = this; btn.disabled = true;
        try { await _formAction(); bootstrap.Modal.getOrCreateInstance($('modal-form')).hide(); refresh(); } catch (e) { $('form-error').textContent = e.message; $('form-error').hidden = false; } finally { btn.disabled = false; }
    });

    $('btn-prepare').addEventListener('click', function () {
        openForm('Prepare a payout run', 'Adds every partner who can be paid now. A different admin must approve it before any money is sent.',
            '<label class="form-label">Note (optional)</label><input class="form-control" id="ff-note" maxlength="300">', 'Prepare run', 'btn-primary',
            async function () { var r = await Partners.prepareRun(val('ff-note') || undefined); showAlert('Run ' + r.code + ' prepared: ' + r.payoutCount + ' payout(s), ' + U.naira(r.totalAmount) + '. Ask another admin to approve it.', 'success'); });
    });

    document.addEventListener('click', async function (e) {
        var t = e.target.closest('[data-tab],[data-run],[data-run-approve],[data-run-cancel],[data-paid],[data-failed],[data-check]');
        if (!t) return;
        e.preventDefault();
        if (t.dataset.tab) {
            document.querySelectorAll('#tabs .nav-link').forEach(function (n) { n.classList.toggle('active', n === t); });
            _tab = t.dataset.tab; return load();
        }
        if (t.dataset.run) return openRun(t.dataset.run);
        try {
            if (t.hasAttribute('data-run-approve')) {
                return openForm('Approve ' + _run.code, 'Sends ' + U.naira(_run.totalAmount) + ' to ' + _run.payoutCount + ' partner(s). Each payout is re-checked against the partner\'s balance now.', '', 'Approve and send', 'btn-success',
                    async function () { _run = await Partners.approveRun(_run.id); showAlert('Run approved.', 'success'); });
            }
            if (t.hasAttribute('data-run-cancel')) { _run = await Partners.cancelRun(_run.id); return refresh(); }
            if (t.dataset.check) { await Partners.checkStatus(t.dataset.check); return refresh(); }
            if (t.dataset.paid) {
                var id = t.dataset.paid;
                return openForm('Mark payout paid', 'Enter the reference of the bank transfer you made.', '<label class="form-label required">Bank reference</label><input class="form-control" id="ff-ref" maxlength="120">', 'Mark paid', 'btn-success',
                    async function () { if (!val('ff-ref')) throw new Error('Enter the reference.'); await Partners.markPaid(id, val('ff-ref')); });
            }
            if (t.dataset.failed) {
                var fid = t.dataset.failed;
                return openForm('Mark payout failed', 'The money goes back on the partner\'s balance for the next run.', '<label class="form-label required">Reason</label><textarea class="form-control" id="ff-reason" rows="3"></textarea>', 'Mark failed', 'btn-danger',
                    async function () { if (!val('ff-reason')) throw new Error('Write a reason.'); await Partners.markFailed(fid, val('ff-reason')); });
            }
        } catch (err) { showAlert(err.message); }
    });

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        if (!can(P.prepare)) $('btn-prepare').hidden = true;
        loadSummary();
        load();
    });
})();
