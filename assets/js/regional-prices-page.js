/**
 * Regional Prices page (regional-prices.html): beautician (mobile) service
 * prices per state or city. City price first, then state, then the
 * service's normal price. Walk-in prices are not affected.
 *
 * Laid out like Branches → Services (2026-12-20): a list of regions, and a
 * Prices panel per region listing every mobile service with its normal
 * price, an override box, the effective price and an On switch, saved
 * together.
 * Requires: auth.js, rbac.js, api-utils/sale-events.js, tabler.min.js (bootstrap)
 */
(function () {
    'use strict';

    var _rows = [];          // every regional price from the API
    var _services = [];      // mobile services: { id, name, price, categoryId, categoryName }
    var _region = null;      // region open in the panel: { state, city }
    var _edits = {};         // serviceId -> { price?: number|null, isActive?: boolean }
    var _filter = { search: '', categoryId: '', show: '' };
    var _saving = false;

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function ngn(v) { return v == null ? '-' : '₦' + Number(v || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 }); }
    function bs() { return window.bootstrap || (window.tabler && window.tabler.bootstrap); }
    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + type + ' alert-dismissible" role="alert">' + esc(msg) +
            '<a class="btn-close" data-bs-dismiss="alert"></a></div>';
        if (type === 'success') setTimeout(function () { $('page-alert').innerHTML = ''; }, 5000);
    }
    function matrixAlert(type, msg) {
        var el = $('matrix-alert');
        if (!msg) { el.className = 'alert d-none mb-3'; el.textContent = ''; return; }
        el.className = 'alert alert-' + type + ' mb-3';
        el.textContent = msg;
    }

    // Places match without caring about case or spacing, like the API.
    function placeKey(state, city) { return (String(state || '').trim() + '|' + String(city || '').trim()).toLowerCase().replace(/\s+/g, ' '); }
    function regionLabel(r) { return (r.city ? r.city + ', ' : '') + r.state; }
    function rowsFor(region) {
        var k = placeKey(region.state, region.city);
        return _rows.filter(function (r) { return placeKey(r.state, r.city) === k; });
    }

    // ── Regions list ──────────────────────────────────────────────────────────

    function regions() {
        var map = {};
        _rows.forEach(function (r) {
            var k = placeKey(r.state, r.city);
            if (!map[k]) map[k] = { key: k, state: r.state, city: r.city || null, priced: 0, inUse: 0 };
            map[k].priced++;
            if (r.isActive) map[k].inUse++;
        });
        return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
            return a.state.localeCompare(b.state) || (a.city ? 1 : 0) - (b.city ? 1 : 0) || String(a.city || '').localeCompare(String(b.city || ''));
        });
    }

    async function load() {
        try {
            _rows = await SaleEventsApi.prices({});
            renderRegions();
        } catch (err) {
            $('rp-tbody').innerHTML = '<tr><td colspan="5" class="text-center text-danger py-4">' + esc(err.message) + '</td></tr>';
        }
    }

    function renderRegions() {
        var q = $('f-search').value.trim().toLowerCase();
        var all = regions();
        var list = all.filter(function (g) { return !q || regionLabel(g).toLowerCase().indexOf(q) >= 0; });
        if (!list.length) {
            $('rp-tbody').innerHTML = '<tr><td colspan="5" class="text-center text-secondary py-4">' +
                (all.length ? 'No regions match.' : 'No regional prices yet: every mobile booking uses the normal service price. Use "Add region" to set some.') + '</td></tr>';
            return;
        }
        $('rp-tbody').innerHTML = list.map(function (g) {
            return '<tr>' +
                '<td class="fw-semibold">' + esc(regionLabel(g)) + '</td>' +
                '<td>' + (g.city ? '<span class="badge bg-azure-lt">City</span>' : '<span class="badge bg-purple-lt">Whole state</span>') + '</td>' +
                '<td class="text-center">' + g.priced + '</td>' +
                '<td class="text-center">' + (g.inUse === g.priced ? g.inUse : g.inUse + ' <span class="text-secondary small">(' + (g.priced - g.inUse) + ' off)</span>') + '</td>' +
                '<td class="text-end"><div class="btn-list flex-nowrap justify-content-end">' +
                '<button class="btn btn-sm btn-primary" data-act="prices" data-key="' + esc(g.key) + '">Prices</button>' +
                '<button class="btn btn-sm btn-ghost-danger" data-act="remove" data-key="' + esc(g.key) + '">Remove</button></div></td></tr>';
        }).join('');
    }

    async function removeRegion(g) {
        var list = rowsFor(g);
        if (!window.confirm('Remove all ' + list.length + ' regional price(s) for ' + regionLabel(g) + '? The normal prices apply there again.')) return;
        var failed = 0;
        for (var i = 0; i < list.length; i++) {
            try { await SaleEventsApi.removePrice(list[i].id); } catch (e) { failed++; }
        }
        showAlert(failed ? failed + ' price(s) could not be removed. Try again.' : 'Regional prices for ' + regionLabel(g) + ' removed.', failed ? 'danger' : 'success');
        load();
    }

    // ── Add region ────────────────────────────────────────────────────────────

    function openAddRegion() {
        $('rg-error').classList.add('d-none');
        $('rg-state').value = '';
        $('rg-city').value = '';
        bs().Modal.getOrCreateInstance($('modal-region')).show();
        setTimeout(function () { $('rg-state').focus(); }, 300);
    }

    function addRegionNext() {
        var state = $('rg-state').value.trim().replace(/\s+/g, ' ');
        var city = $('rg-city').value.trim().replace(/\s+/g, ' ');
        if (!state) { $('rg-error').textContent = 'Enter the state.'; $('rg-error').classList.remove('d-none'); return; }
        bs().Modal.getOrCreateInstance($('modal-region')).hide();
        // An existing region opens with its prices; a new one opens empty.
        var existing = regions().find(function (g) { return g.key === placeKey(state, city); });
        openPrices(existing || { state: state, city: city || null });
    }

    // ── Prices panel ──────────────────────────────────────────────────────────

    async function ensureServices() {
        if (_services.length) return;
        var res = await SaleEventsApi.services();
        var list = Array.isArray(res) ? res : (res.data || res.items || res.services || []);
        var byId = {};
        list.forEach(function (s) {
            // Mobile services, plus any service that already has a regional price.
            var priced = _rows.some(function (r) { return r.serviceId === s.id; });
            if (s.isHomeServiceAvailable === false && !priced) return;
            byId[s.id] = {
                id: s.id, name: s.name, price: Number(s.walkInPrice),
                categoryId: (s.category && s.category.id) || s.categoryId || '',
                categoryName: (s.category && s.category.name) || s.categoryName || '',
            };
        });
        _services = Object.keys(byId).map(function (k) { return byId[k]; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
        var cats = {};
        _services.forEach(function (s) { if (s.categoryId) cats[s.categoryId] = s.categoryName; });
        $('matrix-category').innerHTML = '<option value="">All categories</option>' + Object.keys(cats)
            .sort(function (a, b) { return cats[a].localeCompare(cats[b]); })
            .map(function (id) { return '<option value="' + esc(id) + '">' + esc(cats[id]) + '</option>'; }).join('');
    }

    function savedRow(serviceId) {
        var k = placeKey(_region.state, _region.city);
        return _rows.find(function (r) { return r.serviceId === serviceId && placeKey(r.state, r.city) === k; }) || null;
    }

    function rowState(svc) {
        var saved = savedRow(svc.id);
        var e = _edits[svc.id] || {};
        var price = 'price' in e ? e.price : (saved ? saved.price : null);
        var isActive = 'isActive' in e ? e.isActive : (saved ? saved.isActive : true);
        return { saved: saved, price: price, isActive: isActive, effective: price != null && isActive ? price : svc.price };
    }

    function filtered() {
        var q = _filter.search.toLowerCase();
        return _services.filter(function (s) {
            var st = rowState(s);
            if (q && s.name.toLowerCase().indexOf(q) === -1) return false;
            if (_filter.categoryId && s.categoryId !== _filter.categoryId) return false;
            if (_filter.show === 'priced' && st.price == null) return false;
            if (_filter.show === 'normal' && st.price != null) return false;
            return true;
        });
    }

    function changes() {
        var add = [], update = [], remove = [];
        _services.forEach(function (s) {
            if (!_edits[s.id]) return;
            var st = rowState(s);
            if (st.saved) {
                if (st.price == null) remove.push(st.saved);
                else if (st.price !== st.saved.price || st.isActive !== st.saved.isActive) update.push({ row: st.saved, price: st.price, isActive: st.isActive });
            } else if (st.price != null) {
                add.push({ serviceId: s.id, price: st.price, isActive: st.isActive });
            }
        });
        return { add: add, update: update, remove: remove, count: add.length + update.length + remove.length };
    }

    function updateDirty() {
        var n = changes().count;
        $('matrix-dirty-label').textContent = n ? n + ' unsaved change' + (n === 1 ? '' : 's') : 'No unsaved changes';
        $('matrix-dirty-label').className = n ? 'small text-warning' : 'text-secondary small';
        $('btn-matrix-save').disabled = !n || _saving;
        $('btn-matrix-discard').disabled = !n || _saving;
        var shown = filtered().length;
        var priced = _services.filter(function (s) { return rowState(s).price != null; }).length;
        $('matrix-subtitle').textContent = priced + ' of ' + _services.length + ' services have a regional price · ' + shown + ' shown';
    }

    function renderMatrix() {
        var list = filtered();
        if (!list.length) {
            $('matrix-tbody').innerHTML = '<tr><td colspan="6" class="text-center text-secondary py-4">No services match your filters.</td></tr>';
            updateDirty();
            return;
        }
        $('matrix-tbody').innerHTML = list.map(function (s) {
            var st = rowState(s);
            var hasPrice = st.price != null;
            var diff = hasPrice ? st.price - s.price : 0;
            return '<tr class="' + (hasPrice && !st.isActive ? 'matrix-row-off' : '') + '">' +
                '<td><label class="form-check form-switch m-0" title="' + (hasPrice ? 'Use this regional price' : 'Enter a price first') + '"><input type="checkbox" class="form-check-input matrix-on" data-id="' + s.id + '"' +
                (hasPrice && st.isActive ? ' checked' : '') + (hasPrice ? '' : ' disabled') + '></label></td>' +
                '<td><div class="fw-semibold">' + esc(s.name) + '</div></td>' +
                '<td>' + (s.categoryName ? '<span class="badge bg-primary-lt text-primary">' + esc(s.categoryName) + '</span>' : '-') + '</td>' +
                '<td class="text-secondary small">' + ngn(s.price) + '</td>' +
                '<td><input type="number" class="form-control form-control-sm matrix-price matrix-price-input" data-id="' + s.id + '" value="' + (hasPrice ? esc(String(st.price)) : '') +
                '" placeholder="' + esc(String(s.price)) + '" min="0" step="100"></td>' +
                '<td class="fw-semibold small matrix-effective" data-id="' + s.id + '">' + effectiveHtml(s, st, diff) + '</td>' +
                '</tr>';
        }).join('');
        updateDirty();
    }

    function effectiveHtml(s, st, diff) {
        var regional = st.price != null && st.isActive;
        return ngn(st.effective) + (regional && diff ? '<div class="small fw-normal ' + (diff > 0 ? 'text-orange' : 'text-green') + '">' + (diff > 0 ? '+' : '&minus;') + ngn(Math.abs(diff)) + '</div>' : '');
    }

    function setEdit(serviceId, patch) {
        _edits[serviceId] = Object.assign({}, _edits[serviceId] || {}, patch);
    }

    function onPriceInput(serviceId, value) {
        var s = _services.find(function (x) { return x.id === serviceId; });
        if (!s) return;
        var t = String(value).trim();
        if (t === '') setEdit(serviceId, { price: null });
        else {
            var n = Number(t);
            if (!(n >= 0)) return;
            setEdit(serviceId, { price: Math.round(n * 100) / 100 });
        }
        // Update just this row's switch and effective price, so typing keeps focus.
        var st = rowState(s);
        var sw = document.querySelector('.matrix-on[data-id="' + serviceId + '"]');
        if (sw) { sw.disabled = st.price == null; sw.checked = st.price != null && st.isActive; }
        var eff = document.querySelector('.matrix-effective[data-id="' + serviceId + '"]');
        if (eff) eff.innerHTML = effectiveHtml(s, st, st.price != null ? st.price - s.price : 0);
        updateDirty();
    }

    function bulkOn(on) {
        var list = filtered().filter(function (s) { return rowState(s).price != null; });
        if (!list.length) { matrixAlert('warning', 'No shown services have a regional price.'); return; }
        list.forEach(function (s) { setEdit(s.id, { isActive: on }); });
        renderMatrix();
        matrixAlert('info', (on ? 'Turned on ' : 'Turned off ') + list.length + ' shown price(s). Save to apply.');
    }

    function bulkClear() {
        var list = filtered().filter(function (s) { return rowState(s).price != null; });
        if (!list.length) { matrixAlert('info', 'No regional prices to clear in the current view.'); return; }
        list.forEach(function (s) { setEdit(s.id, { price: null }); });
        renderMatrix();
        matrixAlert('info', 'Cleared ' + list.length + ' price(s): they go back to the normal price. Save to apply.');
    }

    async function openPrices(region) {
        _region = { state: region.state, city: region.city || null };
        _edits = {};
        _filter = { search: '', categoryId: '', show: '' };
        $('matrix-search').value = '';
        $('matrix-show').value = '';
        matrixAlert('', '');
        $('matrix-title').textContent = regionLabel(_region) + ': Mobile prices';
        $('matrix-subtitle').textContent = 'Loading…';
        $('matrix-tbody').innerHTML = '<tr><td colspan="6" class="text-center py-4"><div class="spinner-border text-primary spinner-border-sm"></div></td></tr>';
        bs().Offcanvas.getOrCreateInstance($('offcanvas-prices')).show();
        try {
            await ensureServices();
            $('matrix-category').value = '';
            renderMatrix();
        } catch (err) {
            $('matrix-tbody').innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">Could not load services: ' + esc(err.message) + '</td></tr>';
        }
    }

    async function saveMatrix() {
        var c = changes();
        if (!c.count || _saving) return;
        _saving = true;
        var btn = $('btn-matrix-save');
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Saving…';
        updateDirty();
        var errors = [];
        var name = function (id) { var s = _services.find(function (x) { return x.id === id; }); return s ? s.name : 'A service'; };
        var jobs = []
            .concat(c.add.map(function (a) {
                return function () { return SaleEventsApi.addPrice({ serviceId: a.serviceId, state: _region.state, city: _region.city || '', price: a.price, isActive: a.isActive }).catch(function (e) { errors.push(name(a.serviceId) + ': ' + e.message); }); };
            }))
            .concat(c.update.map(function (u) {
                return function () { return SaleEventsApi.updatePrice(u.row.id, { price: u.price, isActive: u.isActive }).catch(function (e) { errors.push(name(u.row.serviceId) + ': ' + e.message); }); };
            }))
            .concat(c.remove.map(function (r) {
                return function () { return SaleEventsApi.removePrice(r.id).catch(function (e) { errors.push(name(r.serviceId) + ': ' + e.message); }); };
            }));
        // A few at a time.
        for (var i = 0; i < jobs.length; i += 5) {
            await Promise.all(jobs.slice(i, i + 5).map(function (j) { return j(); }));
        }
        try { _rows = await SaleEventsApi.prices({}); } catch (e) { errors.push('Could not reload prices: ' + e.message); }
        _edits = {};
        _saving = false;
        btn.textContent = 'Save Changes';
        renderMatrix();
        renderRegions();
        if (errors.length) matrixAlert('danger', 'Some changes were not saved. ' + errors.slice(0, 3).join(' · ') + (errors.length > 3 ? ' (+' + (errors.length - 3) + ' more)' : ''));
        else matrixAlert('success', 'Saved ' + c.count + ' change' + (c.count === 1 ? '' : 's') + ' for ' + regionLabel(_region) + '.');
    }

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard(['services:update'])) return;
        $('btn-new').classList.remove('d-none');
        $('btn-new').addEventListener('click', openAddRegion);
        $('rg-next').addEventListener('click', addRegionNext);
        $('rg-city').addEventListener('keydown', function (e) { if (e.key === 'Enter') addRegionNext(); });
        $('f-search').addEventListener('input', renderRegions);
        $('rp-tbody').addEventListener('click', function (ev) {
            var b = ev.target.closest('[data-act]');
            if (!b) return;
            var g = regions().find(function (x) { return x.key === b.dataset.key; });
            if (!g) return;
            if (b.dataset.act === 'prices') openPrices(g);
            if (b.dataset.act === 'remove') removeRegion(g);
        });

        // Panel
        var searchTimer;
        $('matrix-search').addEventListener('input', function () {
            clearTimeout(searchTimer);
            var v = this.value.trim();
            searchTimer = setTimeout(function () { _filter.search = v; renderMatrix(); }, 200);
        });
        $('matrix-category').addEventListener('change', function () { _filter.categoryId = this.value; renderMatrix(); });
        $('matrix-show').addEventListener('change', function () { _filter.show = this.value; renderMatrix(); });
        $('btn-matrix-clear').addEventListener('click', function () {
            _filter = { search: '', categoryId: '', show: '' };
            $('matrix-search').value = ''; $('matrix-category').value = ''; $('matrix-show').value = '';
            renderMatrix();
        });
        $('btn-matrix-on').addEventListener('click', function () { bulkOn(true); });
        $('btn-matrix-off').addEventListener('click', function () { bulkOn(false); });
        $('btn-matrix-clear-prices').addEventListener('click', bulkClear);
        $('matrix-tbody').addEventListener('input', function (e) {
            if (e.target.classList.contains('matrix-price')) onPriceInput(e.target.dataset.id, e.target.value);
        });
        $('matrix-tbody').addEventListener('change', function (e) {
            if (e.target.classList.contains('matrix-on')) { setEdit(e.target.dataset.id, { isActive: e.target.checked }); renderMatrix(); }
        });
        $('btn-matrix-discard').addEventListener('click', function () { _edits = {}; matrixAlert('', ''); renderMatrix(); });
        $('btn-matrix-save').addEventListener('click', saveMatrix);
        $('offcanvas-prices').addEventListener('hide.bs.offcanvas', function (e) {
            if (changes().count && !window.confirm('Close without saving your changes?')) e.preventDefault();
        });
        $('offcanvas-prices').addEventListener('hidden.bs.offcanvas', function () { _edits = {}; });

        load();
    });
})();
