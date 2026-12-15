/**
 * Partner Reviews page (partner-reviews.html): customer reviews of partner
 * bookings. Reviews are public as soon as they are written; Hairlux can hide
 * one (it then stops counting towards the partner's rating, score and
 * Hairlux Certified) and show it again.
 * Requires: auth.js, rbac.js, partners.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var U = PartnerUI;
    var esc = U.esc;
    var P = { read: 'partners:read', moderate: 'partners:complaints' };

    var _tab = '';
    var _page = 1;
    var _meta = null;
    var _rows = [];
    var _current = null;
    var _timer = null;
    var _partnerId = new URLSearchParams(location.search).get('partnerId');
    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function showAlert(msg, type) { U.alertBox($('page-alert'), msg, type); }

    async function load() {
        var body = $('list-body');
        body.innerHTML = '<tr><td colspan="5" class="text-center text-secondary py-5">Loading...</td></tr>';
        try {
            var res = await Partners.reviews({
                hidden: _tab || undefined, rating: $('f-rating').value || undefined, search: $('f-search').value.trim() || undefined,
                partnerId: _partnerId || undefined, page: _page, limit: 25,
            });
            _rows = res.data;
            _meta = res.meta;
            $('hidden-count').textContent = res.meta.hidden || '';
            $('page-label').textContent = res.meta.total + ' review' + (res.meta.total === 1 ? '' : 's') + (res.meta.totalPages > 1 ? ' · page ' + res.meta.page + ' of ' + res.meta.totalPages : '');
            $('btn-prev').disabled = res.meta.page <= 1;
            $('btn-next').disabled = res.meta.page >= res.meta.totalPages;
            if (_partnerId && _rows[0]) $('partner-filter').innerHTML = 'Only <a href="partners.html?id=' + esc(_partnerId) + '">' + esc(_rows[0].partner.businessName) + '</a> · <a href="partner-reviews.html">show all</a>';
            body.innerHTML = _rows.length ? _rows.map(function (r) {
                var action = !can(P.moderate) ? '' : r.isHidden
                    ? '<button class="btn btn-sm" data-show="' + esc(r.id) + '">Show again</button>'
                    : '<button class="btn btn-sm btn-outline-danger" data-hide="' + esc(r.id) + '">Hide</button>';
                return '<tr' + (r.isHidden ? ' class="bg-secondary-lt"' : '') + '><td style="max-width:420px">' +
                    '<div>' + U.stars(r.rating) + (r.isHidden ? ' <span class="badge bg-secondary">Hidden</span>' : '') + (r.edited ? ' <span class="small text-secondary">edited</span>' : '') + '</div>' +
                    (r.comment ? '<div class="text-wrap mt-1" style="white-space:pre-wrap">' + esc(r.comment) + '</div>' : '<div class="small text-secondary mt-1">No comment</div>') +
                    '<div class="small text-secondary mt-1">' + U.dateTime(r.createdAt) + ' · ' + esc(r.services.join(', ')) + (r.staff ? ' · with ' + esc(r.staff.name) : '') + '</div>' +
                    (r.isHidden && r.hiddenReason ? '<div class="small text-danger mt-1">Hidden: ' + esc(r.hiddenReason) + '</div>' : '') + '</td>' +
                    '<td><a href="partners.html?id=' + esc(r.partner.id) + '">' + esc(r.partner.businessName) + '</a><div class="small font-monospace"><a href="partner-bookings.html?partnerId=' + esc(r.partner.id) + '">' + esc(r.booking.code) + '</a></div></td>' +
                    '<td>' + esc(r.customer.name) + '<div class="small text-secondary">' + esc(r.customer.email || '') + '</div><div class="small text-secondary">Shown as "' + esc(r.reviewer) + '"</div></td>' +
                    '<td style="max-width:280px">' + (r.reply ? '<div class="text-wrap small" style="white-space:pre-wrap">' + esc(r.reply.text) + '</div><div class="small text-secondary">' + U.date(r.reply.at) + '</div>' : '<span class="text-secondary small">No reply</span>') + '</td>' +
                    '<td class="text-end">' + action + '</td></tr>';
            }).join('') : '<tr><td colspan="5" class="text-center text-secondary py-5">No reviews here.</td></tr>';
        } catch (e) {
            body.innerHTML = '<tr><td colspan="5" class="text-center text-danger py-5">' + esc(e.message) + '</td></tr>';
        }
    }

    function openHide(id) {
        _current = _rows.find(function (x) { return x.id === id; });
        if (!_current) return;
        $('h-review').innerHTML = U.stars(_current.rating) + ' <span class="small text-secondary">' + esc(_current.partner.businessName) + '</span>' + (_current.comment ? '<div class="small mt-1" style="white-space:pre-wrap">' + esc(_current.comment) + '</div>' : '');
        $('h-reason').value = '';
        $('h-error').hidden = true;
        bootstrap.Modal.getOrCreateInstance($('modal-hide')).show();
    }

    $('btn-hide').addEventListener('click', async function () {
        var btn = this;
        var reason = $('h-reason').value.trim();
        if (!reason) { $('h-error').textContent = 'Say why the review is hidden.'; $('h-error').hidden = false; return; }
        btn.disabled = true;
        try {
            await Partners.hideReview(_current.id, reason);
            bootstrap.Modal.getOrCreateInstance($('modal-hide')).hide();
            showAlert('Review hidden. The partner\'s rating and score are updated.', 'success');
            load();
        } catch (e) { $('h-error').textContent = e.message; $('h-error').hidden = false; } finally { btn.disabled = false; }
    });

    document.addEventListener('click', async function (e) {
        var t = e.target.closest('[data-tab],[data-hide],[data-show]');
        if (!t) return;
        e.preventDefault();
        if (t.dataset.hide) return openHide(t.dataset.hide);
        if (t.dataset.show) {
            if (!confirm('Show this review to customers again? It will count towards the partner\'s rating again.')) return;
            try { await Partners.unhideReview(t.dataset.show); showAlert('Review visible again.', 'success'); load(); } catch (err) { showAlert(err.message); }
            return;
        }
        document.querySelectorAll('#tabs .nav-link').forEach(function (n) { n.classList.toggle('active', n === t); });
        _tab = t.dataset.tab;
        _page = 1;
        load();
    });
    $('f-search').addEventListener('input', function () { clearTimeout(_timer); _timer = setTimeout(function () { _page = 1; load(); }, 300); });
    $('f-rating').addEventListener('change', function () { _page = 1; load(); });
    $('btn-prev').addEventListener('click', function () { if (_page > 1) { _page--; load(); } });
    $('btn-next').addEventListener('click', function () { if (_meta && _page < _meta.totalPages) { _page++; load(); } });

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        load();
    });
})();
