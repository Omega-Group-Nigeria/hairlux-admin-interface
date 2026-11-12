/**
 * Partner Complaints & Announcements page (partner-complaints.html):
 * customer complaints about partner bookings (with the partner's side), and
 * announcements to partners (in-app inbox + push).
 * Requires: auth.js, rbac.js, partners.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var U = PartnerUI;
    var esc = U.esc;
    var P = { read: 'partners:read', complaints: 'partners:complaints', announce: 'partners:announce' };
    var CATS = { QUALITY: 'Service quality', HYGIENE: 'Hygiene', LATE: 'Lateness', RUDE: 'Rude / unprofessional', PRICING: 'Pricing', NO_SHOW_BY_PARTNER: 'Partner did not show', OTHER: 'Other' };
    var AUD = { ACTIVE: 'Active partners', ALL_APPROVED: 'All approved partners', CATEGORY: 'One category' };

    var _tab = 'OPEN';
    var _rows = [];
    var _current = null;
    var _partnerId = new URLSearchParams(location.search).get('partnerId');
    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function showAlert(msg, type) { U.alertBox($('page-alert'), msg, type); }

    async function load() {
        var body = $('list-body');
        var announcements = _tab === '@announcements';
        $('announce-form').hidden = !announcements || !can(P.announce);
        body.innerHTML = '<tr><td class="text-center text-secondary py-5">Loading...</td></tr>';
        try {
            if (announcements) {
                var rows = await Partners.announcements();
                $('list-head').innerHTML = '<tr><th>Sent</th><th>Title</th><th>To</th><th class="text-end">Partners</th><th>By</th></tr>';
                body.innerHTML = rows.length ? rows.map(function (a) {
                    return '<tr><td>' + U.dateTime(a.createdAt) + '</td><td><div class="fw-semibold">' + esc(a.title) + '</div><div class="small text-secondary text-wrap" style="max-width:480px">' + esc(a.body) + '</div></td><td>' + esc(AUD[a.audience] || a.audience) + '</td><td class="text-end">' + a.recipients + '</td><td>' + esc(a.sentBy || '') + '</td></tr>';
                }).join('') : '<tr><td colspan="5" class="text-center text-secondary py-5">No announcements sent yet.</td></tr>';
                return;
            }
            var res = await Partners.complaints({ status: _tab, partnerId: _partnerId || undefined, limit: 100 });
            _rows = res.data;
            var n = document.querySelector('[data-count="OPEN"]');
            if (n) n.textContent = res.meta.byStatus.OPEN || '';
            $('list-head').innerHTML = '<tr><th>Complaint</th><th>Partner</th><th>Booking</th><th>Customer</th><th>Partner replied</th><th></th></tr>';
            body.innerHTML = _rows.length ? _rows.map(function (c) {
                return '<tr><td><div class="fw-semibold">' + esc(CATS[c.category] || c.category) + '</div><div class="small text-secondary">' + esc(c.code) + ' · ' + U.date(c.createdAt) + '</div><div class="small text-wrap" style="max-width:360px">' + esc(c.description) + '</div></td>' +
                    '<td><a href="partners.html?id=' + esc(c.partner.id) + '">' + esc(c.partner.businessName) + '</a></td>' +
                    '<td>' + (c.booking ? '<a href="partner-bookings.html?partnerId=' + esc(c.partner.id) + '" class="font-monospace">' + esc(c.booking.code) + '</a><div class="small text-secondary">' + U.naira(c.booking.total) + '</div>' : '-') + '</td>' +
                    '<td>' + (c.customer ? esc(c.customer.firstName + ' ' + c.customer.lastName) + '<div class="small text-secondary">' + esc(c.customer.phone || '') + '</div>' : '-') + '</td>' +
                    '<td>' + (c.partnerResponse ? '<span class="badge bg-green-lt">Yes</span>' : '<span class="text-secondary">Not yet</span>') + '</td>' +
                    '<td class="text-end"><button class="btn btn-sm btn-primary" data-open="' + esc(c.id) + '">Open</button></td></tr>';
            }).join('') : '<tr><td colspan="6" class="text-center text-secondary py-5">No complaints here.</td></tr>';
        } catch (e) {
            body.innerHTML = '<tr><td class="text-center text-danger py-5">' + esc(e.message) + '</td></tr>';
        }
    }

    function open(id) {
        var c = _rows.find(function (x) { return x.id === id; });
        if (!c) return;
        _current = c;
        $('c-title').textContent = c.code + ' · ' + (CATS[c.category] || c.category);
        $('c-body').innerHTML = '<p><strong>' + esc(c.partner.businessName) + '</strong>' + (c.booking ? ' · booking <span class="font-monospace">' + esc(c.booking.code) + '</span> on ' + U.dateTime(c.booking.startAt) : '') + '</p>' +
            '<div class="mb-3"><div class="text-secondary small">Customer said</div><div style="white-space:pre-wrap">' + esc(c.description) + '</div></div>' +
            '<div class="mb-3"><div class="text-secondary small">Partner\'s side</div><div style="white-space:pre-wrap">' + (c.partnerResponse ? esc(c.partnerResponse) + '<div class="small text-secondary">' + U.dateTime(c.partnerRespondedAt) + '</div>' : '<span class="text-secondary">No reply yet</span>') + '</div></div>' +
            (c.booking ? '<a class="btn btn-sm" href="partner-bookings.html?partnerId=' + esc(c.partner.id) + '">Open the booking to refund or confirm</a>' : '');
        $('c-status').value = c.status;
        $('c-resolution').value = c.resolution || '';
        $('c-error').hidden = true;
        $('c-form').hidden = !can(P.complaints);
        $('btn-c-save').hidden = !can(P.complaints);
        bootstrap.Modal.getOrCreateInstance($('modal-complaint')).show();
    }

    $('btn-c-save').addEventListener('click', async function () {
        var btn = this; btn.disabled = true; $('c-error').hidden = true;
        try {
            await Partners.updateComplaint(_current.id, { status: $('c-status').value, resolution: $('c-resolution').value });
            bootstrap.Modal.getOrCreateInstance($('modal-complaint')).hide();
            showAlert('Complaint updated.', 'success');
            load();
        } catch (e) { $('c-error').textContent = e.message; $('c-error').hidden = false; } finally { btn.disabled = false; }
    });

    $('an-audience').addEventListener('change', function () { $('an-cat-wrap').hidden = this.value !== 'CATEGORY'; });
    $('btn-announce').addEventListener('click', async function () {
        var btn = this; $('an-error').hidden = true;
        var title = $('an-title').value.trim(), body = $('an-body').value.trim();
        if (!title || !body) { $('an-error').textContent = 'Write a title and a message.'; $('an-error').hidden = false; return; }
        if (!confirm('Send "' + title + '" to ' + ($('an-audience').selectedOptions[0].textContent) + '?')) return;
        btn.disabled = true;
        try {
            var r = await Partners.announce({ title: title, body: body, audience: $('an-audience').value, categoryId: $('an-audience').value === 'CATEGORY' ? $('an-category').value : undefined });
            $('an-title').value = ''; $('an-body').value = '';
            showAlert('Sent to ' + r.recipients + ' partner(s).', 'success');
            load();
        } catch (e) { $('an-error').textContent = e.message; $('an-error').hidden = false; } finally { btn.disabled = false; }
    });

    document.addEventListener('click', function (e) {
        var t = e.target.closest('[data-tab],[data-open]');
        if (!t) return;
        e.preventDefault();
        if (t.dataset.open) return open(t.dataset.open);
        document.querySelectorAll('#tabs .nav-link').forEach(function (n) { n.classList.toggle('active', n === t); });
        _tab = t.dataset.tab;
        load();
    });

    document.addEventListener('DOMContentLoaded', async function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        try {
            var cats = await Partners.categories();
            $('an-category').innerHTML = cats.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('');
        } catch (e) { /* only needed for category announcements */ }
        load();
    });
})();
