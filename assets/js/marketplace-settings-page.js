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
        $('s-low-stock').value = s.lowStockThreshold;
        $('s-courier').innerHTML = (s.couriers || []).map(function (c) {
            var off = !c.available && c.id !== s.deliveryCourier;
            return '<option value="' + esc(c.id) + '"' + (off ? ' disabled' : '') + '>' + esc(c.name) + (c.note ? ' (' + esc(c.note) + ')' : '') + '</option>';
        }).join('');
        $('s-courier').value = s.deliveryCourier;
        $('s-fez-markup').value = s.fezMarkupPercent;
        $('s-gig-markup').value = s.gigMarkupPercent != null ? s.gigMarkupPercent : 0;
        $('s-gig-vehicle').value = String(s.gigVehicleType != null ? s.gigVehicleType : 1);
        $('s-gig-badge').innerHTML = !s.gigConfigured
            ? '<span class="badge bg-danger-lt">GIG login not set on the server</span>'
            : (s.gigSandbox ? '<span class="badge bg-warning-lt">GIG test server</span>' : '<span class="badge bg-success-lt">GIG live</span>');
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
                lowStockThreshold: Number($('s-low-stock').value),
                deliveryCourier: $('s-courier').value,
                fezMarkupPercent: Number($('s-fez-markup').value),
                gigMarkupPercent: Number($('s-gig-markup').value) || 0,
                gigVehicleType: Number($('s-gig-vehicle').value),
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

    // ── Receiving Centers ──────────────────────────────────────────────
    var _centers = [], _editingCenter = null;
    async function loadCenters() {
        try {
            _centers = await Marketplace.receivingCenters();
            $('rc-tbody').innerHTML = _centers.length ? _centers.map(function (c) {
                var where = [c.address, c.city, c.state].filter(Boolean).join(', ');
                var actions = _canEdit
                    ? '<button class="btn btn-sm" data-rc-edit="' + esc(c.id) + '">Edit</button> ' +
                      (c.isActive && !c.isDispatch ? '<button class="btn btn-sm" data-rc-main="' + esc(c.id) + '">Make main</button> ' : '') +
                      (c.isDispatch ? '' : '<button class="btn btn-sm ' + (c.isActive ? 'btn-ghost-danger' : 'btn-ghost-success') + '" data-rc-active="' + esc(c.id) + '" data-on="' + (c.isActive ? '0' : '1') + '">' + (c.isActive ? 'Turn off' : 'Turn on') + '</button>')
                    : '';
                return '<tr class="' + (c.isActive ? '' : 'text-secondary') + '"><td><div class="fw-semibold">' + esc(c.name) +
                    (c.isDispatch ? ' <span class="badge bg-blue-lt">Main dispatch</span>' : '') + (c.isActive ? '' : ' <span class="badge bg-secondary-lt">Off</span>') + '</div>' +
                    '<div class="small text-secondary">' + esc(where || 'No address yet') + (c.latitude === null ? ' · <span class="text-warning">no map position</span>' : '') + '</div>' + (actions ? '<div class="mt-1 d-flex flex-wrap gap-1">' + actions + '</div>' : '') + '</td>' +
                    '<td class="small">' + esc(c.phone || '-') + (c.hours ? '<div class="text-secondary">' + esc(c.hours) + '</div>' : '') + '</td>' +
                    '<td class="text-end">' + c.vendors + '</td></tr>';
            }).join('') : '<tr><td colspan="3" class="text-center text-secondary py-3">No Receiving Center yet. Add one.</td></tr>';
        } catch (e) {
            $('rc-tbody').innerHTML = '<tr><td colspan="3" class="text-center text-danger py-3">' + esc(e.message) + '</td></tr>';
        }
    }
    function openCenter(c) {
        _editingCenter = c ? c.id : null;
        $('rc-title').textContent = c ? 'Edit Receiving Center' : 'Add Receiving Center';
        ['name', 'address', 'city', 'state', 'phone', 'hours'].forEach(function (k) { $('rc-' + k).value = c ? (c[k] || '') : ''; });
        $('rc-lat').value = c && c.latitude !== null ? c.latitude : '';
        $('rc-lng').value = c && c.longitude !== null ? c.longitude : '';
        $('rc-error').classList.add('d-none');
        bsModal('modal-rc').show();
    }
    async function saveCenter() {
        var num = function (id) { var v = $(id).value.trim(); return v === '' ? null : Number(v); };
        var p = { name: $('rc-name').value.trim(), address: $('rc-address').value.trim() || null, city: $('rc-city').value.trim() || null,
            state: $('rc-state').value.trim() || null, phone: $('rc-phone').value.trim() || null, hours: $('rc-hours').value.trim() || null,
            latitude: num('rc-lat'), longitude: num('rc-lng') };
        var err = function (m) { $('rc-error').textContent = m; $('rc-error').classList.remove('d-none'); };
        if (!p.name) return err('Give the center a name.');
        if ((p.latitude === null) !== (p.longitude === null)) return err('Enter both the latitude and the longitude, or neither.');
        $('rc-save').disabled = true;
        try {
            if (_editingCenter) await Marketplace.updateReceivingCenter(_editingCenter, p); else await Marketplace.createReceivingCenter(p);
            bsModal('modal-rc').hide();
            alertBox('Receiving Center saved.', 'success');
            loadCenters();
        } catch (e) { err(e.message); } finally { $('rc-save').disabled = false; }
    }
    function bsModal(id) { var bs = window.bootstrap || (window.tabler && window.tabler.bootstrap); return bs.Modal.getOrCreateInstance($(id)); }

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
        if (_canEdit) $('btn-rc-add').classList.remove('d-none');
        $('btn-rc-add').addEventListener('click', function () { openCenter(null); });
        $('rc-save').addEventListener('click', saveCenter);
        $('rc-tbody').addEventListener('click', async function (e) {
            var b = e.target.closest('button');
            if (!b) return;
            try {
                if (b.dataset.rcEdit) return openCenter(_centers.find(function (c) { return c.id === b.dataset.rcEdit; }));
                if (b.dataset.rcMain) {
                    if (!confirm('Make this the main dispatch center? Fez will pick customer orders up here from now on.')) return;
                    await Marketplace.setDispatchCenter(b.dataset.rcMain);
                    alertBox('Main dispatch center changed.', 'success');
                }
                if (b.dataset.rcActive) {
                    var on = b.dataset.on === '1';
                    if (!on && !confirm('Turn this center off? Its vendors will use their next closest center.')) return;
                    await Marketplace.setCenterActive(b.dataset.rcActive, on);
                }
                loadCenters();
            } catch (err) { alertBox(err.message, 'danger'); }
        });
        loadCenters();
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
