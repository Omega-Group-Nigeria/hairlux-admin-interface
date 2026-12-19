/**
 * Partner Bookings page (partner-bookings.html): monitor bookings customers
 * made with partners, see each one's history, and cancel/refund or confirm
 * when support needs to step in.
 * Requires: auth.js, rbac.js, partners.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var U = PartnerUI;
    var esc = U.esc;
    var P = { read: 'partners:read', manage: 'partners:manage_bookings' };
    var EVENTS = {
        CREATED: 'Booked and paid', ACCEPTED: 'Accepted by the partner', REJECTED: 'Rejected by the partner', RESCHEDULED: 'Moved',
        CANCELLED: 'Cancelled', EXPIRED: 'Not accepted in time (refunded)', CUSTOMER_ARRIVED: 'Customer said they arrived', CUSTOMER_ARRIVED_LOCATION: 'Customer arrived (phone location)', CHECKED_IN: 'Checked in',
        STARTED: 'Service started', COMPLETED: 'Marked done', NO_SHOW: 'Marked no-show', CONFIRMED: 'Confirmed (earnings released)', REFUNDED: 'Refunded',
    };

    var _status = '';
    var _page = 1;
    var _meta = null;
    var _booking = null;
    var _formAction = null;
    var _timer = null;
    var _partnerId = new URLSearchParams(location.search).get('partnerId');

    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function showAlert(msg, type) { U.alertBox($('page-alert'), msg, type); }

    async function load() {
        $('list-body').innerHTML = '<tr><td colspan="8" class="text-center text-secondary py-5">Loading...</td></tr>';
        try {
            var res = await Partners.bookings({
                status: _status || undefined, search: $('f-search').value.trim() || undefined, from: $('f-from').value || undefined, to: $('f-to').value || undefined,
                partnerId: _partnerId || undefined, page: _page, limit: 50,
            });
            _meta = res.meta;
            var n = document.querySelector('[data-count="NEW"]');
            if (n) n.textContent = res.meta.byStatus.NEW || '';
            $('results-label').textContent = res.meta.total + ' booking' + (res.meta.total === 1 ? '' : 's');
            $('page-label').textContent = res.meta.totalPages > 1 ? 'Page ' + res.meta.page + ' of ' + res.meta.totalPages : '';
            $('btn-prev').disabled = res.meta.page <= 1;
            $('btn-next').disabled = res.meta.page >= res.meta.totalPages;
            if (_partnerId && res.data[0]) {
                $('partner-filter').hidden = false;
                $('partner-filter').innerHTML = 'Showing bookings for <strong>' + esc(res.data[0].partner.businessName) + '</strong> · <a href="partner-bookings.html">show all</a>';
            }
            if (!res.data.length) { $('list-body').innerHTML = '<tr><td colspan="8" class="text-center text-secondary py-5">No bookings here.</td></tr>'; return; }
            $('list-body').innerHTML = res.data.map(function (b) {
                return '<tr class="cursor-pointer" data-open="' + esc(b.id) + '">' +
                    '<td><a href="#" data-open="' + esc(b.id) + '" class="font-monospace">' + esc(b.code) + '</a><div class="small text-secondary">' + U.date(b.createdAt) + '</div></td>' +
                    '<td>' + U.dateTime(b.startAt) + '</td>' +
                    '<td><a href="partners.html?id=' + esc(b.partner.id) + '">' + esc(b.partner.businessName) + '</a></td>' +
                    '<td>' + esc(b.customer.name) + '<div class="small text-secondary">' + esc(b.customer.phone || '') + '</div></td>' +
                    '<td class="text-wrap" style="max-width:220px">' + esc(b.services.map(function (s) { return s.quantity > 1 ? s.name + ' x' + s.quantity : s.name; }).join(', ')) + '</td>' +
                    '<td>' + U.badge(U.BOOKING, b.status) + '</td>' +
                    '<td class="text-end">' + U.naira(b.total) + (b.refundedAmount ? '<div class="small text-secondary">' + U.naira(b.refundedAmount) + ' refunded</div>' : '') + '</td>' +
                    '<td class="text-end">' + U.naira(b.commissionAmount) + '</td></tr>';
            }).join('');
        } catch (e) {
            $('list-body').innerHTML = '<tr><td colspan="8" class="text-center text-danger py-5">' + esc(e.message) + '</td></tr>';
        }
    }

    async function open(id) {
        $('booking-title').textContent = 'Loading...';
        $('booking-body').innerHTML = '<div class="text-center text-secondary py-5">Loading...</div>';
        $('booking-footer').innerHTML = '';
        bootstrap.Modal.getOrCreateInstance($('modal-booking')).show();
        try { _booking = await Partners.booking(id); render(); } catch (e) { $('booking-body').innerHTML = '<div class="alert alert-danger">' + esc(e.message) + '</div>'; }
    }

    function row(label, value) { return '<div class="col-sm-6 mb-2"><div class="text-secondary small">' + esc(label) + '</div><div>' + (value || '<span class="text-secondary">-</span>') + '</div></div>'; }

    function render() {
        var b = _booking;
        $('booking-title').innerHTML = '<span class="font-monospace">' + esc(b.code) + '</span> ' + U.badge(U.BOOKING, b.status);
        var rule = b.commissionRule || {};
        var h = [];
        h.push('<div class="row">' +
            row('When', U.dateTime(b.startAt) + ' – ' + new Date(b.endAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) +
            row('Partner', '<a href="partners.html?id=' + esc(b.partner.id) + '">' + esc(b.partner.businessName) + '</a><div class="small text-secondary">' + esc(b.partner.phone || '') + '</div>') +
            row('Customer', esc(b.customer.name) + '<div class="small text-secondary">' + esc([b.customer.phone, b.customer.email].filter(Boolean).join(' · ')) + '</div>') +
            row('Staff', esc(b.staff ? b.staff.name : 'Any')) +
            row('Services', b.services.map(function (s) { return esc(s.name) + (s.quantity > 1 ? ' x' + s.quantity : '') + ' · ' + U.naira(s.price) + ' · ' + s.durationMinutes + ' min'; }).join('<br>')) +
            row('Customer note', esc(b.customerNote)) +
            row('Paid', U.naira(b.total) + ' from the Hairlux wallet<div class="small text-secondary font-monospace">' + esc(b.paymentReference) + '</div>') +
            row('Refunded', b.refundedAmount ? U.naira(b.refundedAmount) + ' on ' + U.dateTime(b.refundedAt) : '') +
            row('Hairlux commission', U.naira(b.commissionAmount) + ' <span class="small text-secondary">(' + (rule.percent || 0) + '%' + (rule.fixedAmount ? ' + ' + U.naira(rule.fixedAmount) : '') + ', ' + esc(String(rule.scope || '').toLowerCase()) + ' rule)</span>') +
            row('Partner share', U.naira(b.partnerAmount) + (b.earningsPostedAt ? ' <span class="badge bg-green-lt">released ' + U.date(b.earningsPostedAt) + '</span>' : ' <span class="badge bg-secondary-lt">not released yet</span>')) +
            (b.rejectReason ? row('Reject reason', esc(b.rejectReason)) : '') +
            (b.cancelReason ? row('Cancel reason', esc(b.cancelReason) + ' <span class="small text-secondary">(' + esc((b.cancelledBy || '').toLowerCase()) + ')</span>') : '') +
            '</div>');
        if (b.complaints && b.complaints.length) {
            h.push('<h4 class="mt-3">Complaints</h4>' + b.complaints.map(function (c) {
                return '<div class="border rounded p-2 mb-2"><div class="small text-secondary">' + esc(c.code) + ' · ' + esc(c.category) + ' · ' + esc(c.status.toLowerCase()) + '</div><div>' + esc(c.description) + '</div>' +
                    (c.partnerResponse ? '<div class="small mt-1"><strong>Partner:</strong> ' + esc(c.partnerResponse) + '</div>' : '') + (c.resolution ? '<div class="small mt-1"><strong>Decision:</strong> ' + esc(c.resolution) + '</div>' : '') + '</div>';
            }).join(''));
        }
        h.push('<h4 class="mt-3">History</h4><ul class="list-unstyled small mb-0">' + b.history.map(function (e) {
            var extra = e.type === 'RESCHEDULED' && e.data ? ' (' + U.dateTime(e.data.from) + ' → ' + U.dateTime(e.data.to) + ')' : '';
            if (e.type === 'CUSTOMER_ARRIVED_LOCATION' && e.data && e.data.distanceMeters != null) extra = ' (' + Number(e.data.distanceMeters) + ' m away)';
            return '<li class="mb-1"><span class="text-secondary">' + U.dateTime(e.createdAt) + '</span> · ' + esc(EVENTS[e.type] || e.type) + extra + (e.note ? ': ' + esc(e.note) : '') + ' <span class="text-secondary">(' + esc((e.actorRole || '').toLowerCase()) + ')</span></li>';
        }).join('') + '</ul>');
        $('booking-body').innerHTML = h.join('');

        var btns = [];
        if (can(P.manage)) {
            if (['NEW', 'ACCEPTED', 'CONFIRMED', 'IN_PROGRESS'].indexOf(b.status) >= 0) btns.push('<button class="btn btn-outline-danger" data-act="cancel">Cancel and refund</button>');
            if (!b.earningsPostedAt && ['COMPLETED', 'NO_SHOW'].indexOf(b.status) >= 0) {
                btns.push('<button class="btn btn-outline-warning" data-act="refund">Partial refund</button>');
                btns.push('<button class="btn btn-success" data-act="confirm">Confirm and release earnings</button>');
            }
        }
        $('booking-footer').innerHTML = '<button class="btn btn-link link-secondary me-auto" data-bs-dismiss="modal">Close</button>' + btns.join('');
    }

    function openForm(title, help, fields, label, cls, action) {
        $('form-title').textContent = title;
        $('form-help').innerHTML = help;
        $('form-fields').innerHTML = fields;
        $('form-error').hidden = true;
        $('btn-form-confirm').textContent = label;
        $('btn-form-confirm').className = 'btn ' + cls;
        _formAction = action;
        bootstrap.Modal.getOrCreateInstance($('modal-form')).show();
    }
    function val(id) { var el = $(id); return el ? el.value.trim() : ''; }

    function act(name) {
        var b = _booking;
        if (name === 'cancel') {
            openForm('Cancel booking ' + b.code, 'The customer and partner are told. The refund goes to the customer\'s Hairlux wallet.',
                '<label class="form-label required">Reason</label><textarea class="form-control mb-3" id="ff-reason" rows="3"></textarea>' +
                '<label class="form-label">Refund (₦)</label><input type="number" min="0" step="0.01" class="form-control" id="ff-amount" value="' + (b.total - b.refundedAmount) + '"><div class="form-hint">Leave as is for a full refund.</div>',
                'Cancel booking', 'btn-danger', async function () { if (!val('ff-reason')) throw new Error('Write a reason.'); _booking = await Partners.cancelBooking(b.id, val('ff-reason'), Number(val('ff-amount'))); render(); load(); });
        } else if (name === 'refund') {
            openForm('Partial refund', 'Takes the amount off the partner\'s share before it is released (commission is worked out again on what is left).',
                '<label class="form-label required">Amount (₦)</label><input type="number" min="1" step="0.01" class="form-control mb-3" id="ff-amount"><label class="form-label required">Reason</label><textarea class="form-control" id="ff-reason" rows="3"></textarea>',
                'Refund', 'btn-warning', async function () { var a = Number(val('ff-amount')); if (!a || !val('ff-reason')) throw new Error('Enter the amount and a reason.'); _booking = await Partners.refundBooking(b.id, a, val('ff-reason')); render(); load(); });
        } else if (name === 'confirm') {
            openForm('Confirm booking', 'Releases ' + U.naira(b.partnerAmount) + ' to the partner\'s balance. Use this once any complaint is settled.', '', 'Confirm', 'btn-success',
                async function () { _booking = await Partners.confirmBooking(b.id); render(); load(); });
        }
    }

    $('btn-form-confirm').addEventListener('click', async function () {
        var btn = this;
        btn.disabled = true;
        try { await _formAction(); bootstrap.Modal.getOrCreateInstance($('modal-form')).hide(); } catch (e) { $('form-error').textContent = e.message; $('form-error').hidden = false; } finally { btn.disabled = false; }
    });
    document.addEventListener('click', function (e) {
        var t = e.target.closest('[data-open],[data-act]');
        if (!t) return;
        if (t.tagName === 'A' && t.getAttribute('href') && t.getAttribute('href') !== '#') return;
        e.preventDefault();
        if (t.dataset.open) open(t.dataset.open); else act(t.dataset.act);
    });
    $('status-tabs').addEventListener('click', function (e) {
        var a = e.target.closest('[data-status]');
        if (!a) return;
        e.preventDefault();
        document.querySelectorAll('#status-tabs .nav-link').forEach(function (n) { n.classList.toggle('active', n === a); });
        _status = a.dataset.status;
        _page = 1;
        load();
    });
    $('f-search').addEventListener('input', function () { clearTimeout(_timer); _timer = setTimeout(function () { _page = 1; load(); }, 300); });
    ['f-from', 'f-to'].forEach(function (id) { $(id).addEventListener('change', function () { _page = 1; load(); }); });
    $('btn-prev').addEventListener('click', function () { if (_page > 1) { _page--; load(); } });
    $('btn-next').addEventListener('click', function () { if (_meta && _page < _meta.totalPages) { _page++; load(); } });

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        load();
    });
})();
