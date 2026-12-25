/**
 * Email & SMS Broadcasts page (broadcasts.html).
 * Compose an email or SMS to customers or beauticians, send now or schedule,
 * and see past broadcasts with how many were sent and failed.
 * Requires: auth.js, rbac.js, api-utils/broadcasts.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var P = { read: 'broadcasts:read', send: 'broadcasts:send' };
    var AUDIENCE = {
        ALL_CUSTOMERS: 'All customers',
        CUSTOMERS: 'Customers with an account',
        SALON_CUSTOMERS: 'Salon customers without an account',
        BEAUTICIANS: 'Beauticians',
    };
    var CHANNEL = { EMAIL: 'Email', SMS: 'SMS' };
    var STATUS = {
        SCHEDULED: { label: 'Scheduled', cls: 'bg-blue-lt' },
        SENDING: { label: 'Sending...', cls: 'bg-yellow-lt' },
        SENT: { label: 'Sent', cls: 'bg-green-lt' },
        CANCELLED: { label: 'Cancelled', cls: 'bg-secondary-lt' },
        FAILED: { label: 'Failed', cls: 'bg-red-lt' },
    };
    var SMS_MAX = 612; // 4 texts

    var _status = '';
    var _channelFilter = '';
    var _page = 1;
    var _meta = null;
    var _pending = null;
    var _confirmAction = null;
    var _editId = null;       // the scheduled one being edited, or null for a new one
    var _refreshTimer = null;
    var _sizeTimer = null;
    var _size = null;

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function fmt(v) { return v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'; }
    function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
    function people(n) { return plural(n, 'person').replace('persons', 'people'); }
    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + type + ' alert-dismissible" role="alert">' + esc(msg) +
            '<a class="btn-close" data-bs-dismiss="alert" aria-label="close"></a></div>';
        if (type === 'success') setTimeout(function () { $('page-alert').innerHTML = ''; }, 6000);
    }
    function when() { return document.querySelector('input[name="f-when"]:checked').value; }
    function channel() { return document.querySelector('input[name="f-channel"]:checked').value; }

    /** Characters outside the basic SMS alphabet (e.g. the naira sign, emoji) make each text much shorter. */
    function smsParts(text) {
        var unicode = /[^\n\r\x20-\x7E£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ¡ÄÖÑÜ§¿äöñüà€]/.test(text);
        var single = unicode ? 70 : 160, multi = unicode ? 67 : 153;
        var n = text.length;
        return { unicode: unicode, parts: n === 0 ? 0 : n <= single ? 1 : Math.ceil(n / multi) };
    }

    // ── Compose ─────────────────────────────────────────────────────────

    var _files = null; // DocFiles picker (email only)
    var EMAIL_FILES_MAX = 10 * 1024 * 1024;

    /** The message for the chosen channel: rich text for email, plain text for SMS. */
    function messageBody() {
        return channel() === 'SMS' ? $('f-body').value : $('f-email-body').value;
    }

    function updateCounts() {
        var isSms = channel() === 'SMS';
        $('f-body').classList.toggle('d-none', !isSms);
        $('f-email-body-wrap').classList.toggle('d-none', isSms);
        var body = $('f-body').value;
        $('subject-wrap').classList.toggle('d-none', isSms);
        $('files-wrap').classList.toggle('d-none', isSms);
        $('subject-count').textContent = $('f-subject').value.length + '/150';
        if (isSms) {
            var s = smsParts(body);
            $('body-count').textContent = body.length + '/' + SMS_MAX + (s.parts ? ' · ' + plural(s.parts, 'text') + ' per person' : '');
            $('body-hint').innerHTML = 'Each person is charged as ' + (s.parts || 1) + ' text' + (s.parts > 1 ? 's' : '') + '. ' +
                (s.unicode ? '<span class="text-warning">Special characters (like ₦ or emoji) make each text shorter; write NGN instead of ₦.</span> ' : '') +
                'Write <code>{{firstName}}</code> to use each person\'s first name.';
        } else {
            $('body-count').textContent = '';
            $('body-hint').innerHTML = 'Use the toolbar for headings, bold, lists and links. Insert First name to use each person\'s first name. ' +
                'The email uses the HairLux design and ends with an unsubscribe link.';
        }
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

    function loadSize() {
        clearTimeout(_sizeTimer);
        $('audience-size').textContent = 'Counting...';
        _sizeTimer = setTimeout(async function () {
            try {
                var s = await Broadcasts.audience(channel(), $('f-audience').value);
                _size = s;
                $('audience-size').innerHTML = s.people
                    ? 'Reaches <strong>' + people(s.people) + '</strong> right now' + (s.channel === 'SMS' ? ' (people who agreed to marketing texts).' : ' (after unsubscribes).')
                    : '<span class="text-warning">' + (s.channel === 'SMS' ? 'Nobody in this group has agreed to marketing texts yet.' : 'Nobody in this group can get marketing emails.') + '</span>';
            } catch (e) {
                $('audience-size').textContent = e.message;
            }
        }, 150);
    }

    function readForm(forTest) {
        var payload = { channel: channel(), audience: $('f-audience').value, body: messageBody().trim() };
        if (payload.channel === 'EMAIL') {
            payload.subject = $('f-subject').value.trim();
            if (!payload.subject) throw new Error('Give the email a subject.');
            if (_files && !forTest) {
                if (_files.busy()) throw new Error('Wait for the files to finish uploading.');
                if (_files.failedCount()) throw new Error('Retry or remove the files that did not upload.');
                var total = _files.docs().reduce(function (n, d) { return n + (d.sizeBytes || 0); }, 0);
                if (total > EMAIL_FILES_MAX) throw new Error('The files come to ' + DocFiles.size(total) + '. Everything attached to one email must come to at most 10 MB.');
                if (_files.newIds().length) payload.documentIds = _files.newIds();
                if (_editId && _files.removedIds().length) payload.removeDocumentIds = _files.removedIds();
            }
        }
        if (!payload.body) throw new Error('Write the message.');
        if (payload.channel === 'SMS' && payload.body.length > SMS_MAX) throw new Error('An SMS can be at most ' + SMS_MAX + ' characters (4 texts).');
        if (when() === 'later' && !forTest) {
            if (!$('f-at').value) throw new Error('Choose when to send it.');
            var at = new Date($('f-at').value);
            if (isNaN(at.getTime())) throw new Error('Choose a valid date and time.');
            if (at.getTime() < Date.now() + 60000) throw new Error('Choose a time at least a minute from now, or send it now.');
            payload.scheduledFor = at.toISOString();
        }
        return payload;
    }

    // ── Send test: the unsent message to one address only ──────────────
    // The address is kept per channel (email / phone), starting with the admin's own.
    var _testTo = { EMAIL: '', SMS: '' };
    function updateTestField() {
        var ch = channel();
        var me = (Auth.getUser && Auth.getUser()) || {};
        if (!_testTo.EMAIL) _testTo.EMAIL = me.email || '';
        if (!_testTo.SMS) _testTo.SMS = me.phone || me.phoneNumber || '';
        $('t-to').value = _testTo[ch];
        $('t-to').type = ch === 'EMAIL' ? 'email' : 'tel';
        $('t-to').placeholder = ch === 'EMAIL' ? 'you@example.com' : '08012345678';
        $('t-hint').textContent = ch === 'EMAIL'
            ? 'Only this address gets it, with [Test] in the subject. Nothing is saved, and files are not attached to a test.'
            : 'Only this number gets it. Nothing is saved. A test SMS is charged like any other text.';
        $('t-result').hidden = true;
    }
    async function sendTest() {
        var out = $('t-result');
        out.hidden = true;
        var payload;
        try {
            var f = readForm(true);
            payload = { channel: f.channel, subject: f.subject, body: f.body, to: $('t-to').value.trim() };
            if (!payload.to) throw new Error(f.channel === 'EMAIL' ? 'Enter the email address to send the test to.' : 'Enter the phone number to send the test to.');
        } catch (e) {
            out.className = 'small mt-1 text-danger'; out.textContent = e.message; out.hidden = false;
            return;
        }
        var btn = $('btn-test');
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Sending';
        try {
            var r = await Broadcasts.sendTest(payload);
            out.className = 'small mt-1 text-success';
            out.textContent = (payload.channel === 'EMAIL' ? 'Test email on its way to ' : 'Test SMS sent to ') + r.to + '.';
        } catch (e) {
            out.className = 'small mt-1 text-danger';
            out.textContent = e.message || 'The test could not be sent.';
        } finally {
            out.hidden = false;
            btn.disabled = false;
            btn.textContent = 'Send test';
        }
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
        var reach = _size && _size.channel === _pending.channel && _size.audience === _pending.audience ? ', about ' + people(_size.people) : '';
        var attached = _pending.channel === 'EMAIL' && _files ? _files.docs().length : 0;
        if (attached) reach += ', with ' + plural(attached, 'file') + ' attached';
        var cost = '';
        if (_pending.channel === 'SMS' && _size && _size.channel === 'SMS' && _size.audience === _pending.audience) {
            var parts = smsParts(_pending.body).parts;
            cost = '<p class="mb-0 mt-2 text-secondary small">About ' + (parts * _size.people).toLocaleString() + ' texts in total (' + plural(parts, 'text') + ' per person).</p>';
        }
        $('confirm-title').textContent = (_pending.scheduledFor ? 'Schedule this ' : 'Send this ') + (_pending.channel === 'SMS' ? 'SMS' : 'email') + (_pending.scheduledFor ? '?' : ' now?');
        $('confirm-text').innerHTML =
            (_pending.subject ? '<p class="mb-1"><strong>' + esc(_pending.subject) + '</strong></p>' : '') +
            // Email is rich text: show it formatted, not as raw tags. SMS is plain text.
            (_pending.channel === 'EMAIL' && window.RichTextEditor
                ? '<div class="border rounded p-2 mb-2 broadcast-preview" style="max-height:260px;overflow:auto">' + RichTextEditor.toSafeHtml(_pending.body) + '</div>'
                : '<div class="text-secondary border rounded p-2 mb-2" style="white-space:pre-wrap;max-height:220px;overflow:auto">' + esc(_pending.body) + '</div>') +
            '<p class="mb-0">To ' + esc(AUDIENCE[_pending.audience]) + esc(reach) + (_pending.scheduledFor ? ', on <strong>' + esc(fmt(_pending.scheduledFor)) + '</strong>' : ', <strong>now</strong>') + '.' +
            (_pending.scheduledFor ? '' : ' This cannot be undone.') + '</p>' + cost;
        if (_editId) $('confirm-title').textContent = _pending.scheduledFor ? 'Save these changes?' : 'Save the changes and send it now?';
        $('btn-confirm').textContent = _pending.scheduledFor ? (_editId ? 'Save' : 'Schedule') : 'Send';
        _confirmAction = sendPending;
        bootstrap.Modal.getOrCreateInstance($('modal-confirm')).show();
    }

    async function sendPending() {
        var editing = _editId;
        var r = editing ? await Broadcasts.update(editing, _pending).catch(function (e) { load(); throw e; }) : await Broadcasts.create(_pending);
        if (editing) stopEdit(); else clearForm();
        showAlert(r.status === 'SCHEDULED' ? (editing ? 'Changes saved. It goes out ' : 'Scheduled for ') + fmt(r.scheduledFor) + '.' : 'Sending now. The results appear below as it goes.', 'success');
    }

    function setChannel(ch) {
        var r = document.querySelector('input[name="f-channel"][value="' + ch + '"]');
        r.checked = true;
        r.dispatchEvent(new Event('change'));
    }

    function clearForm() {
        ['f-subject', 'f-body', 'f-email-body'].forEach(function (id) { $(id).value = ''; });
        if (_files) _files.reset([]);
        updateCounts();
    }

    function hasDraft() {
        return !!(_editId || $('f-subject').value.trim() || $('f-body').value.trim() || RichTextEditor.toText($('f-email-body').value).trim() || (_files && _files.docs().length));
    }

    async function fillForm(b) {
        setChannel(b.channel);
        $('f-audience').value = b.audience;
        $('f-subject').value = b.subject || '';
        $(b.channel === 'SMS' ? 'f-body' : 'f-email-body').value = b.body;
        if (_files) _files.reset(b.documents || []);
        updateCounts();
    }

    // ── Edit a scheduled one: the same form, filled in ─────────────────

    function setEditing(id) {
        _editId = id;
        $('compose-title').textContent = id ? 'Edit scheduled broadcast' : 'New broadcast';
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
        $('f-audience').selectedIndex = 0; // not the edited one's audience
        setChannel('EMAIL');
        setWhen(null);
        setEditing(null);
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
        var c = await Broadcasts.get(id);
        if (c.status !== 'SCHEDULED') throw new Error('This broadcast has already gone out or was cancelled, so it can no longer be edited.');
        clearForm();
        await fillForm(c);
        setWhen(c.scheduledFor);
        setEditing(id);
        loadSize();
        $('compose-col').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ── History ─────────────────────────────────────────────────────────

    function results(b) {
        var unit = b.channel === 'SMS' ? 'text' : 'email';
        if (b.status === 'SENT') {
            if (!b.recipients) return '<span class="text-warning">' + esc(b.error || 'Nobody to send to') + '</span>';
            return plural(b.sent, unit) + ' sent to ' + people(b.recipients) +
                (b.failed ? ' <span class="text-danger">(' + b.failed + ' not sent)</span>' : '');
        }
        if (b.status === 'SENDING') {
            return 'Sending... ' + (b.recipients ? (b.sent + b.failed) + ' of ' + b.recipients + ' done' : '');
        }
        if (b.status === 'FAILED') return '<span class="text-danger">' + esc(b.error || 'Failed') + '</span>' +
            (b.sent ? ' · ' + plural(b.sent, unit) + ' had gone out' : '');
        if (b.status === 'CANCELLED') return 'Cancelled' + (b.cancelledBy ? ' by ' + esc(b.cancelledBy) : '') + ' ' + esc(fmt(b.cancelledAt));
        if (b.status === 'SCHEDULED') return 'Goes out ' + esc(fmt(b.scheduledFor));
        return '';
    }

    async function load() {
        clearTimeout(_refreshTimer);
        try {
            var res = await Broadcasts.list({ status: _status || undefined, channel: _channelFilter || undefined, page: _page });
            _meta = res.meta;
            $('scheduled-count').textContent = _meta.scheduled || '';
            $('page-label').textContent = _meta.total ? plural(_meta.total, 'broadcast') + (_meta.totalPages > 1 ? ' · page ' + _meta.page + ' of ' + _meta.totalPages : '') : '';
            $('btn-prev').disabled = _meta.page <= 1;
            $('btn-next').disabled = _meta.page >= _meta.totalPages;
            var canSend = RBAC.can(P.send);
            $('broadcast-list').innerHTML = res.data.length ? res.data.map(function (b) {
                var st = STATUS[b.status] || { label: b.status, cls: 'bg-secondary-lt' };
                var actions = b.status === 'SCHEDULED' && canSend
                    ? '<div class="btn-list mt-2"><button class="btn btn-sm btn-primary" data-edit="' + esc(b.id) + '">Edit</button>' +
                      '<button class="btn btn-sm btn-outline-primary" data-send-now="' + esc(b.id) + '">Send now</button>' +
                      '<button class="btn btn-sm btn-outline-danger" data-cancel="' + esc(b.id) + '">Cancel</button></div>'
                    : '';
                return '<div class="list-group-item">' +
                    '<div class="d-flex justify-content-between gap-2"><div style="min-width:0">' +
                    '<span class="badge ' + (b.channel === 'SMS' ? 'bg-purple-lt' : 'bg-azure-lt') + ' me-1">' + esc(CHANNEL[b.channel] || b.channel) + '</span>' +
                    '<span class="fw-semibold">' + esc(b.subject || b.body.slice(0, 60) + (b.body.length > 60 ? '...' : '')) + '</span>' +
                    '<div class="text-secondary small text-truncate">' + esc(window.RichTextEditor ? RichTextEditor.toText(b.body) : b.body) + '</div>' +
                    ((b.documents || []).length ? '<div class="small text-secondary">Attached: ' + b.documents.map(function (d) { return esc(d.fileName); }).join(', ') + '</div>' : '') +
                    '</div>' +
                    '<span class="badge ' + st.cls + ' align-self-start">' + esc(st.label) + '</span></div>' +
                    '<div class="small mt-1">' + esc(AUDIENCE[b.audience] || b.audience) + ' · ' + results(b) + '</div>' +
                    '<div class="small text-secondary mt-1">' + (b.status === 'SCHEDULED' ? 'Scheduled' : 'Created') + ' by ' + esc(b.createdBy || 'an admin') + ' · ' + esc(fmt(b.createdAt)) +
                    (b.sentAt ? ' · finished ' + esc(fmt(b.sentAt)) : '') + '</div>' + actions + '</div>';
            }).join('') : '<div class="list-group-item text-center text-secondary py-5">No broadcasts here yet.</div>';
            if (res.data.some(function (b) { return b.status === 'SENDING'; })) _refreshTimer = setTimeout(load, 4000);
        } catch (e) {
            $('broadcast-list').innerHTML = '<div class="list-group-item text-center text-danger py-5">' + esc(e.message) + '</div>';
        }
    }

    function askToCancel(id) {
        $('confirm-title').textContent = 'Cancel this scheduled broadcast?';
        $('confirm-text').textContent = 'It will not be sent. You can create it again later.';
        $('btn-confirm').textContent = 'Cancel it';
        _confirmAction = async function () { await Broadcasts.cancel(id); if (id === _editId) stopEdit(); showAlert('Scheduled broadcast cancelled.', 'success'); };
        bootstrap.Modal.getOrCreateInstance($('modal-confirm')).show();
    }

    function askToSendNow(id) {
        $('confirm-title').textContent = 'Send it now instead?';
        $('confirm-text').textContent = 'The scheduled broadcast goes out straight away. This cannot be undone.';
        $('btn-confirm').textContent = 'Send now';
        _confirmAction = async function () { await Broadcasts.sendNow(id); if (id === _editId) stopEdit(); showAlert('Sending now. The results appear below as it goes.', 'success'); };
        bootstrap.Modal.getOrCreateInstance($('modal-confirm')).show();
    }

    document.addEventListener('DOMContentLoaded', function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        if (RBAC.can(P.send)) {
            $('compose-col').classList.remove('d-none');
            $('list-col').classList.replace('col-12', 'col-lg-7');
            ['f-subject', 'f-body'].forEach(function (id) { $(id).addEventListener('input', updateCounts); });
            document.querySelectorAll('input[name="f-channel"]').forEach(function (r) { r.addEventListener('change', function () { updateCounts(); loadSize(); }); });
            $('f-audience').addEventListener('change', loadSize);
            document.querySelectorAll('input[name="f-when"]').forEach(function (r) { r.addEventListener('change', updateWhen); });
            $('btn-send').addEventListener('click', askToSend);
            $('btn-test').addEventListener('click', sendTest);
            $('btn-stop-edit').addEventListener('click', stopEdit);
            $('t-to').addEventListener('input', function () { _testTo[channel()] = this.value; });
            document.querySelectorAll('input[name="f-channel"]').forEach(function (r) { r.addEventListener('change', updateTestField); });
            updateTestField();
            RichTextEditor.attach('f-email-body', { minHeight: 200 });
            FieldButtons.attach('f-fields', [{ key: 'firstName', label: 'First name' }], ['f-email-body', 'f-body', 'f-subject']);
            _files = DocFiles.picker($('f-files'), {
                uploadPath: '/admin/documents/uploads',
                onRemove: function (doc) { return Auth.fetch('/admin/documents/uploads/' + doc.id, { method: 'DELETE' }); },
            });
            updateCounts();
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
        $('filter-channel').addEventListener('change', function () { _channelFilter = this.value; _page = 1; load(); });
        $('broadcast-list').addEventListener('click', function (e) {
            var ed = e.target.closest('[data-edit]');
            if (ed) return askToEdit(ed.dataset.edit);
            var c = e.target.closest('[data-cancel]');
            if (c) return askToCancel(c.dataset.cancel);
            var s = e.target.closest('[data-send-now]');
            if (s) askToSendNow(s.dataset.sendNow);
        });
        $('btn-prev').addEventListener('click', function () { if (_page > 1) { _page--; load(); } });
        $('btn-next').addEventListener('click', function () { if (_meta && _page < _meta.totalPages) { _page++; load(); } });
        load();
    });
})();
