/**
 * Push Notifications page (push-notifications.html).
 * Send a notification to the customer or beautician app now, or schedule it;
 * see what was sent and its results; cancel or send early a scheduled one.
 * Requires: auth.js, rbac.js, push-campaigns.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var P = { read: 'push_campaigns:read', send: 'push_campaigns:send' };
    var AUDIENCE = { CUSTOMERS: 'Customer app', BEAUTICIANS: 'Beautician app', ALL: 'Both apps' };
    var PLATFORM = { ALL: 'iPhone and Android', IOS: 'iPhone only', ANDROID: 'Android only' };
    var STATUS = {
        SCHEDULED: { label: 'Scheduled', cls: 'bg-blue-lt' },
        SENDING: { label: 'Sending...', cls: 'bg-yellow-lt' },
        SENT: { label: 'Sent', cls: 'bg-green-lt' },
        CANCELLED: { label: 'Cancelled', cls: 'bg-secondary-lt' },
        FAILED: { label: 'Failed', cls: 'bg-red-lt' },
    };

    var _status = '';
    var _page = 1;
    var _meta = null;
    var _pending = null;      // payload waiting for the confirm button
    var _confirmAction = null;
    var _editId = null;       // the scheduled one being edited, or null for a new one
    var _refreshTimer = null;
    var _sizeTimer = null;

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function fmt(v) { return v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'; }
    function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + type + ' alert-dismissible" role="alert">' + esc(msg) +
            '<a class="btn-close" data-bs-dismiss="alert" aria-label="close"></a></div>';
        if (type === 'success') setTimeout(function () { $('page-alert').innerHTML = ''; }, 6000);
    }
    function when() { return document.querySelector('input[name="f-when"]:checked').value; }

    // ---- "When tapped, open": nothing, a shop product, a shop category or a link
    var _product = null;          // { id, name, price, category, imageUrl }
    var _categoriesLoaded = false;
    var _searchTimer = null;
    function ngn(v) { return '\u20a6' + Number(v || 0).toLocaleString('en-NG'); }
    function updateOpen() {
        var v = $('f-open').value;
        $('open-product').hidden = v !== 'product';
        $('open-category').hidden = v !== 'category';
        $('open-link').hidden = v !== 'link';
        $('open-hint').hidden = v !== 'product' && v !== 'category';
        if (v === 'product' && !_product) { searchProducts(); $('f-product-search').focus(); }
        if (v === 'category' && !_categoriesLoaded) loadCategories();
    }
    function chooseProduct(p) {
        _product = p;
        $('product-picker').hidden = !!p;
        $('product-chosen').hidden = !p;
        $('product-chosen').innerHTML = p
            ? (p.imageUrl ? '<img src="' + esc(p.imageUrl) + '" alt="" class="rounded" style="width:40px;height:40px;object-fit:cover">' : '') +
              '<div class="flex-fill" style="min-width:0"><div class="fw-semibold text-truncate">' + esc(p.name) + '</div><div class="small text-secondary">' + [p.price == null ? '' : ngn(p.price), p.category].filter(Boolean).map(esc).join(' · ') + '</div></div>' +
              '<button type="button" class="btn btn-sm btn-ghost-secondary" id="btn-product-change">Change</button>'
            : '';
    }
    function searchProducts() {
        clearTimeout(_searchTimer);
        _searchTimer = setTimeout(async function () {
            var box = $('product-results');
            box.innerHTML = '<div class="list-group-item small text-secondary">Searching...</div>';
            try {
                var res = await PushCampaigns.targets($('f-product-search').value.trim());
                box._items = res.products;
                box.innerHTML = res.products.length ? res.products.map(function (p, i) {
                    return '<button type="button" class="list-group-item list-group-item-action d-flex align-items-center gap-2" data-pick="' + i + '">' +
                        (p.imageUrl ? '<img src="' + esc(p.imageUrl) + '" alt="" class="rounded" style="width:32px;height:32px;object-fit:cover">' : '') +
                        '<span class="flex-fill text-truncate">' + esc(p.name) + '</span><span class="small text-secondary">' + esc(ngn(p.price)) + '</span></button>';
                }).join('') : '<div class="list-group-item small text-secondary">No products on sale in the shop match.</div>';
            } catch (e) {
                box.innerHTML = '<div class="list-group-item small text-danger">' + esc(e.message) + '</div>';
            }
        }, 250);
    }
    async function loadCategories() {
        try {
            var res = await PushCampaigns.targets('');
            $('f-category').innerHTML = '<option value="">Choose a category</option>' + res.categories.map(function (c) {
                return '<option value="' + esc(c.id) + '">' + esc(c.name) + ' (' + plural(c.shopProducts, 'product') + ' on sale)</option>';
            }).join('');
            _categoriesLoaded = true;
        } catch (e) {
            showAlert('Could not load categories: ' + e.message, 'danger');
        }
    }
    function resetOpen() {
        $('f-open').value = '';
        $('f-link').value = '';
        $('f-category').value = '';
        $('f-product-search').value = '';
        chooseProduct(null);
        updateOpen();
    }

    // ── Compose ─────────────────────────────────────────────────────────

    // Cover image: uploaded as soon as it is chosen; the address goes with the notification.
    var _imageUrl = null;
    var _imageBusy = false;

    function setImage(url) {
        _imageUrl = url || null;
        $('pv-image').classList.toggle('d-none', !_imageUrl);
        if (_imageUrl) $('pv-image').src = _imageUrl; else $('pv-image').removeAttribute('src');
        $('btn-image-remove').classList.toggle('d-none', !_imageUrl);
        $('btn-image').textContent = _imageUrl ? 'Change image' : 'Choose image';
        $('image-status').textContent = _imageUrl ? 'Image added.' : '';
    }

    async function uploadImage(file) {
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { $('image-status').textContent = 'Choose a JPG, PNG or WebP image.'; return; }
        if (file.size > 5 * 1024 * 1024) { $('image-status').textContent = 'That image is over 5 MB. Choose a smaller one.'; return; }
        _imageBusy = true;
        $('btn-image').disabled = true;
        $('image-status').textContent = 'Uploading...';
        try {
            var fd = new FormData();
            fd.append('image', file);
            var base = (window.API_BASE || '').replace(/\/$/, '');
            var res = await fetch(base + '/admin/push-campaigns/image', { method: 'POST', headers: { Authorization: 'Bearer ' + Auth.getToken() }, body: fd });
            var raw = await res.json().catch(function () { return {}; });
            if (!res.ok) throw new Error((Array.isArray(raw.message) ? raw.message.join(' ') : raw.message) || 'The image could not be uploaded.');
            setImage((raw.data || raw).imageUrl);
        } catch (e) {
            $('image-status').textContent = e.message;
        } finally {
            _imageBusy = false;
            $('btn-image').disabled = false;
        }
    }

    function updatePreview() {
        var t = $('f-title').value, b = $('f-body').value;
        $('pv-title').textContent = t || 'Title';
        $('pv-body').textContent = b || 'Message';
        $('title-count').textContent = t.length + '/80';
        $('body-count').textContent = b.length + '/300';
    }

    function updateWhen() {
        var later = when() === 'later';
        $('f-at').classList.toggle('d-none', !later);
        $('at-hint').classList.toggle('d-none', !later);
        $('btn-send').textContent = _editId ? (later ? 'Save changes' : 'Save and send now') : later ? 'Schedule' : 'Send now';
        if (later && !$('f-at').value) {
            var d = new Date(Date.now() + 60 * 60 * 1000);
            d.setMinutes(0, 0, 0);
            $('f-at').value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        }
    }

    var _size = null;
    function loadSize() {
        clearTimeout(_sizeTimer);
        $('audience-size').textContent = 'Counting...';
        _sizeTimer = setTimeout(async function () {
            try {
                var s = await PushCampaigns.audience($('f-audience').value, $('f-platform').value);
                _size = s;
                $('audience-size').innerHTML = s.devices
                    ? 'Reaches <strong>' + plural(s.people, 'person').replace('persons', 'people') + '</strong> on ' + plural(s.devices, 'device') + ' right now.'
                    : '<span class="text-warning">Nobody in this group has the app with notifications on yet.</span>';
                $('push-not-ready').innerHTML = s.pushReady ? '' :
                    '<div class="alert alert-warning">Push notifications are not set up on the server (Firebase), so nothing can be sent now. You can still schedule notifications.</div>';
            } catch (e) {
                $('audience-size').textContent = e.message;
            }
        }, 150);
    }

    // ── Send test: the unsent notification to one account's phones ─────
    async function sendTest() {
        var out = $('t-result');
        out.hidden = true;
        var payload;
        try {
            var f = readForm(true);
            payload = { title: f.title, body: f.body, link: f.link, productId: f.productId, categoryId: f.categoryId, imageUrl: f.imageUrl };
            var to = $('t-to').value.trim();
            if (to) payload.toEmail = to;
        } catch (e) {
            out.className = 'small mt-1 text-danger'; out.textContent = e.message; out.hidden = false;
            return;
        }
        var btn = $('btn-test');
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Sending';
        try {
            var r = await PushCampaigns.sendTest(payload);
            out.className = 'small mt-1 text-success';
            out.textContent = 'Test sent to ' + r.to + ' (' + r.delivered + ' of ' + r.devices + (r.devices === 1 ? ' phone' : ' phones') + ').';
        } catch (e) {
            out.className = 'small mt-1 text-danger';
            out.textContent = e.message || 'The test could not be sent.';
        } finally {
            out.hidden = false;
            btn.disabled = false;
            btn.textContent = 'Send test';
        }
    }

    function readForm(forTest) {
        var payload = {
            audience: $('f-audience').value,
            platform: $('f-platform').value,
            title: $('f-title').value.trim(),
            body: $('f-body').value.trim(),
            imageUrl: _imageUrl || undefined,
        };
        var open = $('f-open').value;
        if (open === 'link') {
            payload.link = $('f-link').value.trim() || undefined;
            if (!payload.link) throw new Error('Enter the link to open, or choose "The app".');
        }
        if (open === 'product') {
            if (!_product) throw new Error('Choose the product to open.');
            payload.productId = _product.id;
            payload._productName = _product.name;
        }
        if (open === 'category') {
            if (!$('f-category').value) throw new Error('Choose the category to open.');
            payload.categoryId = $('f-category').value;
            payload._categoryName = $('f-category').selectedOptions[0].textContent.replace(/ \(.*\)$/, '');
        }
        if ((payload.productId || payload.categoryId) && payload.audience === 'BEAUTICIANS' && !forTest) {
            throw new Error('Shop pages open in the customer app. Send it to customers, or choose "The app".');
        }
        if (_imageBusy) throw new Error('Wait for the image to finish uploading.');
        if (!payload.title) throw new Error('Give the notification a title.');
        if (!payload.body) throw new Error('Write the message.');
        if (payload.link && !/^(https:\/\/\S+|[a-z][a-z0-9+.-]*:\/\/\S+|\/\S*)$/i.test(payload.link)) {
            throw new Error('The link must start with https://, an app link (hairlux://...) or /.');
        }
        if (when() === 'later' && !forTest) {
            if (!$('f-at').value) throw new Error('Choose when to send it.');
            var at = new Date($('f-at').value);
            if (isNaN(at.getTime())) throw new Error('Choose a valid date and time.');
            if (at.getTime() < Date.now() + 60000) throw new Error('Choose a time at least a minute from now, or send it now.');
            payload.scheduledFor = at.toISOString();
        }
        return payload;
    }

    function askToSend() {
        $('f-error').hidden = true;
        try {
            _pending = readForm();
        } catch (e) {
            $('f-error').textContent = e.message;
            $('f-error').hidden = false;
            return;
        }
        var who = AUDIENCE[_pending.audience] + ' users (' + PLATFORM[_pending.platform] + ')';
        var reach = _size && _size.audience === _pending.audience && _size.platform === _pending.platform
            ? ', about ' + plural(_size.people, 'person').replace('persons', 'people') : '';
        $('confirm-title').textContent = _pending.scheduledFor ? 'Schedule this notification?' : 'Send this notification now?';
        $('confirm-text').innerHTML = '<p class="mb-1"><strong>' + esc(_pending.title) + '</strong></p><p class="text-secondary">' + esc(_pending.body) + '</p>' +
            (_pending.imageUrl ? '<img src="' + esc(_pending.imageUrl) + '" alt="Cover image" class="rounded mb-2" style="width:100%;aspect-ratio:2/1;object-fit:cover">' : '') +
            '<p class="mb-0">To ' + esc(who) + esc(reach) + (_pending.scheduledFor ? ', on <strong>' + esc(fmt(_pending.scheduledFor)) + '</strong>' : ', <strong>now</strong>') + '.' +
            (_pending.scheduledFor ? '' : ' This cannot be undone.') + '</p>' +
            (_pending.productId ? '<p class="mb-0 mt-1 small">Tapping it opens the product <strong>' + esc(_pending._productName) + '</strong>.</p>' : '') +
            (_pending.categoryId ? '<p class="mb-0 mt-1 small">Tapping it opens the category <strong>' + esc(_pending._categoryName) + '</strong>.</p>' : '');
        if (_editId) $('confirm-title').textContent = _pending.scheduledFor ? 'Save these changes?' : 'Save the changes and send it now?';
        $('btn-confirm').textContent = _pending.scheduledFor ? (_editId ? 'Save' : 'Schedule') : 'Send';
        _confirmAction = sendPending;
        bootstrap.Modal.getOrCreateInstance($('modal-confirm')).show();
    }

    async function sendPending() {
        var payload = Object.assign({}, _pending);
        delete payload._productName;
        delete payload._categoryName;
        var editing = _editId;
        var r = editing ? await PushCampaigns.update(editing, payload).catch(function (e) { load(); throw e; }) : await PushCampaigns.create(payload);
        if (editing) stopEdit(); else clearForm();
        showAlert(r.status === 'SCHEDULED' ? (editing ? 'Changes saved. It goes out ' : 'Scheduled for ') + fmt(r.scheduledFor) + '.' : 'Sending now. The results appear below in a moment.', 'success');
    }

    function clearForm() {
        ['f-title', 'f-body'].forEach(function (id) { $(id).value = ''; });
        resetOpen();
        setImage(null);
        updatePreview();
    }

    function hasDraft() { return !!(_editId || $('f-title').value.trim() || $('f-body').value.trim() || _imageUrl); }

    async function fillForm(c) {
        $('f-audience').value = c.audience;
        $('f-platform').value = c.platform;
        $('f-title').value = c.title;
        $('f-body').value = c.body;
        if (c.product) chooseProduct(c.product);
        if (c.category && !_categoriesLoaded) await loadCategories();
        if (c.category) $('f-category').value = c.category.id;
        if (c.link) $('f-link').value = c.link;
        $('f-open').value = c.product ? 'product' : c.category ? 'category' : c.link ? 'link' : '';
        updateOpen();
        setImage(c.imageUrl);
        updatePreview();
    }

    // ── Edit a scheduled one: the same form, filled in ─────────────────

    function setEditing(id) {
        _editId = id;
        $('compose-title').textContent = id ? 'Edit scheduled notification' : 'New notification';
        $('btn-stop-edit').hidden = !id;
        $('f-error').hidden = true;
        updateWhen();
    }

    function setWhen(iso) {
        document.querySelector('input[name="f-when"][value="' + (iso ? 'later' : 'now') + '"]').checked = true;
        var d = iso ? new Date(iso) : null;
        $('f-at').value = d ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    }

    /** Back to an empty form for a new one; the scheduled one stays as last saved. */
    function stopEdit() {
        clearForm();
        $('f-audience').selectedIndex = $('f-platform').selectedIndex = 0; // not the edited one's audience
        setWhen(null);
        setEditing(null);
        loadSize();
    }

    function askToEdit(id) {
        if (id === _editId) { $('compose-col').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
        if (!hasDraft()) { openEdit(id).catch(function (e) { showAlert(e.message, 'danger'); load(); }); return; }
        $('confirm-title').textContent = 'Replace what is in the form?';
        $('confirm-text').textContent = 'What you have typed and not saved will be lost.';
        $('btn-confirm').textContent = 'Replace it';
        _confirmAction = function () { return openEdit(id); };
        bootstrap.Modal.getOrCreateInstance($('modal-confirm')).show();
    }

    async function openEdit(id) {
        var c = await PushCampaigns.get(id);
        if (c.status !== 'SCHEDULED') throw new Error('This notification has already gone out or was cancelled, so it can no longer be edited.');
        clearForm();
        await fillForm(c);
        setWhen(c.scheduledFor);
        setEditing(id);
        loadSize();
        $('compose-col').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ── History ─────────────────────────────────────────────────────────

    function results(c) {
        if (c.status === 'SENT') {
            if (!c.devices) return '<span class="text-warning">' + esc(c.error || 'Nobody to send to') + '</span>';
            return plural(c.recipients, 'person').replace('persons', 'people') + ' · ' + c.delivered + ' of ' + plural(c.devices, 'device') + ' delivered' +
                (c.failed ? ' <span class="text-secondary">(' + c.failed + ' not delivered)</span>' : '');
        }
        if (c.status === 'FAILED') return '<span class="text-danger">' + esc(c.error || 'Failed') + '</span>';
        if (c.status === 'CANCELLED') return 'Cancelled' + (c.cancelledBy ? ' by ' + esc(c.cancelledBy) : '') + ' ' + esc(fmt(c.cancelledAt));
        if (c.status === 'SCHEDULED') return 'Goes out ' + esc(fmt(c.scheduledFor));
        return 'Sending...';
    }

    var APP = { CUSTOMER: 'Customer app', BEAUTICIAN: 'Beautician app' };
    var PHONE = { ANDROID: 'Android', IOS: 'iPhone' };

    /** Results per app and phone type, for sends made since this was recorded. */
    function breakdownTable(c) {
        if (c.status !== 'SENT' || !Array.isArray(c.breakdown) || !c.breakdown.length) return '';
        var showApp = c.audience === 'ALL';
        var rows = c.breakdown.map(function (r) {
            return '<tr>' +
                (showApp ? '<td>' + esc(APP[r.app] || r.app) + '</td>' : '') +
                '<td>' + esc(PHONE[r.platform] || r.platform) + '</td>' +
                '<td class="text-end">' + r.people + '</td>' +
                '<td class="text-end">' + r.devices + '</td>' +
                '<td class="text-end text-success">' + r.delivered + '</td>' +
                '<td class="text-end ' + (r.failed ? 'text-danger' : 'text-secondary') + '">' + r.failed + '</td>' +
                '</tr>';
        }).join('');
        return '<div class="table-responsive mt-2"><table class="table table-sm table-vcenter mb-0 small" style="max-width:560px">' +
            '<thead><tr>' + (showApp ? '<th>App</th>' : '') + '<th>Phone</th><th class="text-end">People</th><th class="text-end">Devices</th>' +
            '<th class="text-end">Delivered</th><th class="text-end">Not delivered</th></tr></thead>' +
            '<tbody>' + rows + '</tbody></table></div>';
    }

    /** People who tapped it. The app reports taps, so none yet may only mean older app versions. */
    function openedLine(c) {
        if ((c.status !== 'SENT' && c.status !== 'FAILED') || (!c.devices && !c.opened)) return '';
        if (!c.opened) return '<div class="small text-secondary mt-1">No opens recorded</div>';
        var pct = c.recipients ? ' (' + (Math.round(c.opened / c.recipients * 1000) / 10) + '% of people sent to)' : '';
        return '<div class="small mt-1"><strong>Opened by ' + esc(plural(c.opened, 'person').replace('persons', 'people')) + '</strong>' + esc(pct) +
            ' · <a href="#" data-opens="' + esc(c.id) + '" data-title="' + esc(c.title) + '">See who</a></div>';
    }

    var _opensId = null, _opensPage = 1;

    async function loadOpens() {
        var id = _opensId, page = _opensPage;
        $('opens-prev').disabled = $('opens-next').disabled = true;
        $('opens-list').innerHTML = '<div class="text-secondary py-3 text-center">Loading...</div>';
        try {
            var res = await PushCampaigns.opens(id, page);
            if (id !== _opensId || page !== _opensPage) return; // another one was opened meanwhile
            $('opens-label').textContent = plural(res.meta.total, 'person').replace('persons', 'people') +
                (res.meta.totalPages > 1 ? ' · page ' + res.meta.page + ' of ' + res.meta.totalPages : '');
            $('opens-prev').disabled = page <= 1;
            $('opens-next').disabled = page >= res.meta.totalPages;
            $('opens-list').innerHTML = '<div class="table-responsive"><table class="table table-sm table-vcenter mb-0"><thead><tr><th>Name</th><th>App</th><th>Phone</th><th>First opened</th></tr></thead><tbody>' +
                res.data.map(function (o) {
                    return '<tr><td>' + esc(o.name) + '</td><td>' + esc(APP[o.app] || o.app) + '</td><td>' + esc(PHONE[o.platform] || '-') + '</td><td>' + esc(fmt(o.openedAt)) + '</td></tr>';
                }).join('') + '</tbody></table></div>';
        } catch (e) {
            if (id === _opensId) $('opens-list').innerHTML = '<div class="text-danger py-3 text-center">' + esc(e.message) + '</div>';
        }
    }

    function showOpens(id, title) {
        _opensId = id;
        _opensPage = 1;
        $('opens-title').textContent = title;
        $('opens-label').textContent = '';
        bootstrap.Modal.getOrCreateInstance($('modal-opens')).show();
        loadOpens();
    }

    async function load() {
        clearTimeout(_refreshTimer);
        try {
            var res = await PushCampaigns.list({ status: _status || undefined, page: _page });
            _meta = res.meta;
            $('scheduled-count').textContent = _meta.scheduled || '';
            $('page-label').textContent = _meta.total ? plural(_meta.total, 'notification') + (_meta.totalPages > 1 ? ' · page ' + _meta.page + ' of ' + _meta.totalPages : '') : '';
            $('btn-prev').disabled = _meta.page <= 1;
            $('btn-next').disabled = _meta.page >= _meta.totalPages;
            var canSend = RBAC.can(P.send);
            $('campaign-list').innerHTML = res.data.length ? res.data.map(function (c) {
                var st = STATUS[c.status] || { label: c.status, cls: 'bg-secondary-lt' };
                var actions = c.status === 'SCHEDULED' && canSend
                    ? '<div class="btn-list mt-2"><button class="btn btn-sm btn-primary" data-edit="' + esc(c.id) + '">Edit</button>' +
                      '<button class="btn btn-sm btn-outline-primary" data-send-now="' + esc(c.id) + '">Send now</button>' +
                      '<button class="btn btn-sm btn-outline-danger" data-cancel="' + esc(c.id) + '">Cancel</button></div>'
                    : '';
                return '<div class="list-group-item">' +
                    '<div class="d-flex justify-content-between gap-2"><div style="min-width:0"><div class="fw-semibold">' + esc(c.title) + '</div>' +
                    '<div class="text-secondary small">' + esc(c.body) + '</div>' +
                    (c.link ? '<div class="small text-truncate">Link: ' + esc(c.link) + '</div>' : '') +
                    (c.product ? '<div class="small text-truncate">Opens product: ' + esc(c.product.name) + '</div>' : '') +
                    (c.category ? '<div class="small text-truncate">Opens category: ' + esc(c.category.name) + '</div>' : '') +
                    (c.imageUrl ? '<img src="' + esc(c.imageUrl) + '" alt="Cover image" class="rounded mt-2" style="width:160px;aspect-ratio:2/1;object-fit:cover">' : '') + '</div>' +
                    '<span class="badge ' + st.cls + ' align-self-start">' + esc(st.label) + '</span></div>' +
                    '<div class="small mt-1">' + esc(AUDIENCE[c.audience] || c.audience) + ', ' + esc(PLATFORM[c.platform] || c.platform) + ' · ' + results(c) + '</div>' + openedLine(c) + breakdownTable(c) +
                    '<div class="small text-secondary mt-1">' + (c.status === 'SCHEDULED' ? 'Scheduled' : 'Created') + ' by ' + esc(c.createdBy || 'an admin') + ' · ' + esc(fmt(c.createdAt)) +
                    (c.sentAt ? ' · sent ' + esc(fmt(c.sentAt)) : '') + '</div>' + actions + '</div>';
            }).join('') : '<div class="list-group-item text-center text-secondary py-5">No notifications here yet.</div>';
            // Keep "Sending..." up to date until it finishes.
            if (res.data.some(function (c) { return c.status === 'SENDING'; })) _refreshTimer = setTimeout(load, 4000);
        } catch (e) {
            $('campaign-list').innerHTML = '<div class="list-group-item text-center text-danger py-5">' + esc(e.message) + '</div>';
        }
    }

    function askToCancel(id) {
        $('confirm-title').textContent = 'Cancel this scheduled notification?';
        $('confirm-text').textContent = 'It will not be sent. You can create it again later.';
        $('btn-confirm').textContent = 'Cancel it';
        _confirmAction = async function () { await PushCampaigns.cancel(id); if (id === _editId) stopEdit(); showAlert('Scheduled notification cancelled.', 'success'); };
        bootstrap.Modal.getOrCreateInstance($('modal-confirm')).show();
    }

    function askToSendNow(id) {
        $('confirm-title').textContent = 'Send it now instead?';
        $('confirm-text').textContent = 'The scheduled notification goes out straight away. This cannot be undone.';
        $('btn-confirm').textContent = 'Send now';
        _confirmAction = async function () { await PushCampaigns.sendNow(id); if (id === _editId) stopEdit(); showAlert('Sending now. The results appear below in a moment.', 'success'); };
        bootstrap.Modal.getOrCreateInstance($('modal-confirm')).show();
    }

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        if (RBAC.can(P.send)) {
            $('compose-col').classList.remove('d-none');
            $('list-col').classList.replace('col-12', 'col-lg-7');
            ['f-title', 'f-body'].forEach(function (id) { $(id).addEventListener('input', updatePreview); });
            $('btn-image').addEventListener('click', function () { $('f-image').click(); });
            $('f-image').addEventListener('change', function () {
                var file = this.files && this.files[0];
                this.value = '';
                if (file) uploadImage(file);
            });
            $('btn-image-remove').addEventListener('click', function () { setImage(null); });
            $('f-open').addEventListener('change', updateOpen);
            $('f-product-search').addEventListener('input', searchProducts);
            $('product-results').addEventListener('click', function (e) {
                var b = e.target.closest('[data-pick]');
                if (b) chooseProduct(this._items[Number(b.dataset.pick)]);
            });
            $('product-chosen').addEventListener('click', function (e) {
                if (e.target.closest('#btn-product-change')) { chooseProduct(null); $('f-product-search').focus(); }
            });
            ['f-audience', 'f-platform'].forEach(function (id) { $(id).addEventListener('change', loadSize); });
            document.querySelectorAll('input[name="f-when"]').forEach(function (r) { r.addEventListener('change', updateWhen); });
            $('btn-send').addEventListener('click', askToSend);
            $('btn-test').addEventListener('click', sendTest);
            $('btn-stop-edit').addEventListener('click', stopEdit);
            var me = (Auth.getUser && Auth.getUser()) || {};
            if (me.email) $('t-to').value = me.email;
            updatePreview();
            loadSize();
        }
        $('btn-confirm').addEventListener('click', async function () {
            var btn = $('btn-confirm');
            btn.disabled = true;
            try {
                await _confirmAction();
                bootstrap.Modal.getOrCreateInstance($('modal-confirm')).hide();
                load();
            } catch (e) {
                bootstrap.Modal.getOrCreateInstance($('modal-confirm')).hide();
                showAlert(e.message, 'danger');
            } finally {
                btn.disabled = false;
            }
        });
        document.querySelectorAll('#status-tabs [data-status]').forEach(function (a) {
            a.addEventListener('click', function (e) {
                e.preventDefault();
                document.querySelectorAll('#status-tabs .nav-link').forEach(function (x) { x.classList.remove('active'); });
                a.classList.add('active');
                _status = a.dataset.status;
                _page = 1;
                load();
            });
        });
        $('campaign-list').addEventListener('click', function (e) {
            var ed = e.target.closest('[data-edit]');
            if (ed) return askToEdit(ed.dataset.edit);
            var c = e.target.closest('[data-cancel]');
            if (c) return askToCancel(c.dataset.cancel);
            var s = e.target.closest('[data-send-now]');
            if (s) return askToSendNow(s.dataset.sendNow);
            var o = e.target.closest('[data-opens]');
            if (o) { e.preventDefault(); showOpens(o.dataset.opens, o.dataset.title); }
        });
        $('opens-prev').addEventListener('click', function () { _opensPage--; loadOpens(); });
        $('opens-next').addEventListener('click', function () { _opensPage++; loadOpens(); });
        $('btn-prev').addEventListener('click', function () { if (_page > 1) { _page--; load(); } });
        $('btn-next').addEventListener('click', function () { if (_meta && _page < _meta.totalPages) { _page++; load(); } });
        load();
    });
})();
