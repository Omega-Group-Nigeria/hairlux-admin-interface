/**
 * Partner Settings page (partner-settings.html): booking and payout rules,
 * automatic payouts, review window and Hairlux Certified rules, automatic arrival,
 * commission rules (default and per category) and business categories.
 * Requires: auth.js, rbac.js, partners.js, tabler.min.js
 */
(function () {
    'use strict';

    var U = PartnerUI;
    var esc = U.esc;
    var P = { read: 'partners:read', manage: 'partners:manage_settings', approve: 'partners:approve_payouts' };
    var NUM = ['acceptWindowMinutes', 'autoConfirmHours', 'earningsHoldDays', 'payoutMinimum', 'slotIntervalMinutes', 'minNoticeMinutes', 'maxAdvanceDays', 'customerFreeCancelHours', 'noShowRefundPercent',
        'reviewWindowDays', 'scoreWindowDays', 'certificationMinScore', 'certificationMinRating', 'certificationMinReviews', 'certificationMinCompletedBookings',
        'arrivalRadiusMeters', 'arrivalWindowBeforeMinutes'];
    var AUTO_NUM = ['autoPayoutWeekday', 'autoPayoutMonthDay', 'autoPayoutHour', 'autoPayoutMaxPerPartner', 'autoPayoutMaxPerRun'];
    var AUTO_TEXT = ['autoPayoutMode', 'autoPayoutFrequency'];
    var BOOL = ['acceptingApplications', 'requireServiceReview', 'autoArrivalEnabled'];
    var TEXT = ['payoutMethod', 'agreementVersion'];
    var _categories = [];

    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function showAlert(msg, type) { U.alertBox($('page-alert'), msg, type); }
    function err(id, msg) { $(id).textContent = msg || ''; $(id).hidden = !msg; }

    async function loadSettings() {
        var s = await Partners.settings();
        BOOL.forEach(function (k) { $('s-' + k).checked = !!s[k]; });
        NUM.concat(AUTO_NUM).forEach(function (k) { $('s-' + k).value = Number(s[k]); });
        TEXT.concat(AUTO_TEXT).forEach(function (k) { $('s-' + k).value = s[k]; });
        showAutoFields();
    }

    /** Only the automatic payout fields that matter for the chosen mode and frequency. */
    function showAutoFields() {
        var mode = $('s-autoPayoutMode').value, freq = $('s-autoPayoutFrequency').value;
        document.querySelectorAll('[data-auto]').forEach(function (el) {
            el.hidden = mode === 'OFF' || (el.dataset.freq && el.dataset.freq !== freq) || (el.hasAttribute('data-send') && mode !== 'SEND');
        });
        $('auto-send-hint').hidden = mode !== 'SEND';
    }
    ['s-autoPayoutMode', 's-autoPayoutFrequency'].forEach(function (id) { $(id).addEventListener('change', showAutoFields); });

    async function loadRules() {
        var rules = await Partners.commissionRules();
        $('rules').innerHTML = '<table class="table table-sm mb-0"><tbody>' + rules.map(function (r) {
            var who = r.scope === 'DEFAULT' ? '<strong>Default</strong>' : r.scope === 'CATEGORY' ? 'Category: ' + esc(r.category ? r.category.name : '') : 'Partner: <a href="partners.html?id=' + esc(r.partner ? r.partner.id : '') + '">' + esc(r.partner ? r.partner.businessName : '') + '</a>';
            var del = can(P.manage) && r.scope === 'CATEGORY' ? '<button class="btn btn-sm btn-ghost-danger" data-del-rule="' + esc(r.id) + '">Remove</button>' : '';
            return '<tr><td>' + who + (r.isActive ? '' : ' <span class="badge bg-secondary-lt">off</span>') + '</td><td class="text-end">' + r.percent + '%' + (r.fixedAmount ? ' + ' + U.naira(r.fixedAmount) : '') + '</td><td class="text-end">' + del + '</td></tr>';
        }).join('') + '</tbody></table>';
    }

    async function loadCategories() {
        _categories = await Partners.categories();
        $('r-scope').innerHTML = '<option value="DEFAULT">Default (all partners)</option>' + _categories.map(function (c) { return '<option value="' + esc(c.id) + '">Category: ' + esc(c.name) + '</option>'; }).join('');
        $('categories').innerHTML = _categories.map(function (c) {
            var toggle = can(P.manage) ? '<button class="btn btn-sm ms-auto" data-cat-toggle="' + esc(c.id) + '">' + (c.isActive ? 'Hide' : 'Show') + '</button>' : '';
            return '<div class="list-group-item d-flex align-items-center"><div>' + esc(c.name) + (c.isActive ? '' : ' <span class="badge bg-secondary-lt">hidden</span>') + '<div class="small text-secondary">' + (c._count ? c._count.partners : 0) + ' partner(s)</div></div>' + toggle + '</div>';
        }).join('') || '<div class="list-group-item text-secondary">No categories yet.</div>';
    }

    $('btn-save-settings').addEventListener('click', async function () {
        var btn = this; btn.disabled = true; err('s-error');
        try {
            var payload = {};
            BOOL.forEach(function (k) { payload[k] = $('s-' + k).checked; });
            NUM.forEach(function (k) { payload[k] = Number($('s-' + k).value); });
            TEXT.forEach(function (k) { payload[k] = $('s-' + k).value.trim(); });
            if (can(P.approve)) {
                AUTO_NUM.forEach(function (k) { payload[k] = Number($('s-' + k).value); });
                AUTO_TEXT.forEach(function (k) { payload[k] = $('s-' + k).value; });
            }
            await Partners.saveSettings(payload);
            showAlert('Settings saved.', 'success');
        } catch (e) { err('s-error', e.message); } finally { btn.disabled = false; }
    });

    $('btn-save-rule').addEventListener('click', async function () {
        var btn = this; err('r-error');
        var scope = $('r-scope').value;
        var pct = $('r-percent').value;
        if (pct === '') return err('r-error', 'Enter the percent (0 for none).');
        btn.disabled = true;
        try {
            await Partners.saveRule({ scope: scope === 'DEFAULT' ? 'DEFAULT' : 'CATEGORY', categoryId: scope === 'DEFAULT' ? undefined : scope, percent: Number(pct), fixedAmount: Number($('r-fixed').value || 0) });
            showAlert('Commission rule saved. It applies to new bookings.', 'success');
            loadRules();
        } catch (e) { err('r-error', e.message); } finally { btn.disabled = false; }
    });

    $('btn-add-category').addEventListener('click', async function () {
        var name = $('c-name').value.trim();
        err('c-error');
        if (!name) return err('c-error', 'Enter a name.');
        try { await Partners.addCategory({ name: name, sortOrder: _categories.length + 1 }); $('c-name').value = ''; loadCategories(); } catch (e) { err('c-error', e.message); }
    });

    document.addEventListener('click', async function (e) {
        var t = e.target.closest('[data-del-rule],[data-cat-toggle]');
        if (!t) return;
        e.preventDefault();
        try {
            if (t.dataset.delRule) { await Partners.deleteRule(t.dataset.delRule); loadRules(); }
            if (t.dataset.catToggle) {
                var c = _categories.find(function (x) { return x.id === t.dataset.catToggle; });
                await Partners.saveCategory(c.id, { name: c.name, description: c.description || undefined, isActive: !c.isActive, sortOrder: c.sortOrder });
                loadCategories();
            }
        } catch (err2) { showAlert(err2.message); }
    });

    document.addEventListener('DOMContentLoaded', async function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        if (!can(P.manage)) {
            document.querySelectorAll('#settings-form input, #settings-form select, #rule-form input, #rule-form select, #c-name').forEach(function (el) { el.disabled = true; });
            ['btn-save-settings', 'btn-save-rule', 'btn-add-category'].forEach(function (id) { $(id).hidden = true; });
        }
        if (!can(P.approve)) AUTO_NUM.concat(AUTO_TEXT).forEach(function (k) { $('s-' + k).disabled = true; });
        try { await Promise.all([loadSettings(), loadCategories(), loadRules()]); } catch (e) { showAlert(e.message); }
    });
})();
