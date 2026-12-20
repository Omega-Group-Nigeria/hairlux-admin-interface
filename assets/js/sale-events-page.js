/**
 * Sale Events page (sale-events.html): Black Friday and other campaigns.
 * An event can give free shop delivery above a minimum order, and hold
 * flash sales on mobile and walk-in bookings (booked inside a time window,
 * first N bookings, a percentage off).
 * Requires: auth.js, rbac.js, api-utils/sale-events.js, tabler.min.js (bootstrap)
 */
(function () {
    'use strict';

    var STATUS = {
        RUNNING: { label: 'Running now', cls: 'bg-green-lt' },
        UPCOMING: { label: 'Coming up', cls: 'bg-blue-lt' },
        ENDED: { label: 'Ended', cls: 'bg-secondary-lt' },
        OFF: { label: 'Switched off', cls: 'bg-red-lt' },
    };

    var _canManage = false;
    var _event = null;            // event open in the detail view
    var _editingEventId = null;   // event form: null = new
    var _editingFlashId = null;   // flash form: null = new
    var _services = null;         // [{id, name, walkInPrice}]
    var _picked = {};             // flash form: chosen service ids
    var _claimsPage = 1;
    var _confirm = null;

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function ngn(v) { return '₦' + Number(v || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 }); }
    // Free delivery: "above ₦20,000" or "₦20,000 – ₦150,000", and "12 of 500 used".
    function freeRange(e) {
        return e.freeDeliveryMaxAmount != null ? ngn(e.freeDeliveryMinAmount) + ' – ' + ngn(e.freeDeliveryMaxAmount) : 'above ' + ngn(e.freeDeliveryMinAmount);
    }
    function freeUse(e) {
        var used = e.freeDeliveryUsed != null ? e.freeDeliveryUsed : e.freeDeliveryOrders;
        if (e.freeDeliveryLimit == null) return used + ' order' + (used === 1 ? '' : 's');
        return used + ' of ' + e.freeDeliveryLimit + ' used' + (e.freeDeliveryLeft === 0 ? ' (all gone)' : ', ' + e.freeDeliveryLeft + ' left');
    }
    function when(d) {
        if (!d) return '-';
        return new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
    }
    function range(a, b) { return when(a) + ' &ndash; ' + when(b); }
    /** A date as the value of a datetime-local box, in Lagos time. */
    function toLocalInput(d) {
        if (!d) return '';
        var p = {};
        new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
            .formatToParts(new Date(d)).forEach(function (x) { p[x.type] = x.value; });
        return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
    }
    /** A datetime-local value (typed in Lagos time) as an ISO time. */
    function fromLocalInput(v) { return v ? v + ':00+01:00' : null; }
    function badge(status) { var s = STATUS[status] || { label: status, cls: 'bg-secondary-lt' }; return '<span class="badge ' + s.cls + '">' + s.label + '</span>'; }

    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + type + ' alert-dismissible" role="alert">' + esc(msg) +
            '<a class="btn-close" data-bs-dismiss="alert"></a></div>';
        if (type === 'success') setTimeout(function () { $('page-alert').innerHTML = ''; }, 6000);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    // Tabler 1.4 puts Bootstrap at tabler.bootstrap (as other admin pages handle).
    function modal(id) { var bs = window.bootstrap || (window.tabler && window.tabler.bootstrap); return bs.Modal.getOrCreateInstance($(id)); }
    function formError(id, msg) { $(id).textContent = msg || ''; $(id).classList.toggle('d-none', !msg); }
    function busy(btn, on) { btn.disabled = on; btn.classList.toggle('btn-loading', on); }

    function confirmBox(title, text, okLabel, fn) {
        $('cf-title').textContent = title;
        $('cf-text').textContent = text;
        $('cf-ok').textContent = okLabel;
        formError('cf-error', '');
        _confirm = fn;
        modal('modal-confirm').show();
    }

    // ── List ────────────────────────────────────────────────────────────────

    async function loadList() {
        $('list-view').hidden = false;
        $('event-view').hidden = true;
        $('btn-new').classList.toggle('d-none', !_canManage);
        var tbody = $('ev-tbody');
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-secondary py-4">Loading...</td></tr>';
        try {
            var rows = await SaleEventsApi.list({ status: $('f-status').value });
            if (!rows.length) {
                tbody.innerHTML = '<tr><td colspan="6" class="text-center text-secondary py-4">No sale events yet.' +
                    (_canManage ? ' Create one for Black Friday, Christmas or any other campaign.' : '') + '</td></tr>';
                return;
            }
            tbody.innerHTML = rows.map(function (e) {
                return '<tr class="cursor-pointer" data-id="' + e.id + '">' +
                    '<td><a href="#' + e.id + '" class="fw-semibold">' + esc(e.name) + '</a>' + (e.bannerText ? '<div class="text-secondary small">' + esc(e.bannerText) + '</div>' : '') + '</td>' +
                    '<td class="small">' + range(e.startsAt, e.endsAt) + '</td>' +
                    '<td>' + (e.freeDeliveryEnabled ? freeRange(e) + '<div class="text-secondary small">' + freeUse(e) + '</div>' : '<span class="text-secondary">No</span>') + '</td>' +
                    '<td class="text-end">' + e.flashBookings + '<div class="text-secondary small">' + e.flashSaleCount + ' flash sale' + (e.flashSaleCount === 1 ? '' : 's') + '</div></td>' +
                    '<td class="text-end">' + ngn(e.flashDiscountTotal + e.deliveryFeesWaived) + '</td>' +
                    '<td>' + badge(e.status) + '</td></tr>';
            }).join('');
        } catch (err) {
            tbody.innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">' + esc(err.message) + '</td></tr>';
        }
    }

    // ── One event ───────────────────────────────────────────────────────────

    async function openEvent(id) {
        $('list-view').hidden = true;
        $('event-view').hidden = false;
        $('btn-new').classList.add('d-none');
        try {
            _event = await SaleEventsApi.get(id);
        } catch (err) {
            showAlert(err.message, 'danger');
            location.hash = '';
            return;
        }
        renderEvent();
        _claimsPage = 1;
        loadClaims();
    }

    function renderEvent() {
        var e = _event;
        $('ev-name').textContent = e.name;
        $('ev-when').innerHTML = range(e.startsAt, e.endsAt);
        $('ev-banner').innerHTML = (e.bannerText ? '<span class="text-secondary">Banner:</span> ' + esc(e.bannerText) : '') +
            (e.description ? '<div class="text-secondary small mt-1">' + esc(e.description) + '</div>' : '');
        $('ev-status').innerHTML = badge(e.status);
        $('btn-toggle').textContent = e.isActive ? 'Switch off' : 'Switch on';
        $('btn-toggle').hidden = e.status === 'ENDED';
        $('st-free').innerHTML = e.freeDeliveryEnabled ? 'Orders ' + freeRange(e) : '<span class="text-secondary">Not offered</span>';
        $('st-orders').innerHTML = esc(freeUse(e)) + ' <span class="text-secondary small fw-normal">(' + ngn(e.deliveryFeesWaived) + ' delivery paid by Hairlux)</span>';
        var claims = e.flashSales.reduce(function (s, f) { return s + f.claimedCount; }, 0);
        var disc = e.flashSales.reduce(function (s, f) { return s + f.discountTotal; }, 0);
        $('st-claims').textContent = claims;
        $('st-discount').textContent = ngn(disc);
        document.querySelectorAll('.manage-only').forEach(function (el) { el.hidden = !_canManage; });

        var names = {};
        (e.services || []).forEach(function (s) { names[s.id] = s.name; });
        var tbody = $('fs-tbody');
        if (!e.flashSales.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="text-center text-secondary py-4">No flash sales in this event.' + (_canManage ? ' Add one to discount bookings made in a time window.' : '') + '</td></tr>';
            return;
        }
        tbody.innerHTML = e.flashSales.map(function (f) {
            var forWhat = [f.forMobile ? 'Mobile' : null, f.forWalkIn ? 'Walk-in' : null].filter(Boolean).join(' + ');
            var svc = f.serviceIds.length ? f.serviceIds.map(function (id) { return esc(names[id] || 'Removed service'); }).join(', ') : 'All services';
            var pct = Math.min(100, Math.round((f.claimedCount / f.maxBookings) * 100));
            var actions = _canManage
                ? '<div class="btn-list flex-nowrap justify-content-end">' +
                  '<button class="btn btn-sm" data-act="edit-flash" data-id="' + f.id + '">Edit</button>' +
                  (f.status !== 'ENDED' ? '<button class="btn btn-sm" data-act="toggle-flash" data-id="' + f.id + '">' + (f.isActive ? 'Switch off' : 'Switch on') + '</button>' : '') +
                  (f.claimedCount === 0 ? '<button class="btn btn-sm btn-ghost-danger" data-act="delete-flash" data-id="' + f.id + '">Delete</button>' : '') +
                  '</div>'
                : '';
            return '<tr>' +
                '<td class="fw-semibold">' + esc(f.label || 'Flash sale') + '</td>' +
                '<td class="small">' + range(f.startsAt, f.endsAt) + '</td>' +
                '<td>' + f.discountPercent + '% off' + (f.maxDiscountAmount !== null ? '<div class="text-secondary small">up to ' + ngn(f.maxDiscountAmount) + '</div>' : '') + '</td>' +
                '<td>' + forWhat + '<div class="text-secondary small">' + svc + '</div>' + (f.perCustomerLimit > 1 ? '<div class="text-secondary small">' + f.perCustomerLimit + ' per customer</div>' : '') + '</td>' +
                '<td class="text-end" style="min-width:130px">' + f.claimedCount + ' / ' + f.maxBookings +
                '<div class="progress progress-sm mt-1"><div class="progress-bar" style="width:' + pct + '%"></div></div>' +
                '<div class="text-secondary small">' + ngn(f.discountTotal) + ' off</div></td>' +
                '<td>' + badge(f.status) + (f.status === 'RUNNING' && f.placesLeft === 0 ? '<div class="small text-danger">Sold out</div>' : '') + '</td>' +
                '<td>' + actions + '</td></tr>';
        }).join('');
    }

    async function loadClaims() {
        var tbody = $('cl-tbody');
        tbody.innerHTML = '<tr><td colspan="5" class="text-center text-secondary py-3">Loading...</td></tr>';
        try {
            var res = await SaleEventsApi.claims(_event.id, { page: _claimsPage, limit: 25 });
            var rows = res.data || [];
            if (!rows.length) {
                tbody.innerHTML = '<tr><td colspan="5" class="text-center text-secondary py-3">No bookings have used a flash sale yet.</td></tr>';
            } else {
                tbody.innerHTML = rows.map(function (c) {
                    var b = c.booking || {};
                    return '<tr><td class="small">' + when(c.createdAt) + '</td>' +
                        '<td>' + esc(c.customer ? c.customer.name : '-') + (c.customer && c.customer.phone ? '<div class="text-secondary small">' + esc(c.customer.phone) + '</div>' : '') + '</td>' +
                        '<td>' + esc(b.reservationCode || '-') + '<div class="text-secondary small">' + (c.channel === 'MOBILE' ? 'Mobile' : 'Walk-in') + (b.status ? ' &middot; ' + esc(b.status) : '') + (b.totalAmount !== undefined ? ' &middot; ' + ngn(b.totalAmount) : '') + '</div></td>' +
                        '<td>' + esc(c.flashSale.label || 'Flash sale') + ' <span class="text-secondary small">(' + c.flashSale.discountPercent + '%)</span></td>' +
                        '<td class="text-end">' + ngn(c.discountAmount) + '</td></tr>';
                }).join('');
            }
            var m = res.meta || { page: 1, totalPages: 1, total: rows.length };
            $('cl-pager').innerHTML = '<span class="text-secondary small me-auto">' + m.total + ' booking' + (m.total === 1 ? '' : 's') + '</span>' +
                (m.totalPages > 1
                    ? '<button class="btn btn-sm me-1" id="cl-prev"' + (m.page <= 1 ? ' disabled' : '') + '>Previous</button>' +
                      '<span class="small mx-2">Page ' + m.page + ' of ' + m.totalPages + '</span>' +
                      '<button class="btn btn-sm" id="cl-next"' + (m.page >= m.totalPages ? ' disabled' : '') + '>Next</button>'
                    : '');
            if ($('cl-prev')) $('cl-prev').onclick = function () { _claimsPage--; loadClaims(); };
            if ($('cl-next')) $('cl-next').onclick = function () { _claimsPage++; loadClaims(); };
        } catch (err) {
            tbody.innerHTML = '<tr><td colspan="5" class="text-center text-danger py-3">' + esc(err.message) + '</td></tr>';
        }
    }

    // ── Event form ──────────────────────────────────────────────────────────

    // Banner image: a link field with an "Upload image" button (prefix em = event, fm = flash sale).
    function showPreview(prefix) {
        var url = $(prefix + '-image').value.trim();
        var img = $(prefix + '-image-preview');
        img.hidden = !/^https?:\/\//i.test(url);
        if (!img.hidden) img.src = url; else img.removeAttribute('src');
    }
    function wireBannerUpload(prefix) {
        var input = $(prefix + '-image-file');
        $(prefix + '-image').addEventListener('input', function () { showPreview(prefix); });
        $(prefix + '-image-preview').addEventListener('error', function () { this.hidden = true; });
        input.addEventListener('change', async function () {
            var file = input.files && input.files[0];
            input.value = '';
            if (!file) return;
            var btn = $(prefix + '-image-btn');
            formError(prefix + '-error', '');
            if (file.size > 5 * 1024 * 1024) { formError(prefix + '-error', 'The image must be 5MB or smaller.'); return; }
            btn.classList.add('btn-loading', 'disabled');
            try {
                var r = await SaleEventsApi.uploadBanner(file);
                $(prefix + '-image').value = r.url;
                showPreview(prefix);
            } catch (err) {
                formError(prefix + '-error', 'Upload failed: ' + err.message);
            } finally {
                btn.classList.remove('btn-loading', 'disabled');
            }
        });
    }

    function openEventForm(e) {
        _editingEventId = e ? e.id : null;
        $('em-title').textContent = e ? 'Edit sale event' : 'New sale event';
        $('em-name').value = e ? e.name : '';
        $('em-start').value = e ? toLocalInput(e.startsAt) : '';
        $('em-end').value = e ? toLocalInput(e.endsAt) : '';
        $('em-banner').value = e && e.bannerText ? e.bannerText : '';
        $('em-image').value = e && e.bannerImageUrl ? e.bannerImageUrl : '';
        showPreview('em');
        $('em-desc').value = e && e.description ? e.description : '';
        $('em-free').checked = e ? e.freeDeliveryEnabled : false;
        $('em-free-min').value = e && e.freeDeliveryMinAmount !== null ? e.freeDeliveryMinAmount : '';
        $('em-free-max').value = e && e.freeDeliveryMaxAmount != null ? e.freeDeliveryMaxAmount : '';
        $('em-free-limit').value = e && e.freeDeliveryLimit != null ? e.freeDeliveryLimit : '';
        $('em-free-wrap').hidden = !$('em-free').checked;
        $('em-active').checked = e ? e.isActive : true;
        formError('em-error', '');
        modal('modal-event').show();
    }

    async function saveEvent() {
        var payload = {
            name: $('em-name').value.trim(),
            startsAt: fromLocalInput($('em-start').value),
            endsAt: fromLocalInput($('em-end').value),
            bannerText: $('em-banner').value.trim(),
            bannerImageUrl: $('em-image').value.trim(),
            description: $('em-desc').value.trim(),
            freeDeliveryEnabled: $('em-free').checked,
            freeDeliveryMinAmount: $('em-free').checked && $('em-free-min').value !== '' ? Number($('em-free-min').value) : null,
            freeDeliveryMaxAmount: $('em-free').checked && $('em-free-max').value !== '' ? Number($('em-free-max').value) : null,
            freeDeliveryLimit: $('em-free').checked && $('em-free-limit').value !== '' ? Number($('em-free-limit').value) : null,
            isActive: $('em-active').checked,
        };
        if (!payload.name) return formError('em-error', 'Enter a name.');
        if (!payload.startsAt || !payload.endsAt) return formError('em-error', 'Enter when the event starts and ends.');
        if (payload.freeDeliveryEnabled && payload.freeDeliveryMinAmount === null) return formError('em-error', 'Enter the minimum order for free delivery (0 for every order).');
        if (payload.freeDeliveryMaxAmount !== null && payload.freeDeliveryMaxAmount < payload.freeDeliveryMinAmount) return formError('em-error', 'The most an order can come to must be at least the minimum.');
        if (payload.freeDeliveryLimit !== null && !(payload.freeDeliveryLimit >= 1 && Number.isInteger(payload.freeDeliveryLimit))) return formError('em-error', 'Enter a whole number of free deliveries (at least 1), or leave it empty.');
        var btn = $('em-save');
        busy(btn, true);
        try {
            var saved = _editingEventId ? await SaleEventsApi.update(_editingEventId, payload) : await SaleEventsApi.create(payload);
            modal('modal-event').hide();
            showAlert(_editingEventId ? 'Sale event saved.' : 'Sale event created. Add flash sales below if you want booking discounts.', 'success');
            if (location.hash.slice(1) === saved.id) { _event = saved; renderEvent(); } else { location.hash = saved.id; }
        } catch (err) {
            formError('em-error', err.message);
        } finally {
            busy(btn, false);
        }
    }

    // ── Flash sale form ─────────────────────────────────────────────────────

    async function ensureServices() {
        if (_services) return _services;
        var res = await SaleEventsApi.services();
        var list = Array.isArray(res) ? res : (res.data || res.items || res.services || []);
        _services = list.map(function (s) { return { id: s.id, name: s.name, price: s.walkInPrice }; })
            .sort(function (a, b) { return a.name.localeCompare(b.name); });
        return _services;
    }

    function renderServicePicker() {
        var q = $('fm-svc-search').value.trim().toLowerCase();
        var list = (_services || []).filter(function (s) { return !q || s.name.toLowerCase().indexOf(q) >= 0; });
        $('fm-services').innerHTML = list.length ? list.map(function (s) {
            return '<label class="form-check mb-1"><input class="form-check-input" type="checkbox" data-svc="' + s.id + '"' + (_picked[s.id] ? ' checked' : '') + '>' +
                '<span class="form-check-label">' + esc(s.name) + ' <span class="text-secondary small">' + ngn(s.price) + '</span></span></label>';
        }).join('') : '<div class="text-secondary small">No services match.</div>';
        var n = Object.keys(_picked).length;
        $('fm-svc-count').textContent = n ? n + ' service' + (n === 1 ? '' : 's') + ' chosen' : 'Choose at least one service, or tick All services.';
    }

    async function openFlashForm(f) {
        _editingFlashId = f ? f.id : null;
        $('fm-title').textContent = f ? 'Edit flash sale' : 'Add flash sale';
        $('fm-label').value = f && f.label ? f.label : '';
        $('fm-image').value = f && f.bannerImageUrl ? f.bannerImageUrl : '';
        showPreview('fm');
        $('fm-start').value = f ? toLocalInput(f.startsAt) : toLocalInput(_event.startsAt);
        $('fm-end').value = f ? toLocalInput(f.endsAt) : '';
        $('fm-percent').value = f ? f.discountPercent : '';
        $('fm-cap').value = f && f.maxDiscountAmount !== null ? f.maxDiscountAmount : '';
        $('fm-max').value = f ? f.maxBookings : '';
        $('fm-per').value = f ? f.perCustomerLimit : 1;
        $('fm-mobile').checked = f ? f.forMobile : true;
        $('fm-walkin').checked = f ? f.forWalkIn : true;
        $('fm-active').checked = f ? f.isActive : true;
        _picked = {};
        (f ? f.serviceIds : []).forEach(function (id) { _picked[id] = true; });
        $('fm-all').checked = !f || !f.serviceIds.length;
        $('fm-services-wrap').hidden = $('fm-all').checked;
        $('fm-svc-search').value = '';
        formError('fm-error', '');
        modal('modal-flash').show();
        try { await ensureServices(); renderServicePicker(); } catch (err) { formError('fm-error', 'Could not load services: ' + err.message); }
    }

    async function saveFlash() {
        var payload = {
            label: $('fm-label').value.trim(),
            bannerImageUrl: $('fm-image').value.trim(),
            startsAt: fromLocalInput($('fm-start').value),
            endsAt: fromLocalInput($('fm-end').value),
            discountPercent: Number($('fm-percent').value),
            maxDiscountAmount: $('fm-cap').value === '' ? null : Number($('fm-cap').value),
            maxBookings: Number($('fm-max').value),
            perCustomerLimit: Number($('fm-per').value) || 1,
            forMobile: $('fm-mobile').checked,
            forWalkIn: $('fm-walkin').checked,
            serviceIds: $('fm-all').checked ? [] : Object.keys(_picked),
            isActive: $('fm-active').checked,
        };
        if (!payload.startsAt || !payload.endsAt) return formError('fm-error', 'Enter when bookings get the flash sale (from and until).');
        if (!(payload.discountPercent > 0 && payload.discountPercent <= 100)) return formError('fm-error', 'Enter a discount between 0 and 100%.');
        if (!(payload.maxBookings >= 1)) return formError('fm-error', 'Enter how many bookings get it.');
        if (!payload.forMobile && !payload.forWalkIn) return formError('fm-error', 'Choose mobile bookings, walk-in bookings or both.');
        if (!$('fm-all').checked && !payload.serviceIds.length) return formError('fm-error', 'Choose at least one service, or tick All services.');
        var btn = $('fm-save');
        busy(btn, true);
        try {
            _event = _editingFlashId ? await SaleEventsApi.updateFlash(_editingFlashId, payload) : await SaleEventsApi.addFlash(_event.id, payload);
            modal('modal-flash').hide();
            renderEvent();
            showAlert(_editingFlashId ? 'Flash sale saved.' : 'Flash sale added.', 'success');
        } catch (err) {
            formError('fm-error', err.message);
        } finally {
            busy(btn, false);
        }
    }

    // ── Wiring ──────────────────────────────────────────────────────────────

    function route() {
        var id = location.hash.slice(1);
        if (id) openEvent(id); else { _event = null; loadList(); }
    }

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard(['sales:read'])) return;
        _canManage = RBAC.can('sales:manage');

        $('f-status').addEventListener('change', loadList);
        $('ev-tbody').addEventListener('click', function (ev) {
            var tr = ev.target.closest('tr[data-id]');
            if (tr) { ev.preventDefault(); location.hash = tr.dataset.id; }
        });
        $('btn-back').addEventListener('click', function (ev) { ev.preventDefault(); location.hash = ''; });
        $('btn-new').addEventListener('click', function () { openEventForm(null); });
        $('btn-edit').addEventListener('click', function () { openEventForm(_event); });
        $('em-free').addEventListener('change', function () { $('em-free-wrap').hidden = !this.checked; });
        $('em-save').addEventListener('click', saveEvent);
        $('btn-toggle').addEventListener('click', function () {
            var on = !_event.isActive;
            confirmBox(on ? 'Switch this event on?' : 'Switch this event off?',
                on ? 'Free delivery and flash sales apply again during the event dates.' : 'Free delivery and its flash sales stop now. Bookings and orders already made keep their prices.',
                on ? 'Switch on' : 'Switch off',
                async function () { _event = await SaleEventsApi.setActive(_event.id, on); renderEvent(); showAlert(on ? 'Sale event switched on.' : 'Sale event switched off.', 'success'); });
        });
        $('btn-delete').addEventListener('click', function () {
            confirmBox('Delete this sale event?', 'Only possible before any customer has used it. This cannot be undone.', 'Delete',
                async function () { await SaleEventsApi.remove(_event.id); showAlert('Sale event deleted.', 'success'); location.hash = ''; });
        });

        $('btn-add-flash').addEventListener('click', function () { openFlashForm(null); });
        wireBannerUpload('em');
        wireBannerUpload('fm');
        $('fs-tbody').addEventListener('click', function (ev) {
            var b = ev.target.closest('[data-act]');
            if (!b) return;
            var f = _event.flashSales.find(function (x) { return x.id === b.dataset.id; });
            if (!f) return;
            if (b.dataset.act === 'edit-flash') openFlashForm(f);
            if (b.dataset.act === 'toggle-flash') {
                var on = !f.isActive;
                confirmBox(on ? 'Switch this flash sale on?' : 'Switch this flash sale off?', on ? 'Bookings in its time window get the discount again.' : 'New bookings stop getting this discount now.', on ? 'Switch on' : 'Switch off',
                    async function () { _event = await SaleEventsApi.setFlashActive(f.id, on); renderEvent(); });
            }
            if (b.dataset.act === 'delete-flash') {
                confirmBox('Delete this flash sale?', 'It has not been used yet. This cannot be undone.', 'Delete',
                    async function () { _event = await SaleEventsApi.removeFlash(f.id); renderEvent(); });
            }
        });
        $('fm-all').addEventListener('change', function () { $('fm-services-wrap').hidden = this.checked; if (!this.checked) renderServicePicker(); });
        $('fm-svc-search').addEventListener('input', renderServicePicker);
        $('fm-services').addEventListener('change', function (ev) {
            var id = ev.target.dataset.svc;
            if (!id) return;
            if (ev.target.checked) _picked[id] = true; else delete _picked[id];
            renderServicePicker();
        });
        $('fm-save').addEventListener('click', saveFlash);

        $('cf-ok').addEventListener('click', async function () {
            if (!_confirm) return;
            var btn = this;
            busy(btn, true);
            try { await _confirm(); modal('modal-confirm').hide(); } catch (err) { formError('cf-error', err.message); } finally { busy(btn, false); }
        });

        window.addEventListener('hashchange', route);
        route();
    });
})();
