/**
 * Marketplace Settings page (marketplace-settings.html): vendor sign-ups,
 * review target, agreement, default commission, Pay on Delivery and delivery, Fez Delivery,
 * vendor payouts (mode, method, hold, minimum) and commission by category.
 * Requires: auth.js, rbac.js, marketplace.js
 */
(function () {
    'use strict';

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function alertBox(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + type + ' alert-dismissible">' + esc(msg) + '<a class="btn-close" data-bs-dismiss="alert"></a></div>';
    }

    function syncDelivery() {
        $('s-pod-percent').disabled = !$('s-pod').checked || !_canEdit;
    }

    var _canEdit = false;

    function fill(s) {
        $('s-accepting').checked = s.acceptingApplications;
        $('s-sla').value = s.reviewSlaHours;
        $('s-agreement-version').value = s.agreementVersion;
        $('s-agreement-url').value = s.agreementUrl || '';
        $('s-commission').value = s.defaultCommissionPercent;
        $('s-pod').checked = s.payOnDeliveryEnabled;
        $('s-pod-percent').value = s.payOnDeliveryDownpaymentPercent;
        var fee = s.podHandlingFeePercent || {};
        $('s-fee-fez').value = fee.FEZ != null ? fee.FEZ : 0;
        $('s-fee-region').value = fee.REGION != null ? fee.REGION : 0;
        $('s-fee-gig').value = fee.GIG != null ? fee.GIG : 0;
        $('s-rc-name').value = s.receivingCenterName || '';
        $('s-rc-address').value = s.receivingCenterAddress || '';
        $('s-rc-phone').value = s.receivingCenterPhone || '';
        $('s-rc-hours').value = s.receivingCenterHours || '';
        $('s-low-stock').value = s.lowStockThreshold;
        $('s-courier').innerHTML = (s.couriers || []).map(function (c) {
            var off = !c.available && c.id !== s.deliveryCourier;
            return '<option value="' + esc(c.id) + '"' + (off ? ' disabled' : '') + '>' + esc(c.name) + (c.note ? ' (' + esc(c.note) + ')' : '') + '</option>';
        }).join('');
        $('s-courier').value = s.deliveryCourier;
        $('s-rc-state').value = s.receivingCenterState || '';
        $('s-fez-markup').value = s.fezMarkupPercent;
        $('s-parcel-kg').value = s.defaultParcelWeightKg;
        $('s-fez-badge').innerHTML = !s.fezConfigured
            ? '<span class="badge bg-danger-lt">Fez login not set on the server</span>'
            : (s.fezSandbox ? '<span class="badge bg-warning-lt">Sandbox</span>' : '<span class="badge bg-success-lt">Live</span>');
        $('fez-webhook-status').innerHTML = s.fezWebhookConnected
            ? '<span class="badge bg-success-lt">Connected ' + esc(new Date(s.fezWebhookRegisteredAt).toLocaleString('en-GB')) + '</span>'
            : '<span class="badge bg-warning-lt">Not connected</span>';
        // Only a super admin can register it, and only with the Fez login set up.
        $('btn-fez-webhook').classList.toggle('d-none', !(RBAC.isSuperAdmin() && s.fezConfigured));
        $('btn-fez-webhook').textContent = s.fezWebhookConnected ? 'Connect again' : 'Connect status updates';
        $('s-payout-mode').value = s.payoutMode;
        $('s-payout-method').value = s.payoutMethod;
        $('s-hold-days').value = s.payoutHoldDays;
        $('s-min-payout').value = s.minPayoutAmount;
        $('s-updated').textContent = 'Last changed ' + new Date(s.updatedAt).toLocaleString('en-GB');
        syncDelivery();
    }

    async function save() {
        var btn = $('btn-save');
        try {
            btn.disabled = true;
            var s = await Marketplace.saveSettings({
                acceptingApplications: $('s-accepting').checked,
                reviewSlaHours: Number($('s-sla').value),
                agreementVersion: $('s-agreement-version').value.trim(),
                agreementUrl: $('s-agreement-url').value.trim() || null,
                defaultCommissionPercent: Number($('s-commission').value),
                payOnDeliveryEnabled: $('s-pod').checked,
                payOnDeliveryDownpaymentPercent: Number($('s-pod-percent').value),
                fezPodHandlingFeePercent: Number($('s-fee-fez').value) || 0,
                regionPodHandlingFeePercent: Number($('s-fee-region').value) || 0,
                gigPodHandlingFeePercent: Number($('s-fee-gig').value) || 0,
                receivingCenterName: $('s-rc-name').value.trim(),
                receivingCenterAddress: $('s-rc-address').value.trim() || null,
                receivingCenterPhone: $('s-rc-phone').value.trim() || null,
                receivingCenterHours: $('s-rc-hours').value.trim() || null,
                lowStockThreshold: Number($('s-low-stock').value),
                deliveryCourier: $('s-courier').value,
                receivingCenterState: $('s-rc-state').value.trim() || null,
                fezMarkupPercent: Number($('s-fez-markup').value),
                defaultParcelWeightKg: Number($('s-parcel-kg').value),
                payoutMode: $('s-payout-mode').value,
                payoutMethod: $('s-payout-method').value,
                payoutHoldDays: Number($('s-hold-days').value),
                minPayoutAmount: Number($('s-min-payout').value),
            });
            fill(s);
            alertBox('Settings saved.', 'success');
            loadCategories();
        } catch (e) {
            alertBox(e.message, 'danger');
        } finally {
            btn.disabled = false;
        }
    }

    async function loadCategories() {
        try {
            var cats = await Marketplace.categories();
            $('cat-tbody').innerHTML = cats.length ? cats.map(function (c) {
                var own = c.marketplaceCommissionPercent !== null;
                return '<tr><td>' + esc(c.name) + '</td><td class="text-end">' + c.vendorProducts + '</td>' +
                    '<td><div class="input-group input-group-sm" style="max-width:150px"><input type="number" class="form-control" min="0" max="100" step="0.01" placeholder="Default" data-cat="' + esc(c.id) + '" value="' + (own ? c.marketplaceCommissionPercent : '') + '"' + (_canEdit ? '' : ' disabled') + '><span class="input-group-text">%</span></div></td>' +
                    '<td class="small">' + c.effectivePercent + '%' + (own ? '' : ' <span class="text-secondary">(default)</span>') + '</td>' +
                    '<td class="text-end">' + (_canEdit ? '<button class="btn btn-sm" data-save-cat="' + esc(c.id) + '">Save</button>' : '') + '</td></tr>';
            }).join('') : '<tr><td colspan="5" class="text-center text-secondary py-4">No product categories yet.</td></tr>';
        } catch (e) {
            $('cat-tbody').innerHTML = '<tr><td colspan="5" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
        }
    }

    async function saveCategory(id, btn) {
        var raw = document.querySelector('[data-cat="' + id + '"]').value.trim();
        btn.disabled = true;
        try {
            var c = await Marketplace.setCategoryCommission(id, raw === '' ? null : Number(raw));
            alertBox(c.name + ': commission is now ' + c.effectivePercent + '% for new orders.', 'success');
            loadCategories();
        } catch (e) {
            alertBox(e.message, 'danger');
            btn.disabled = false;
        }
    }

    document.addEventListener('DOMContentLoaded', async function () {
        if (!RBAC.applyPageGuard('marketplace:read')) return;
        _canEdit = RBAC.can('marketplace:manage_settings');
        document.querySelectorAll('.page-body input, .page-body select').forEach(function (el) { el.disabled = !_canEdit; });
        if (_canEdit) $('btn-save').classList.remove('d-none');
        $('s-pod').addEventListener('change', syncDelivery);
        $('btn-save').addEventListener('click', save);
        $('btn-fez-webhook').addEventListener('click', async function () {
            var btn = this;
            btn.disabled = true;
            try {
                var r = await Marketplace.connectFezWebhook();
                alertBox('Fez will now send status updates to ' + r.url + '.', 'success');
                fill(await Marketplace.getSettings());
            } catch (e) {
                alertBox(e.message, 'danger');
            } finally {
                btn.disabled = false;
            }
        });
        $('cat-tbody').addEventListener('click', function (e) {
            var b = e.target.closest('[data-save-cat]');
            if (b) saveCategory(b.dataset.saveCat, b);
        });
        loadCategories();
        try {
            fill(await Marketplace.getSettings());
        } catch (e) {
            alertBox(e.message, 'danger');
        }
    });
})();
