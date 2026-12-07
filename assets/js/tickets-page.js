/**
 * Event Tickets page (tickets.html): events with their showtimes and ticket
 * types, ticket orders (cancel + refund) and door check-in.
 * Requires: auth.js, rbac.js, api-utils/tickets.js, tabler.min.js (bootstrap), rich-text-editor.js
 */
(function () {
    'use strict';

    var CATEGORY = { MOVIE: 'Movie', SPORTS: 'Sports', CONCERT: 'Concert', COMEDY: 'Comedy', THEATRE: 'Theatre', OTHER: 'Other' };
    var EVENT_STATUS = {
        DRAFT: { label: 'Draft', cls: 'bg-secondary-lt' },
        PUBLISHED: { label: 'On sale', cls: 'bg-green-lt' },
        CANCELLED: { label: 'Cancelled', cls: 'bg-red-lt' },
    };
    var TICKET_STATUS = { VALID: 'bg-green-lt', USED: 'bg-blue-lt', CANCELLED: 'bg-red-lt' };

    var _canManage = false, _canCheckIn = false;
    var _event = null;          // the event open in the Events tab
    var _ordersPage = 1, _ordersMeta = null, _searchTimer = null;
    var _poster = null;         // poster URL in the event form
    var _editing = { eventId: null, showtimeId: null, typeId: null };
    var _confirm = null;

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function ngn(v) { return '₦' + Number(v || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 }); }
    function when(d) {
        if (!d) return '-';
        return new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
    }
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
    function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + type + ' alert-dismissible" role="alert">' + esc(msg) +
            '<a class="btn-close" data-bs-dismiss="alert"></a></div>';
        if (type === 'success') setTimeout(function () { $('page-alert').innerHTML = ''; }, 6000);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    // Tabler 1.4 puts Bootstrap at tabler.bootstrap (as other admin pages handle).
    function modal(id) { var bs = window.bootstrap || (window.tabler && window.tabler.bootstrap); return bs.Modal.getOrCreateInstance($(id)); }
    function formError(id, msg) { $(id).textContent = msg || ''; $(id).classList.toggle('d-none', !msg); }

    /** Confirm box; with a reason box when needReason. Calls fn(reason). */
    function confirmBox(title, text, okLabel, needReason, fn) {
        $('cf-title').textContent = title;
        $('cf-text').textContent = text;
        $('cf-ok').textContent = okLabel;
        $('cf-reason-wrap').hidden = !needReason;
        $('cf-reason').value = '';
        formError('cf-error', '');
        _confirm = { fn: fn, needReason: needReason };
        modal('modal-confirm').show();
        if (needReason) setTimeout(function () { $('cf-reason').focus(); }, 300);
    }

    // ── Tabs ────────────────────────────────────────────────────────────────

    function showTab(tab) {
        if (['events', 'orders', 'checkin'].indexOf(tab) < 0) tab = 'events';
        if (tab === 'checkin' && !_canCheckIn) tab = 'events';
        if (tab !== 'checkin' && !RBAC.can('tickets:read')) tab = 'checkin';
        document.querySelectorAll('#tabs [data-tab]').forEach(function (a) { a.classList.toggle('active', a.dataset.tab === tab); });
        document.querySelectorAll('[data-pane]').forEach(function (p) { p.hidden = p.dataset.pane !== tab; });
        if (tab === 'events') { _event ? openEvent(_event.id) : loadEvents(); }
        if (tab === 'orders') { loadEventFilter(); loadOrders(); }
        if (tab === 'checkin') setTimeout(function () { $('ci-code').focus(); }, 50);
    }

    // ── Events list ─────────────────────────────────────────────────────────

    async function loadEvents() {
        $('events-list-view').hidden = false;
        $('event-view').hidden = true;
        _event = null;
        try {
            var rows = await TicketsApi.events({ status: $('ev-status').value, search: $('ev-search').value.trim() });
            $('ev-tbody').innerHTML = rows.length ? rows.map(function (e) {
                var st = EVENT_STATUS[e.status] || { label: e.status, cls: '' };
                return '<tr><td><div class="d-flex align-items-center gap-2">' +
                    (e.coverImageUrl ? '<img src="' + esc(e.coverImageUrl) + '" alt="" class="rounded" style="width:36px;height:48px;object-fit:cover">' : '') +
                    '<div><div class="fw-semibold">' + esc(e.title) + (e.isFeatured ? ' <span class="badge bg-yellow-lt">Featured</span>' : '') + '</div>' +
                    '<div class="small text-secondary">' + esc(CATEGORY[e.category] || e.category) + ' · ' + esc(e.venueName) + (e.city ? ', ' + esc(e.city) : '') + '</div></div></div></td>' +
                    '<td class="small">' + (e.nextShowtime ? esc(when(e.nextShowtime)) + (e.upcomingShowtimes > 1 ? '<div class="text-secondary">+' + (e.upcomingShowtimes - 1) + ' more</div>' : '') : '<span class="text-secondary">None ahead</span>') + '</td>' +
                    '<td class="text-end">' + e.ticketsSold + '</td><td class="text-end">' + esc(ngn(e.revenue)) + '</td>' +
                    '<td><span class="badge ' + st.cls + '">' + esc(st.label) + '</span></td>' +
                    '<td class="text-end"><button class="btn btn-sm" data-open="' + esc(e.id) + '">Open</button></td></tr>';
            }).join('') : '<tr><td colspan="6" class="text-center text-secondary py-4">No events yet.' + (_canManage ? ' Create one with New event.' : '') + '</td></tr>';
        } catch (e) {
            $('ev-tbody').innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
        }
    }

    // ── One event ───────────────────────────────────────────────────────────

    async function openEvent(id) {
        $('events-list-view').hidden = true;
        $('event-view').hidden = false;
        $('event-view').innerHTML = '<div class="text-center py-5"><div class="spinner-border"></div></div>';
        try {
            _event = await TicketsApi.event(id);
            renderEvent();
        } catch (e) {
            $('event-view').innerHTML = '<div class="alert alert-danger">' + esc(e.message) + '</div><button class="btn" id="btn-back">Back to events</button>';
            $('btn-back').onclick = loadEvents;
        }
    }

    function renderEvent() {
        var e = _event;
        var st = EVENT_STATUS[e.status] || { label: e.status, cls: '' };
        var live = e.status !== 'CANCELLED';
        var actions = '';
        if (_canManage && live) {
            actions += e.status === 'PUBLISHED'
                ? '<button class="btn btn-outline-secondary" data-act="unpublish">Take off sale</button>'
                : '<button class="btn btn-success" data-act="publish">Publish (put on sale)</button>';
            actions += '<button class="btn" data-act="edit">Edit details</button>';
            actions += '<button class="btn btn-outline-danger" data-act="cancel-event">Cancel event</button>';
        }
        if (_canManage && !e.showtimes.some(function (s) { return s.ticketsSold > 0; })) actions += '<button class="btn btn-ghost-danger" data-act="delete-event">Delete</button>';

        var types = e.ticketTypes.length ? e.ticketTypes.map(function (t) {
            return '<tr><td><div class="fw-semibold">' + esc(t.name) + (t.isActive ? '' : ' <span class="badge bg-secondary-lt">Off sale</span>') + '</div>' +
                (t.description ? '<div class="small text-secondary">' + esc(t.description) + '</div>' : '') + '</td>' +
                '<td class="text-end">' + esc(ngn(t.price)) + '</td><td class="text-end">' + t.capacity + '</td>' +
                '<td class="text-end">' + (_canManage && live ? '<button class="btn btn-sm" data-edit-type="' + esc(t.id) + '">Edit</button> <button class="btn btn-sm btn-ghost-danger" data-del-type="' + esc(t.id) + '">Delete</button>' : '') + '</td></tr>';
        }).join('') : '<tr><td colspan="4" class="text-center text-secondary py-3">No ticket types yet. Add one (e.g. Regular, VIP).</td></tr>';

        var now = Date.now();
        var shows = e.showtimes.length ? e.showtimes.map(function (s) {
            var past = new Date(s.startsAt).getTime() < now;
            var seats = s.seats.map(function (x) {
                var pct = x.capacity ? Math.round((x.sold / x.capacity) * 100) : 0;
                return '<div class="small">' + esc(x.name) + ': <strong>' + x.sold + '</strong>/' + x.capacity + (x.left === 0 && x.capacity ? ' <span class="badge bg-red-lt">Sold out</span>' : '') +
                    '<div class="progress progress-sm mt-1" style="max-width:160px"><div class="progress-bar" style="width:' + pct + '%"></div></div></div>';
            }).join('');
            var badge = s.status === 'CANCELLED' ? '<span class="badge bg-red-lt">Cancelled</span>' : past ? '<span class="badge bg-secondary-lt">Past</span>' : '<span class="badge bg-green-lt">Upcoming</span>';
            var act = '';
            if (_canManage && s.status === 'ACTIVE' && live) {
                act = '<button class="btn btn-sm" data-edit-show="' + esc(s.id) + '">Edit</button> ' +
                    (s.ticketsSold ? '<button class="btn btn-sm btn-outline-danger" data-cancel-show="' + esc(s.id) + '">Cancel &amp; refund</button>' : '<button class="btn btn-sm btn-ghost-danger" data-del-show="' + esc(s.id) + '">Delete</button>');
            }
            return '<tr><td><div class="fw-semibold">' + esc(when(s.startsAt)) + '</div>' + (s.label ? '<div class="small text-secondary">' + esc(s.label) + '</div>' : '') + badge + '</td>' +
                '<td>' + (seats || '<span class="small text-secondary">Add ticket types</span>') + '</td>' +
                '<td class="text-end">' + s.ticketsSold + '<div class="small text-secondary">' + esc(ngn(s.revenue)) + '</div></td>' +
                '<td class="text-end">' + s.checkedIn + '</td>' +
                '<td class="text-end"><button class="btn btn-sm" data-orders-show="' + esc(s.id) + '">Orders</button> ' + act + '</td></tr>';
        }).join('') : '<tr><td colspan="5" class="text-center text-secondary py-3">No showtimes yet. Add the date and time it happens.</td></tr>';

        $('event-view').innerHTML =
            '<button class="btn btn-ghost-secondary btn-sm mb-3" id="btn-back">&larr; All events</button>' +
            '<div class="d-flex flex-wrap gap-3 align-items-start mb-3">' +
            (e.coverImageUrl ? '<img src="' + esc(e.coverImageUrl) + '" alt="" class="rounded border" style="width:96px;height:128px;object-fit:cover">' : '') +
            '<div class="flex-fill"><h3 class="mb-1">' + esc(e.title) + ' <span class="badge ' + st.cls + '">' + esc(st.label) + '</span></h3>' +
            '<div class="text-secondary">' + esc(CATEGORY[e.category] || e.category) + ' · ' + esc(e.venueName) + (e.city ? ', ' + esc(e.city) : '') + '</div>' +
            (e.highlights ? '<div class="small mt-1">' + esc(e.highlights) + '</div>' : '') +
            '<div class="small text-secondary mt-1">Up to ' + e.maxPerOrder + ' tickets per order' + (e.salesCloseMinutes ? ' · sales close ' + e.salesCloseMinutes + ' min before each showtime' : '') + '</div>' +
            (e.status === 'CANCELLED' ? '<div class="small text-danger mt-1">Cancelled: ' + esc(e.cancelReason || '') + '</div>' : '') +
            (e.status === 'DRAFT' ? '<div class="small text-warning mt-1">Draft: customers cannot see it until you publish it.</div>' : '') +
            '</div><div class="btn-list">' + actions + '</div></div>' +

            '<div class="row g-3"><div class="col-lg-5"><div class="card"><div class="card-header"><h3 class="card-title">Ticket types</h3>' +
            (_canManage && live ? '<button class="btn btn-sm btn-primary ms-auto" id="btn-add-type">Add ticket type</button>' : '') + '</div>' +
            '<div class="table-responsive"><table class="table table-vcenter card-table"><thead><tr><th>Type</th><th class="text-end">Price</th><th class="text-end">Seats each</th><th></th></tr></thead><tbody>' + types + '</tbody></table></div></div></div>' +

            '<div class="col-lg-7"><div class="card"><div class="card-header"><h3 class="card-title">Showtimes</h3>' +
            (_canManage && live ? '<button class="btn btn-sm btn-primary ms-auto" id="btn-add-show">Add showtime</button>' : '') + '</div>' +
            '<div class="table-responsive"><table class="table table-vcenter card-table"><thead><tr><th>When</th><th>Seats sold</th><th class="text-end">Sold</th><th class="text-end">Checked in</th><th></th></tr></thead><tbody>' + shows + '</tbody></table></div></div></div></div>';

        $('btn-back').onclick = function () { location.hash = 'events'; loadEvents(); };
        if ($('btn-add-type')) $('btn-add-type').onclick = function () { openTypeForm(null); };
        if ($('btn-add-show')) $('btn-add-show').onclick = function () { openShowtimeForm(null); };
    }

    async function eventAction(act) {
        var e = _event;
        try {
            if (act === 'publish') { _event = await TicketsApi.setStatus(e.id, 'PUBLISHED'); renderEvent(); showAlert('Published: it is on sale in the app.', 'success'); }
            if (act === 'unpublish') { _event = await TicketsApi.setStatus(e.id, 'DRAFT'); renderEvent(); showAlert('Taken off sale. Tickets already sold stay valid.', 'success'); }
            if (act === 'edit') openEventForm(e);
            if (act === 'cancel-event') {
                confirmBox('Cancel ' + e.title + '?', 'Every showtime is cancelled and every paid order is refunded to the customer\'s wallet. Customers are emailed and notified. This cannot be undone.', 'Cancel event and refund', true, async function (reason) {
                    var r = await TicketsApi.cancelEvent(e.id, reason);
                    _event = r; renderEvent();
                    showAlert('Event cancelled. ' + plural(r.refundedOrders || 0, 'order') + ' refunded.', 'success');
                });
            }
            if (act === 'delete-event') {
                confirmBox('Delete ' + e.title + '?', 'No tickets were sold, so it is removed completely.', 'Delete', false, async function () {
                    await TicketsApi.deleteEvent(e.id);
                    showAlert('Event deleted.', 'success');
                    location.hash = 'events'; loadEvents();
                });
            }
        } catch (err) { showAlert(err.message, 'danger'); }
    }

    // ── Event form ──────────────────────────────────────────────────────────

    function openEventForm(e) {
        _editing.eventId = e ? e.id : null;
        $('evm-title').textContent = e ? 'Edit event' : 'New event';
        $('evm-name').value = e ? e.title : '';
        $('evm-category').value = e ? e.category : 'MOVIE';
        $('evm-venue').value = e ? e.venueName : '';
        $('evm-city').value = e ? (e.city || '') : '';
        $('evm-address').value = e ? (e.venueAddress || '') : '';
        $('evm-highlights').value = e ? (e.highlights || '') : '';
        $('evm-age').value = e ? (e.ageRating || '') : '';
        $('evm-duration').value = e && e.durationMinutes ? e.durationMinutes : '';
        $('evm-max').value = e ? e.maxPerOrder : 10;
        $('evm-close').value = e ? e.salesCloseMinutes : 0;
        $('evm-featured').checked = !!(e && e.isFeatured);
        $('evm-description').value = e ? (e.description || '') : '';
        $('evm-file').value = '';
        $('evm-file-status').textContent = 'JPG, PNG or WebP, up to 5 MB. Portrait (3:4) looks best in the app.';
        setPoster(e ? e.coverImageUrl : null);
        formError('evm-error', '');
        modal('modal-event').show();
    }
    function setPoster(url) {
        _poster = url || null;
        $('evm-poster').hidden = !_poster;
        if (_poster) $('evm-poster').src = _poster;
    }
    async function uploadPoster() {
        var f = $('evm-file').files[0];
        if (!f) return;
        if (f.size > 5 * 1024 * 1024) { $('evm-file-status').textContent = 'The image must be 5 MB or smaller.'; return; }
        $('evm-file-status').textContent = 'Uploading...';
        $('evm-save').disabled = true;
        try {
            var r = await TicketsApi.uploadImage(f);
            setPoster(r.imageUrl);
            $('evm-file-status').textContent = 'Poster uploaded.';
        } catch (err) {
            $('evm-file-status').textContent = err.message;
        } finally {
            $('evm-save').disabled = false;
        }
    }
    async function saveEvent() {
        var num = function (id) { var v = $(id).value.trim(); return v === '' ? null : Number(v); };
        var payload = {
            title: $('evm-name').value.trim(), category: $('evm-category').value, venueName: $('evm-venue').value.trim(),
            city: $('evm-city').value.trim() || null, venueAddress: $('evm-address').value.trim() || null,
            highlights: $('evm-highlights').value.trim() || null, ageRating: $('evm-age').value.trim() || null,
            durationMinutes: num('evm-duration'), maxPerOrder: num('evm-max') || 10, salesCloseMinutes: num('evm-close') || 0,
            isFeatured: $('evm-featured').checked, description: $('evm-description').value || null, coverImageUrl: _poster,
        };
        if (!payload.title) return formError('evm-error', 'Give the event a title.');
        if (!payload.venueName) return formError('evm-error', 'Where is it? Enter the venue.');
        $('evm-save').disabled = true;
        try {
            _event = _editing.eventId ? await TicketsApi.updateEvent(_editing.eventId, payload) : await TicketsApi.createEvent(payload);
            modal('modal-event').hide();
            location.hash = 'events';
            $('events-list-view').hidden = true;
            $('event-view').hidden = false;
            renderEvent();
            showAlert(_editing.eventId ? 'Event saved.' : 'Event created as a draft. Add ticket types and showtimes, then publish it.', 'success');
        } catch (err) {
            formError('evm-error', err.message);
        } finally {
            $('evm-save').disabled = false;
        }
    }

    // ── Showtimes ───────────────────────────────────────────────────────────

    function openShowtimeForm(s) {
        _editing.showtimeId = s ? s.id : null;
        $('stm-title').textContent = s ? 'Edit showtime' : 'Add showtime';
        $('stm-start').value = s ? toLocalInput(s.startsAt) : '';
        $('stm-end').value = s && s.endsAt ? toLocalInput(s.endsAt) : '';
        $('stm-label').value = s ? (s.label || '') : '';
        $('stm-hint').textContent = s && s.ticketsSold ? 'Tickets were sold for this showtime: if you change the start, ticket holders are emailed and notified.' : '';
        formError('stm-error', '');
        modal('modal-showtime').show();
    }
    async function saveShowtime() {
        var payload = { startsAt: fromLocalInput($('stm-start').value), endsAt: fromLocalInput($('stm-end').value), label: $('stm-label').value.trim() || null };
        if (!payload.startsAt) return formError('stm-error', 'Choose when it starts.');
        $('stm-save').disabled = true;
        try {
            _event = _editing.showtimeId ? await TicketsApi.updateShowtime(_editing.showtimeId, payload) : await TicketsApi.addShowtime(_event.id, payload);
            modal('modal-showtime').hide();
            renderEvent();
        } catch (err) {
            formError('stm-error', err.message);
        } finally {
            $('stm-save').disabled = false;
        }
    }

    // ── Ticket types ────────────────────────────────────────────────────────

    function openTypeForm(t) {
        _editing.typeId = t ? t.id : null;
        $('ttm-title').textContent = t ? 'Edit ticket type' : 'Add ticket type';
        $('ttm-name').value = t ? t.name : '';
        $('ttm-price').value = t ? t.price : '';
        $('ttm-capacity').value = t ? t.capacity : '';
        $('ttm-desc').value = t ? (t.description || '') : '';
        $('ttm-sort').value = t ? t.sortOrder : 0;
        $('ttm-active').checked = t ? t.isActive : true;
        formError('ttm-error', '');
        modal('modal-type').show();
    }
    async function saveType() {
        var payload = {
            name: $('ttm-name').value.trim(), price: Number($('ttm-price').value), capacity: Number($('ttm-capacity').value),
            description: $('ttm-desc').value.trim() || null, sortOrder: Number($('ttm-sort').value) || 0, isActive: $('ttm-active').checked,
        };
        if (!payload.name) return formError('ttm-error', 'Name the ticket type.');
        if ($('ttm-price').value === '' || !(payload.price >= 0)) return formError('ttm-error', 'Enter the price (0 for free).');
        if ($('ttm-capacity').value === '' || !(payload.capacity >= 0)) return formError('ttm-error', 'Enter the number of seats per showtime.');
        $('ttm-save').disabled = true;
        try {
            _event = _editing.typeId ? await TicketsApi.updateType(_editing.typeId, payload) : await TicketsApi.addType(_event.id, payload);
            modal('modal-type').hide();
            renderEvent();
        } catch (err) {
            formError('ttm-error', err.message);
        } finally {
            $('ttm-save').disabled = false;
        }
    }

    // ── Orders ──────────────────────────────────────────────────────────────

    var _eventsForFilter = false;
    async function loadEventFilter() {
        if (_eventsForFilter) return;
        try {
            var rows = await TicketsApi.events({});
            var keep = $('or-event').value;
            $('or-event').innerHTML = '<option value="">All events</option>' + rows.map(function (e) { return '<option value="' + esc(e.id) + '">' + esc(e.title) + '</option>'; }).join('');
            $('or-event').value = keep;
            _eventsForFilter = true;
        } catch (e) { /* the filter just stays at All events */ }
    }

    var _ordersShowtime = '';
    async function loadOrders() {
        $('or-tbody').innerHTML = '<tr><td colspan="6" class="text-center text-secondary py-4">Loading...</td></tr>';
        try {
            var res = await TicketsApi.orders({ page: _ordersPage, search: $('or-search').value.trim(), eventId: $('or-event').value, status: $('or-status').value, showtimeId: _ordersShowtime });
            _ordersMeta = res.meta;
            $('or-tbody').innerHTML = res.data.length ? res.data.map(function (o) {
                var name = [o.user.firstName, o.user.lastName].filter(Boolean).join(' ');
                var tickets = o.tickets.map(function (t) {
                    return '<div class="small text-nowrap"><code>' + esc(t.code) + '</code> ' + esc(t.ticketType.name) + ' <span class="badge ' + (TICKET_STATUS[t.status] || '') + '">' + esc(t.status === 'USED' ? 'Checked in' : t.status === 'VALID' ? 'Valid' : 'Cancelled') + '</span></div>';
                }).join('');
                var canCancel = _canManage && o.status === 'PAID' && !o.tickets.some(function (t) { return t.status === 'USED'; });
                return '<tr><td><div class="fw-semibold">' + esc(o.orderCode) + '</div><div class="small text-secondary">' + esc(when(o.createdAt)) + '</div>' +
                    (o.status === 'CANCELLED' ? '<span class="badge bg-red-lt">Cancelled</span>' + (o.refundedAmount ? '<div class="small text-secondary">Refunded ' + esc(ngn(o.refundedAmount)) + '</div>' : '') : '') + '</td>' +
                    '<td><div>' + esc(name || '-') + '</div><div class="small text-secondary">' + esc(o.user.email || '') + (o.user.phone ? ' · ' + esc(o.user.phone) : '') + '</div></td>' +
                    '<td><div>' + esc(o.event.title) + '</div><div class="small text-secondary">' + esc(when(o.showtime.startsAt)) + (o.showtime.label ? ' · ' + esc(o.showtime.label) : '') + '</div></td>' +
                    '<td class="text-end">' + esc(ngn(o.totalAmount)) + '<div class="small text-secondary">' + plural(o.quantity, 'ticket') + '</div></td>' +
                    '<td>' + tickets + '</td>' +
                    '<td class="text-end">' + (canCancel ? '<button class="btn btn-sm btn-outline-danger" data-cancel-order="' + esc(o.id) + '" data-code="' + esc(o.orderCode) + '" data-amount="' + o.totalAmount + '">Cancel &amp; refund</button>' : '') + '</td></tr>';
            }).join('') : '<tr><td colspan="6" class="text-center text-secondary py-4">No ticket orders match.</td></tr>';
            $('or-count').textContent = plural(res.meta.total, 'order') + (_ordersShowtime ? ' for one showtime (clear the search box filters to see all)' : '');
            $('or-prev').disabled = _ordersPage <= 1;
            $('or-next').disabled = _ordersPage >= (res.meta.totalPages || 1);
        } catch (e) {
            $('or-tbody').innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
        }
    }

    // ── Door check-in ───────────────────────────────────────────────────────

    async function checkIn(ev) {
        ev.preventDefault();
        var code = $('ci-code').value.trim();
        if (!code) return;
        $('ci-btn').disabled = true;
        try {
            await submitCode(code);
        } finally {
            $('ci-btn').disabled = false;
            $('ci-code').value = '';
            if (!_camera) $('ci-code').focus();
        }
    }
    /** Checks a code in (from the box, a USB scanner or the camera) and shows the result. */
    async function submitCode(code) {
        try {
            var r = await TicketsApi.checkIn(code);
            showScan(r.ok, r.reason, r.ticket);
            buzz(r.ok);
        } catch (err) {
            showScan(false, err.message, null, code);
            buzz(false);
        }
    }
    function buzz(ok) {
        try { if (navigator.vibrate) navigator.vibrate(ok ? 120 : [80, 60, 80]); } catch (e) { /* not supported */ }
    }

    // Camera scanning: the phone's back camera, read in the page.
    var _camera = null;          // Html5Qrcode instance while on
    var _cameraBusy = false;     // a scan is being checked in
    var _lastCode = '', _lastAt = 0;
    async function toggleCamera() {
        if (_camera) return stopCamera();
        if (typeof Html5Qrcode === 'undefined') { showAlert('The camera scanner could not load. Check the internet connection and reload the page.', 'danger'); return; }
        $('ci-camera-wrap').hidden = false;
        $('ci-camera-btn').disabled = true;
        $('ci-camera-hint').textContent = 'Starting the camera...';
        try {
            _camera = new Html5Qrcode('ci-camera', { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false });
            await _camera.start(
                { facingMode: 'environment' },
                { fps: 10, qrbox: function (w, h) { var s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } },
                onCameraScan,
                function () { /* no QR in this frame */ }
            );
            $('ci-camera-hint').textContent = 'Point the camera at the ticket\'s QR code.';
            $('ci-camera-btn').innerHTML = 'Stop camera';
        } catch (err) {
            _camera = null;
            $('ci-camera-wrap').hidden = true;
            var msg = String(err && (err.message || err) || '');
            showAlert(/NotAllowed|Permission|denied/i.test(msg)
                ? 'Camera access was refused. Allow the camera for this site in the browser settings, then try again.'
                : /secure|https/i.test(msg) || !window.isSecureContext
                    ? 'The camera only works when the admin is opened over https.'
                    : 'The camera could not start: ' + msg, 'danger');
        } finally {
            $('ci-camera-btn').disabled = false;
        }
    }
    async function onCameraScan(text) {
        var code = String(text || '').trim();
        if (!code || _cameraBusy) return;
        // The same QR stays in view for a moment: read it once.
        if (code === _lastCode && Date.now() - _lastAt < 4000) return;
        _lastCode = code; _lastAt = Date.now();
        _cameraBusy = true;
        $('ci-camera-hint').textContent = 'Checking ' + code + '...';
        try { await submitCode(code); } finally {
            _cameraBusy = false;
            if (_camera) $('ci-camera-hint').textContent = 'Ready for the next ticket.';
        }
    }
    async function stopCamera() {
        var cam = _camera;
        _camera = null;
        try { if (cam) { await cam.stop(); cam.clear(); } } catch (e) { /* already stopped */ }
        $('ci-camera-wrap').hidden = true;
        $('ci-camera-btn').innerHTML = $('ci-camera-btn').dataset.label;
    }
    function showScan(ok, reason, t, typed) {
        var detail = t
            ? '<div class="mt-2"><div class="fw-semibold">' + esc(t.event.title) + '</div><div class="small">' + esc(when(t.showtime.startsAt)) + (t.showtime.label ? ' · ' + esc(t.showtime.label) : '') + '</div>' +
              '<div class="small">' + esc(t.ticketType) + ' ticket · ' + esc(t.holder || '-') + ' · order ' + esc(t.order.orderCode) + ' (' + plural(t.order.quantity, 'ticket') + ')</div>' +
              '<div class="small"><code>' + esc(t.code) + '</code></div></div>'
            : '';
        var notToday = t && ok && Math.abs(new Date(t.showtime.startsAt).getTime() - Date.now()) > 12 * 3600 * 1000
            ? '<div class="small mt-2"><strong>Check the date:</strong> this ticket is for ' + esc(when(t.showtime.startsAt)) + '.</div>' : '';
        $('ci-result').innerHTML = '<div class="alert ' + (ok ? 'alert-success' : 'alert-danger') + ' mb-0"><div class="w-100"><h2 class="mb-1">' + (ok ? 'Let in' : 'Do not let in') + '</h2>' +
            (ok ? '' : '<div class="fw-semibold">' + esc(reason) + '</div>') + detail + notToday + '</div></div>';
        var item = '<div class="list-group-item small"><span class="badge ' + (ok ? 'bg-green-lt' : 'bg-red-lt') + ' me-2">' + (ok ? 'In' : 'No') + '</span><code>' + esc(t ? t.code : typed) + '</code> ' +
            esc(t ? t.event.title : reason) + ' <span class="text-secondary">' + new Date().toLocaleTimeString('en-GB') + '</span></div>';
        var hist = $('ci-history');
        if (hist.querySelector('.text-secondary') && hist.children.length === 1 && !hist.querySelector('code')) hist.innerHTML = '';
        hist.insertAdjacentHTML('afterbegin', item);
    }

    // ── Wiring ──────────────────────────────────────────────────────────────

    document.addEventListener('DOMContentLoaded', function () {
        // Door staff may have only check-in; they land on that tab.
        if (!RBAC.applyPageGuard(['tickets:read', 'tickets:check_in'])) return;
        if (!RBAC.can('tickets:read')) {
            ['events', 'orders'].forEach(function (t) { document.querySelector('#tabs [data-tab="' + t + '"]').parentElement.hidden = true; });
        }
        _canManage = RBAC.can('tickets:manage');
        _canCheckIn = RBAC.can('tickets:check_in');
        if (_canManage) $('btn-new-event').classList.remove('d-none');
        if (!_canCheckIn) document.querySelector('#tabs [data-tab="checkin"]').parentElement.hidden = true;
        if (window.RichTextEditor) RichTextEditor.attach('evm-description', { minHeight: 140 });

        window.addEventListener('hashchange', function () { showTab(location.hash.slice(1)); });
        $('ev-status').addEventListener('change', loadEvents);
        $('ev-search').addEventListener('input', function () { clearTimeout(_searchTimer); _searchTimer = setTimeout(loadEvents, 300); });
        $('btn-new-event').addEventListener('click', function () { openEventForm(null); });
        $('ev-tbody').addEventListener('click', function (e) {
            var b = e.target.closest('[data-open]');
            if (b) openEvent(b.dataset.open);
        });
        $('event-view').addEventListener('click', function (e) {
            var b = e.target.closest('button');
            if (!b) return;
            if (b.dataset.act) return eventAction(b.dataset.act);
            if (b.dataset.editType) return openTypeForm(_event.ticketTypes.find(function (t) { return t.id === b.dataset.editType; }));
            if (b.dataset.delType) return confirmBox('Delete this ticket type?', 'Only possible while none of these tickets has been sold.', 'Delete', false, async function () { _event = await TicketsApi.deleteType(b.dataset.delType); renderEvent(); });
            if (b.dataset.editShow) return openShowtimeForm(_event.showtimes.find(function (s) { return s.id === b.dataset.editShow; }));
            if (b.dataset.delShow) return confirmBox('Delete this showtime?', 'No tickets were sold for it.', 'Delete', false, async function () { _event = await TicketsApi.deleteShowtime(b.dataset.delShow); renderEvent(); });
            if (b.dataset.cancelShow) return confirmBox('Cancel this showtime?', 'Its paid orders are refunded to the customers\' wallets, and the customers are emailed and notified. This cannot be undone.', 'Cancel and refund', true, async function (reason) {
                var r = await TicketsApi.cancelShowtime(b.dataset.cancelShow, reason);
                _event = r; renderEvent();
                showAlert('Showtime cancelled. ' + plural(r.refundedOrders || 0, 'order') + ' refunded.', 'success');
            });
            if (b.dataset.ordersShow) { _ordersShowtime = b.dataset.ordersShow; _ordersPage = 1; $('or-event').value = _event.id; location.hash = 'orders'; }
        });
        $('evm-file').addEventListener('change', uploadPoster);
        $('evm-save').addEventListener('click', saveEvent);
        $('stm-save').addEventListener('click', saveShowtime);
        $('ttm-save').addEventListener('click', saveType);

        $('or-search').addEventListener('input', function () { clearTimeout(_searchTimer); _searchTimer = setTimeout(function () { _ordersPage = 1; _ordersShowtime = ''; loadOrders(); }, 300); });
        $('or-event').addEventListener('change', function () { _ordersPage = 1; _ordersShowtime = ''; loadOrders(); });
        $('or-status').addEventListener('change', function () { _ordersPage = 1; loadOrders(); });
        $('or-prev').addEventListener('click', function () { if (_ordersPage > 1) { _ordersPage--; loadOrders(); } });
        $('or-next').addEventListener('click', function () { _ordersPage++; loadOrders(); });
        $('or-tbody').addEventListener('click', function (e) {
            var b = e.target.closest('[data-cancel-order]');
            if (!b) return;
            confirmBox('Cancel order ' + b.dataset.code + '?', 'Its tickets stop working, the seats go back on sale and ' + ngn(b.dataset.amount) + ' is refunded to the customer\'s wallet.', 'Cancel and refund', true, async function (reason) {
                await TicketsApi.cancelOrder(b.dataset.cancelOrder, reason);
                showAlert('Order cancelled and refunded.', 'success');
                loadOrders();
            });
        });

        $('ci-form').addEventListener('submit', checkIn);
        $('ci-camera-btn').dataset.label = $('ci-camera-btn').innerHTML;
        $('ci-camera-btn').addEventListener('click', toggleCamera);
        // Leaving the tab or page switches the camera off.
        window.addEventListener('hashchange', function () { if (_camera && location.hash !== '#checkin') stopCamera(); });
        document.addEventListener('visibilitychange', function () { if (document.hidden && _camera) stopCamera(); });

        $('cf-ok').addEventListener('click', async function () {
            if (!_confirm) return;
            var reason = $('cf-reason').value.trim();
            if (_confirm.needReason && !reason) return formError('cf-error', 'Give a reason; customers are told it.');
            var btn = this;
            btn.disabled = true;
            try {
                await _confirm.fn(reason);
                modal('modal-confirm').hide();
            } catch (err) {
                formError('cf-error', err.message);
            } finally {
                btn.disabled = false;
            }
        });

        showTab(location.hash.slice(1) || (RBAC.can('tickets:read') ? 'events' : 'checkin'));
    });
})();
