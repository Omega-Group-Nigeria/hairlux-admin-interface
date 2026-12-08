/**
 * Regional Prices page (regional-prices.html): beautician (mobile) service
 * prices per state or city. City price first, then state, then the
 * service's normal price. Walk-in prices are not affected.
 * Requires: auth.js, rbac.js, api-utils/sale-events.js, tabler.min.js (bootstrap)
 */
(function () {
    'use strict';

    var _rows = [];
    var _services = [];
    var _editing = null; // row being edited (null = new)

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function ngn(v) { return '₦' + Number(v || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 }); }
    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + type + ' alert-dismissible" role="alert">' + esc(msg) +
            '<a class="btn-close" data-bs-dismiss="alert"></a></div>';
        if (type === 'success') setTimeout(function () { $('page-alert').innerHTML = ''; }, 5000);
    }
    function modal(id) { var bs = window.bootstrap || (window.tabler && window.tabler.bootstrap); return bs.Modal.getOrCreateInstance($(id)); }
    function formError(msg) { $('pm-error').textContent = msg || ''; $('pm-error').classList.toggle('d-none', !msg); }

    async function load() {
        try {
            _rows = await SaleEventsApi.prices({});
            var states = [];
            _rows.forEach(function (r) { if (states.indexOf(r.state) < 0) states.push(r.state); });
            var cur = $('f-state').value;
            $('f-state').innerHTML = '<option value="">All states</option>' + states.sort().map(function (s) { return '<option' + (s === cur ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
            render();
        } catch (err) {
            $('rp-tbody').innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">' + esc(err.message) + '</td></tr>';
        }
    }

    function render() {
        var q = $('f-search').value.trim().toLowerCase();
        var st = $('f-state').value;
        var list = _rows.filter(function (r) { return (!q || r.serviceName.toLowerCase().indexOf(q) >= 0) && (!st || r.state === st); });
        if (!list.length) {
            $('rp-tbody').innerHTML = '<tr><td colspan="6" class="text-center text-secondary py-4">' +
                (_rows.length ? 'No regional prices match.' : 'No regional prices yet: every mobile booking uses the normal service price.') + '</td></tr>';
            return;
        }
        $('rp-tbody').innerHTML = list.map(function (r) {
            var diff = r.price - r.defaultPrice;
            return '<tr>' +
                '<td class="fw-semibold">' + esc(r.serviceName) + (r.categoryName ? '<div class="text-secondary small fw-normal">' + esc(r.categoryName) + '</div>' : '') + '</td>' +
                '<td>' + (r.city ? esc(r.city) + ', ' : '') + esc(r.state) + '<div class="text-secondary small">' + (r.city ? 'City' : 'Whole state') + '</div></td>' +
                '<td class="text-end text-secondary">' + ngn(r.defaultPrice) + '</td>' +
                '<td class="text-end fw-semibold">' + ngn(r.price) + (diff ? '<div class="small ' + (diff > 0 ? 'text-orange' : 'text-green') + '">' + (diff > 0 ? '+' : '&minus;') + ngn(Math.abs(diff)) + '</div>' : '') + '</td>' +
                '<td>' + (r.isActive ? '<span class="badge bg-green-lt">In use</span>' : '<span class="badge bg-secondary-lt">Off</span>') + '</td>' +
                '<td class="text-end"><div class="btn-list flex-nowrap justify-content-end">' +
                '<button class="btn btn-sm" data-act="edit" data-id="' + r.id + '">Edit</button>' +
                '<button class="btn btn-sm btn-ghost-danger" data-act="delete" data-id="' + r.id + '">Remove</button></div></td></tr>';
        }).join('');
    }

    function renderServiceOptions() {
        var q = $('pm-svc-search').value.trim().toLowerCase();
        var cur = $('pm-service').value;
        $('pm-service').innerHTML = _services.filter(function (s) { return !q || s.name.toLowerCase().indexOf(q) >= 0; }).map(function (s) {
            return '<option value="' + s.id + '"' + (s.id === cur ? ' selected' : '') + '>' + esc(s.name) + ' (' + ngn(s.price) + ')</option>';
        }).join('');
        showDefault();
    }
    function showDefault() {
        var s = _services.find(function (x) { return x.id === $('pm-service').value; });
        $('pm-default').textContent = s ? 'Normal price: ' + ngn(s.price) : '';
    }

    async function openForm(row) {
        _editing = row;
        formError('');
        $('pm-title').textContent = row ? 'Edit regional price' : 'Add regional price';
        $('pm-new-fields').hidden = !!row;
        $('pm-summary').hidden = !row;
        $('pm-price').value = row ? row.price : '';
        $('pm-active').checked = row ? row.isActive : true;
        if (row) {
            $('pm-summary').innerHTML = '<div class="fw-semibold">' + esc(row.serviceName) + '</div><div class="text-secondary mb-3">' + (row.city ? esc(row.city) + ', ' : 'Whole of ') + esc(row.state) + '</div>';
            $('pm-default').textContent = 'Normal price: ' + ngn(row.defaultPrice);
        } else {
            $('pm-state').value = $('f-state').value || '';
            $('pm-city').value = '';
            $('pm-svc-search').value = '';
            if (!_services.length) {
                try {
                    var res = await SaleEventsApi.services();
                    var list = Array.isArray(res) ? res : (res.data || res.items || res.services || []);
                    _services = list.filter(function (s) { return s.isHomeServiceAvailable !== false; })
                        .map(function (s) { return { id: s.id, name: s.name, price: Number(s.walkInPrice) }; })
                        .sort(function (a, b) { return a.name.localeCompare(b.name); });
                } catch (err) { formError('Could not load services: ' + err.message); }
            }
            renderServiceOptions();
        }
        modal('modal-price').show();
    }

    async function save() {
        var price = $('pm-price').value;
        if (price === '' || !(Number(price) >= 0)) return formError('Enter the price.');
        var btn = $('pm-save');
        btn.disabled = true;
        try {
            if (_editing) {
                await SaleEventsApi.updatePrice(_editing.id, { price: Number(price), isActive: $('pm-active').checked });
            } else {
                if (!$('pm-service').value) { formError('Choose a service.'); return; }
                if (!$('pm-state').value.trim()) { formError('Enter the state.'); return; }
                await SaleEventsApi.addPrice({ serviceId: $('pm-service').value, state: $('pm-state').value.trim(), city: $('pm-city').value.trim(), price: Number(price), isActive: $('pm-active').checked });
            }
            modal('modal-price').hide();
            showAlert(_editing ? 'Regional price saved.' : 'Regional price added.', 'success');
            load();
        } catch (err) {
            formError(err.message);
        } finally {
            btn.disabled = false;
        }
    }

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard(['services:update'])) return;
        $('btn-new').classList.remove('d-none');
        $('btn-new').addEventListener('click', function () { openForm(null); });
        $('f-search').addEventListener('input', render);
        $('f-state').addEventListener('change', render);
        $('pm-svc-search').addEventListener('input', renderServiceOptions);
        $('pm-service').addEventListener('change', showDefault);
        $('pm-save').addEventListener('click', save);
        $('rp-tbody').addEventListener('click', async function (ev) {
            var b = ev.target.closest('[data-act]');
            if (!b) return;
            var row = _rows.find(function (r) { return r.id === b.dataset.id; });
            if (!row) return;
            if (b.dataset.act === 'edit') openForm(row);
            if (b.dataset.act === 'delete') {
                if (!window.confirm('Remove the ' + (row.city || row.state) + ' price for ' + row.serviceName + '? The normal price applies there again.')) return;
                try { await SaleEventsApi.removePrice(row.id); showAlert('Regional price removed.', 'success'); load(); } catch (err) { showAlert(err.message, 'danger'); }
            }
        });
        load();
    });
})();
