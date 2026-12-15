/**
 * Prize Wheel page (roulette.html): access codes, winners, prizes and
 * settings for the customer-app spin-to-win wheel.
 * Requires: auth.js, rbac.js, roulette.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var P = { read: 'roulette:read', manage: 'roulette:manage', fulfil: 'roulette:fulfil' };
    var STATUS = {
        UNUSED: ['Not used yet', 'bg-secondary-lt'], IN_PLAY: ['Spinning', 'bg-blue-lt'], WON: ['Won', 'bg-green-lt'],
        EXPIRED: ['Expired', 'bg-orange-lt'], REVOKED: ['Revoked', 'bg-red-lt'],
    };
    var _tab = 'codes', _page = 1, _meta = null, _rows = [], _prizes = [], _settings = null, _editing = null, _timer = null;

    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function dt(v) { return v ? new Date(v).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'; }
    function badge(s) { var x = STATUS[s] || [s, 'bg-secondary-lt']; return '<span class="badge ' + x[1] + '">' + esc(x[0]) + '</span>'; }
    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + (type || 'danger') + ' alert-dismissible">' + esc(msg) + '<a class="btn-close" data-bs-dismiss="alert"></a></div>';
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function err(id, msg) { $(id).textContent = msg || ''; $(id).hidden = !msg; }
    function modal(id) { return bootstrap.Modal.getOrCreateInstance($(id)); }

    // ── Summary ──────────────────────────────────────────────────────────
    async function loadSummary() {
        var s = await Roulette.summary();
        var c = s.codes || {};
        var kpi = function (label, value, sub) { return '<div class="col-6 col-lg-3"><div class="card card-sm"><div class="card-body"><div class="subheader">' + label + '</div><div class="h2 mb-0">' + value + '</div>' + (sub ? '<div class="small text-secondary">' + sub + '</div>' : '') + '</div></div></div>'; };
        $('kpis').innerHTML = kpi('Codes not used yet', c.UNUSED || 0) + kpi('Spinning now', c.IN_PLAY || 0) +
            kpi('Prizes won', c.WON || 0, s.toCollect + ' still to collect') + kpi('Players', s.players, s.spins + ' spins in total');
        $('to-collect').textContent = s.toCollect || '';
    }

    function renderWheelState() {
        $('wheel-state').className = 'badge text-white ' + (_settings && _settings.isEnabled ? 'bg-green' : 'bg-secondary');
        $('wheel-state').textContent = _settings && _settings.isEnabled ? 'Wheel is ON in the app' : 'Wheel is OFF';
    }

    // ── Codes and winners ────────────────────────────────────────────────
    function filters() {
        return {
            status: _tab === 'winners' ? 'WON' : $('f-status').value || undefined,
            fulfilment: _tab === 'winners' ? $('f-fulfilment').value || undefined : undefined,
            prizeId: $('f-prize').value || undefined, batchLabel: $('f-batch').value || undefined,
            search: $('f-search').value.trim() || undefined,
        };
    }

    async function loadList() {
        var body = $('list-body');
        body.innerHTML = '<tr><td class="text-center text-secondary py-5">Loading...</td></tr>';
        var winners = _tab === 'winners';
        $('list-head').innerHTML = winners
            ? '<tr><th>Code</th><th>Prize</th><th>Customer</th><th>Won</th><th>Spins</th><th>Collected</th><th></th></tr>'
            : '<tr><th>Code</th><th>Status</th><th>Prize</th><th>Wins on spin</th><th>Customer</th><th>Batch</th><th>Expires</th><th></th></tr>';
        try {
            var res = await Roulette.codes(Object.assign(filters(), { page: _page, limit: 50 }));
            _rows = res.data; _meta = res.meta;
            $('page-label').textContent = res.meta.total + ' code' + (res.meta.total === 1 ? '' : 's') + (res.meta.totalPages > 1 ? ' · page ' + res.meta.page + ' of ' + res.meta.totalPages : '');
            $('btn-prev').disabled = res.meta.page <= 1;
            $('btn-next').disabled = res.meta.page >= res.meta.totalPages;
            var who = function (r) { return r.customer ? esc(r.customer.name) + '<div class="small text-secondary">' + esc(r.customer.email || '') + (r.customer.phone ? ' · ' + esc(r.customer.phone) : '') + '</div>' : '<span class="text-secondary">-</span>'; };
            var open = function (r) { return '<button class="btn btn-sm" data-open="' + esc(r.id) + '">Details</button>'; };
            body.innerHTML = _rows.length ? _rows.map(function (r) {
                if (winners) {
                    var collected = r.fulfilment === 'FULFILLED'
                        ? '<span class="badge bg-green-lt">Collected</span><div class="small text-secondary">' + dt(r.fulfilledAt) + (r.fulfilmentNote ? ' · ' + esc(r.fulfilmentNote) : '') + '</div>'
                        : (can(P.fulfil) ? '<button class="btn btn-sm btn-success" data-fulfil="' + esc(r.id) + '">Mark collected</button>' : '<span class="badge bg-orange-lt">To collect</span>');
                    return '<tr><td class="font-monospace">' + esc(r.code) + '</td><td>' + esc(r.prize.name) + '</td><td>' + who(r) + '</td><td>' + dt(r.wonAt) + '</td><td>' + r.attemptsUsed + '</td><td>' + collected + '</td><td class="text-end">' + open(r) + '</td></tr>';
                }
                var spins = r.attemptsRange.min === r.attemptsRange.max ? r.attemptsRange.min : r.attemptsRange.min + '–' + r.attemptsRange.max;
                return '<tr><td class="font-monospace user-select-all">' + esc(r.code) + '</td><td>' + badge(r.status) + '</td><td>' + esc(r.prize.name) + '</td>' +
                    '<td>' + spins + (r.status === 'IN_PLAY' ? '<div class="small text-secondary">' + r.attemptsUsed + ' spun</div>' : '') + '</td>' +
                    '<td>' + who(r) + '</td><td class="small">' + esc(r.batchLabel || '') + '</td><td class="small">' + (r.expiresAt ? dt(r.expiresAt) : 'Never') + '</td><td class="text-end">' + open(r) + '</td></tr>';
            }).join('') : '<tr><td colspan="8" class="text-center text-secondary py-5">No codes here.</td></tr>';
        } catch (e) {
            body.innerHTML = '<tr><td colspan="8" class="text-center text-danger py-5">' + esc(e.message) + '</td></tr>';
        }
    }

    async function exportCsv() {
        var btn = $('btn-export'); btn.disabled = true;
        try {
            var all = [], page = 1, res;
            do { res = await Roulette.codes(Object.assign(filters(), { page: page, limit: 1000 })); all = all.concat(res.data); page++; } while (page <= res.meta.totalPages && page <= 20);
            var cell = function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
            var lines = [['Code', 'Status', 'Prize', 'Win from spin', 'to spin', 'Batch', 'Expires', 'Customer', 'Email', 'Phone', 'Won at', 'Collected'].join(',')];
            all.forEach(function (r) {
                lines.push([r.code, (STATUS[r.status] || [r.status])[0], r.prize.name, r.attemptsRange.min, r.attemptsRange.max, r.batchLabel, r.expiresAt, r.customer && r.customer.name, r.customer && r.customer.email, r.customer && r.customer.phone, r.wonAt, r.fulfilment === 'FULFILLED' ? 'Yes' : r.fulfilment === 'PENDING' ? 'No' : ''].map(cell).join(','));
            });
            var a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
            a.download = 'prize-wheel-codes-' + new Date().toISOString().slice(0, 10) + '.csv';
            a.click();
        } catch (e) { showAlert(e.message); } finally { btn.disabled = false; }
    }

    async function openCode(id) {
        try {
            var c = await Roulette.code(id);
            $('c-title').textContent = 'Code ' + c.code;
            var rows = [
                ['Status', badge(c.status)], ['Prize', esc(c.prize.name)],
                ['Wins on', 'spin ' + c.attemptsRange.min + ' to ' + c.attemptsRange.max + (c.winningAttempt ? ' (this one: spin ' + c.winningAttempt + ')' : ' (picked when entered, kept secret)')],
                ['Customer', c.customer ? esc(c.customer.name) + ' · ' + esc(c.customer.email || '') + (c.customer.phone ? ' · ' + esc(c.customer.phone) : '') : '-'],
                ['Entered', dt(c.redeemedAt)], ['Won', dt(c.wonAt)], ['Expires', c.expiresAt ? dt(c.expiresAt) : 'Never'], ['Batch', esc(c.batchLabel || '-')],
            ];
            if (c.revokedAt) rows.push(['Revoked', dt(c.revokedAt) + (c.revokedReason ? ' · ' + esc(c.revokedReason) : '')]);
            if (c.fulfilment) rows.push(['Prize', c.fulfilment === 'FULFILLED' ? 'Collected ' + dt(c.fulfilledAt) + (c.fulfilmentNote ? ' · ' + esc(c.fulfilmentNote) : '') : 'Not collected yet']);
            $('c-body').innerHTML = '<table class="table table-sm"><tbody>' + rows.map(function (x) { return '<tr><td class="text-secondary" style="width:30%">' + x[0] + '</td><td>' + x[1] + '</td></tr>'; }).join('') + '</tbody></table>' +
                '<div class="fw-semibold mb-1">Spins</div>' + (c.spins.length ? '<div class="small">' + c.spins.map(function (s) { return 'Spin ' + s.attempt + ': ' + (s.isWin ? '<strong class="text-green">won</strong>' : 'no win') + ' · ' + dt(s.at); }).join('<br>') + '</div>' : '<div class="small text-secondary">No spins yet.</div>');
            var foot = '<button class="btn btn-link link-secondary me-auto" data-bs-dismiss="modal">Close</button>';
            if (can(P.manage) && (c.status === 'UNUSED' || c.status === 'IN_PLAY')) foot += '<button class="btn btn-outline-danger" data-revoke="' + esc(c.id) + '">Revoke code</button>';
            if (can(P.fulfil) && c.status === 'WON' && c.fulfilment === 'PENDING') foot += '<button class="btn btn-success" data-fulfil="' + esc(c.id) + '">Mark collected</button>';
            $('c-footer').innerHTML = foot;
            modal('modal-code').show();
        } catch (e) { showAlert(e.message); }
    }

    // ── Prizes ───────────────────────────────────────────────────────────
    async function loadPrizes() {
        _prizes = await Roulette.prizes();
        var opts = _prizes.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + (p.isActive ? '' : ' (off)') + '</option>'; }).join('');
        var keep = $('f-prize').value;
        $('f-prize').innerHTML = '<option value="">Any prize</option>' + opts;
        $('f-prize').value = keep;
        $('prize-body').innerHTML = _prizes.length ? _prizes.map(function (p) {
            return '<tr><td><div class="d-flex align-items-center">' +
                (p.imageUrl ? '<span class="avatar me-2" style="background-image:url(\'' + esc(p.imageUrl) + '\')"></span>' : '<span class="avatar me-2" style="background:' + esc(p.color || '#adb5bd') + '"></span>') +
                '<div>' + esc(p.name) + (p.isActive ? '' : ' <span class="badge bg-secondary-lt">off</span>') + (p.description ? '<div class="small text-secondary">' + esc(p.description) + '</div>' : '') + '</div></div></td>' +
                '<td class="text-end">' + p.quantity + '</td><td class="text-end">' + p.won + '</td><td class="text-end">' + (p.codesWaiting + p.codesInPlay) + '</td>' +
                '<td class="text-end ' + (p.available ? '' : 'text-danger') + '">' + p.available + '</td>' +
                '<td class="text-end">' + (can(P.manage) ? '<button class="btn btn-sm" data-edit-prize="' + esc(p.id) + '">Edit</button>' : '') + '</td></tr>';
        }).join('') : '<tr><td colspan="6" class="text-center text-secondary py-5">No prizes yet. Add the items customers can win.</td></tr>';
    }

    function openPrize(id) {
        _editing = _prizes.find(function (p) { return p.id === id; }) || null;
        var p = _editing || { name: '', description: '', quantity: '', color: '#e91e63', imageUrl: '', sortOrder: 0, isActive: true };
        $('p-title').textContent = _editing ? 'Edit prize' : 'Add prize';
        $('p-name').value = p.name; $('p-description').value = p.description || ''; $('p-quantity').value = p.quantity;
        $('p-color').value = p.color || '#e91e63'; $('p-imageUrl').value = p.imageUrl || ''; $('p-sortOrder').value = p.sortOrder || 0; $('p-isActive').checked = !!p.isActive;
        $('p-file').value = '';
        $('p-image-preview').innerHTML = p.imageUrl ? '<img src="' + esc(p.imageUrl) + '" style="max-height:80px" class="rounded"> <a href="#" id="p-remove-image" class="small ms-2">Remove</a>' : '';
        $('btn-delete-prize').hidden = !_editing;
        err('p-error');
        modal('modal-prize').show();
    }

    // ── Settings ─────────────────────────────────────────────────────────
    async function loadSettings() {
        _settings = await Roulette.settings();
        ['defaultMinAttempts', 'defaultMaxAttempts', 'tryAgainLabel', 'claimInstructions'].forEach(function (k) { $('s-' + k).value = _settings[k]; });
        $('s-defaultValidityDays').value = _settings.defaultValidityDays == null ? '' : _settings.defaultValidityDays;
        $('s-termsText').value = _settings.termsText || '';
        $('s-isEnabled').checked = !!_settings.isEnabled;
        renderWheelState();
    }

    function setTab(tab) {
        _tab = tab; _page = 1;
        document.querySelectorAll('#tabs .nav-link').forEach(function (n) { n.classList.toggle('active', n.dataset.tab === tab); });
        $('pane-list').hidden = tab !== 'codes' && tab !== 'winners';
        $('pane-prizes').hidden = tab !== 'prizes';
        $('pane-settings').hidden = tab !== 'settings';
        $('f-status-wrap').hidden = tab === 'winners';
        $('f-fulfil-wrap').hidden = tab !== 'winners';
        if (tab === 'codes' || tab === 'winners') loadList();
        if (tab === 'prizes') loadPrizes().catch(function (e) { showAlert(e.message); });
    }

    // ── Events ───────────────────────────────────────────────────────────
    document.addEventListener('click', async function (e) {
        var t = e.target.closest('[data-tab],[data-open],[data-fulfil],[data-revoke],[data-edit-prize],#p-remove-image');
        if (!t) return;
        e.preventDefault();
        if (t.dataset.tab) return setTab(t.dataset.tab);
        if (t.dataset.open) return openCode(t.dataset.open);
        if (t.dataset.editPrize) return openPrize(t.dataset.editPrize);
        if (t.id === 'p-remove-image') { $('p-imageUrl').value = ''; $('p-image-preview').innerHTML = ''; return; }
        if (t.dataset.fulfil) {
            var note = prompt('Prize handed over. Add a note (optional), e.g. which branch:');
            if (note === null) return;
            try { await Roulette.fulfil(t.dataset.fulfil, note.trim() || undefined); modal('modal-code').hide(); showAlert('Prize marked as collected.', 'success'); loadList(); loadSummary(); } catch (x) { showAlert(x.message); }
            return;
        }
        if (t.dataset.revoke) {
            var reason = prompt('Revoke this code? It stops working at once and its prize goes back into stock. Reason (optional):');
            if (reason === null) return;
            try { await Roulette.revoke(t.dataset.revoke, reason.trim() || undefined); modal('modal-code').hide(); showAlert('Code revoked.', 'success'); loadList(); loadSummary(); } catch (x) { showAlert(x.message); }
        }
    });

    $('btn-generate').addEventListener('click', async function () {
        try { if (!_prizes.length) await loadPrizes(); } catch (e) { return showAlert(e.message); }
        var active = _prizes.filter(function (p) { return p.isActive; });
        if (!active.length) return showAlert('Add a prize first (Prizes tab).', 'warning');
        $('g-prize').innerHTML = active.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' · ' + p.available + ' left</option>'; }).join('');
        $('g-min').value = _settings ? _settings.defaultMinAttempts : 3;
        $('g-max').value = _settings ? _settings.defaultMaxAttempts : 6;
        $('g-expires').value = '';
        $('g-expires').placeholder = '';
        $('g-never').checked = !!(_settings && _settings.defaultValidityDays == null);
        $('g-result').hidden = true; $('g-result').innerHTML = '';
        $('btn-do-generate').hidden = false;
        err('g-error');
        modal('modal-generate').show();
    });

    $('btn-do-generate').addEventListener('click', async function () {
        var btn = this; err('g-error');
        var min = Number($('g-min').value), max = Number($('g-max').value);
        if (min > max) return err('g-error', 'The first spin number cannot be more than the last.');
        btn.disabled = true;
        try {
            var r = await Roulette.generate({
                prizeId: $('g-prize').value, count: Number($('g-count').value), minAttempts: min, maxAttempts: max,
                batchLabel: $('g-batch').value.trim() || undefined, neverExpires: $('g-never').checked || undefined,
                expiresAt: !$('g-never').checked && $('g-expires').value ? new Date($('g-expires').value).toISOString() : undefined,
            });
            var text = r.codes.join('\n');
            $('g-result').innerHTML = '<div class="alert alert-success mb-2">' + r.count + ' codes made. Wins on spin ' + r.attemptsRange.min + ' to ' + r.attemptsRange.max + (r.expiresAt ? ', valid until ' + dt(r.expiresAt) : ', never expire') + '.</div>' +
                '<textarea class="form-control font-monospace" rows="8" readonly id="g-codes">' + esc(text) + '</textarea>' +
                '<div class="mt-2"><button class="btn btn-sm" id="g-copy">Copy all</button></div>';
            $('g-result').hidden = false;
            btn.hidden = true;
            $('g-copy').addEventListener('click', function () { navigator.clipboard.writeText(text); this.textContent = 'Copied'; });
            loadSummary(); loadPrizes(); loadBatches(); if (_tab === 'codes') loadList();
        } catch (e) { err('g-error', e.message); } finally { btn.disabled = false; }
    });

    $('btn-add-prize').addEventListener('click', function () { openPrize(null); });
    $('p-file').addEventListener('change', async function () {
        var f = this.files[0]; if (!f) return;
        err('p-error');
        $('p-image-preview').innerHTML = '<span class="text-secondary small">Uploading...</span>';
        try { var up = await Roulette.uploadImage(f); $('p-imageUrl').value = up.url; $('p-image-preview').innerHTML = '<img src="' + esc(up.url) + '" style="max-height:80px" class="rounded"> <a href="#" id="p-remove-image" class="small ms-2">Remove</a>'; }
        catch (e) { $('p-image-preview').innerHTML = ''; err('p-error', e.message); }
    });
    $('btn-save-prize').addEventListener('click', async function () {
        var btn = this; err('p-error');
        var payload = {
            name: $('p-name').value.trim(), description: $('p-description').value.trim() || undefined, quantity: Number($('p-quantity').value),
            color: $('p-color').value, imageUrl: $('p-imageUrl').value || undefined, sortOrder: Number($('p-sortOrder').value || 0), isActive: $('p-isActive').checked,
        };
        if (!payload.name) return err('p-error', 'Enter the prize name.');
        if ($('p-quantity').value === '') return err('p-error', 'Enter the quantity.');
        btn.disabled = true;
        try {
            if (_editing) await Roulette.savePrize(_editing.id, payload); else await Roulette.addPrize(payload);
            modal('modal-prize').hide(); showAlert('Prize saved.', 'success'); loadPrizes();
        } catch (e) { err('p-error', e.message); } finally { btn.disabled = false; }
    });
    $('btn-delete-prize').addEventListener('click', async function () {
        if (!_editing || !confirm('Delete "' + _editing.name + '"? This only works if no codes were made for it.')) return;
        try { await Roulette.deletePrize(_editing.id); modal('modal-prize').hide(); showAlert('Prize deleted.', 'success'); loadPrizes(); } catch (e) { err('p-error', e.message); }
    });

    $('btn-save-settings').addEventListener('click', async function () {
        var btn = this; err('s-error');
        var turningOn = $('s-isEnabled').checked && !(_settings && _settings.isEnabled);
        if (turningOn && !confirm('Turn the prize wheel on? Customers with a code can start spinning in the app straight away.')) return;
        btn.disabled = true;
        try {
            await Roulette.saveSettings({
                isEnabled: $('s-isEnabled').checked, defaultMinAttempts: Number($('s-defaultMinAttempts').value), defaultMaxAttempts: Number($('s-defaultMaxAttempts').value),
                defaultValidityDays: $('s-defaultValidityDays').value === '' ? null : Number($('s-defaultValidityDays').value),
                tryAgainLabel: $('s-tryAgainLabel').value.trim(), claimInstructions: $('s-claimInstructions').value.trim(), termsText: $('s-termsText').value.trim() || null,
            });
            await loadSettings();
            showAlert('Settings saved.', 'success');
        } catch (e) { err('s-error', e.message); } finally { btn.disabled = false; }
    });

    async function loadBatches() {
        var b = await Roulette.batches();
        var keep = $('f-batch').value;
        $('f-batch').innerHTML = '<option value="">Any batch</option>' + b.map(function (x) { return '<option value="' + esc(x.batchLabel) + '">' + esc(x.batchLabel) + ' (' + x.codes + ')</option>'; }).join('');
        $('f-batch').value = keep;
    }

    $('f-search').addEventListener('input', function () { clearTimeout(_timer); _timer = setTimeout(function () { _page = 1; loadList(); }, 300); });
    ['f-status', 'f-fulfilment', 'f-prize', 'f-batch'].forEach(function (id) { $(id).addEventListener('change', function () { _page = 1; loadList(); }); });
    $('btn-prev').addEventListener('click', function () { if (_page > 1) { _page--; loadList(); } });
    $('btn-next').addEventListener('click', function () { if (_meta && _page < _meta.totalPages) { _page++; loadList(); } });
    $('btn-export').addEventListener('click', exportCsv);
    $('g-never').addEventListener('change', function () { $('g-expires').disabled = this.checked; });

    document.addEventListener('DOMContentLoaded', async function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        document.querySelectorAll('[data-perm]').forEach(function (el) { if (!can(el.dataset.perm)) el.hidden = true; });
        if (!can(P.manage)) document.querySelectorAll('#settings-form input, #settings-form textarea').forEach(function (el) { el.disabled = true; });
        try { await Promise.all([loadSettings(), loadSummary(), loadPrizes(), loadBatches()]); } catch (e) { showAlert(e.message); }
        if (new URLSearchParams(location.search).get('tab')) setTab(new URLSearchParams(location.search).get('tab')); else loadList();
    });
})();
