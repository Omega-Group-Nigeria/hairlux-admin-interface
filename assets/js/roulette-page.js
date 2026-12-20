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
    var _campaigns = [], _editingCampaign = null, _campaignFilter = null;
    var CAMPAIGN_STATUS = {
        RUNNING: ['Running', 'bg-green-lt'], UPCOMING: ['Starts soon', 'bg-blue-lt'], ALL_WON: ['All prizes won', 'bg-orange-lt'],
        OFF: ['Off', 'bg-secondary-lt'], ENDED: ['Ended', 'bg-secondary-lt'],
    };
    /** What the banner QR holds: a website link. The app reads the code from it; a phone camera opens the page, which says to use the app. */
    var SITE = 'https://www.hairlux.com.ng';
    function campaignLink(code) { return SITE + '/spin.html?code=' + encodeURIComponent(code); }
    function qrSvg(text, cell) {
        if (typeof qrcode === 'undefined') return '';
        var q = qrcode(0, 'M'); q.addData(text); q.make();
        return q.createSvgTag({ cellSize: cell || 8, margin: 2, scalable: true });
    }
    function localInput(v) { if (!v) return ''; var d = new Date(v); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }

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
            prizeId: $('f-prize').value || undefined, batchLabel: $('f-batch').value || undefined, campaignId: _campaignFilter || undefined,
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
                '<td class="text-end">' + p.quantity + '</td><td class="text-end">' + p.won + '</td><td class="text-end">' + (p.codesWaiting + p.codesInPlay) + '</td><td class="text-end">' + (p.campaignReserved || 0) + '</td>' +
                '<td class="text-end ' + (p.available ? '' : 'text-danger') + '">' + p.available + '</td>' +
                '<td class="text-end">' + (can(P.manage) ? '<button class="btn btn-sm" data-edit-prize="' + esc(p.id) + '">Edit</button>' : '') + '</td></tr>';
        }).join('') : '<tr><td colspan="7" class="text-center text-secondary py-5">No prizes yet. Add the items customers can win.</td></tr>';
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

    // ── Banner campaigns ─────────────────────────────────────────────────
    async function loadCampaigns() {
        var body = $('campaign-body');
        body.innerHTML = '<tr><td colspan="8" class="text-center text-secondary py-5">Loading...</td></tr>';
        try {
            _campaigns = await Roulette.campaigns();
            body.innerHTML = _campaigns.length ? _campaigns.map(function (c) {
                var st = CAMPAIGN_STATUS[c.status] || [c.status, 'bg-secondary-lt'];
                var prizes = c.prizes.map(function (p) { return esc(p.name) + ' <span class="text-secondary">' + p.given + '/' + p.quantity + '</span>'; }).join('<br>');
                return '<tr><td>' + esc(c.name) + '</td><td class="font-monospace">' + esc(c.code) + '</td><td><span class="badge ' + st[1] + '">' + st[0] + '</span></td>' +
                    '<td class="small">' + dt(c.startsAt) + '<br>to ' + dt(c.endsAt) + '</td><td class="small">' + prizes + '<div class="text-secondary">' + c.prizesLeft + ' of ' + c.totalPrizes + ' left</div></td>' +
                    '<td class="text-end">' + c.players + '</td><td class="text-end">' + c.won + '</td>' +
                    '<td><div class="btn-list justify-content-end flex-nowrap"><button class="btn btn-sm btn-primary" data-print-campaign="' + esc(c.id) + '">Print banner QR</button> ' +
                    '<button class="btn btn-sm" data-campaign-players="' + esc(c.id) + '">Players</button> ' +
                    (can(P.manage) ? '<button class="btn btn-sm" data-edit-campaign="' + esc(c.id) + '">Edit</button>' : '') + '</div></td></tr>';
            }).join('') : '<tr><td colspan="8" class="text-center text-secondary py-5">No banner campaigns yet.</td></tr>';
        } catch (e) { body.innerHTML = '<tr><td colspan="8" class="text-center text-danger py-5">' + esc(e.message) + '</td></tr>'; }
    }

    function campaignPrizeRow(p) {
        var opts = _prizes.filter(function (x) { return x.isActive || x.id === p.prizeId; }).map(function (x) {
            return '<option value="' + esc(x.id) + '"' + (x.id === p.prizeId ? ' selected' : '') + '>' + esc(x.name) + ' · ' + x.available + ' more in stock</option>';
        }).join('');
        return '<tr><td><select class="form-select form-select-sm" data-cp="prize">' + opts + '</select></td>' +
            '<td><input type="number" class="form-control form-control-sm" data-cp="qty" min="1" value="' + (p.quantity || '') + '"></td>' +
            '<td class="text-end text-secondary">' + (p.given || 0) + '</td>' +
            '<td>' + (p.given ? '' : '<a href="#" class="link-danger" data-cp-remove title="Remove">&times;</a>') + '</td></tr>';
    }
    function campaignTotal() {
        var t = 0; document.querySelectorAll('#cm-prizes [data-cp="qty"]').forEach(function (i) { t += Number(i.value) || 0; });
        $('cm-total').textContent = t ? t + ' customers can play (one prize each).' : '';
    }

    async function openCampaign(id) {
        try { await loadPrizes(); } catch (e) { return showAlert(e.message); }
        if (!_prizes.some(function (p) { return p.isActive; })) return showAlert('Add a prize first (Prizes tab).', 'warning');
        _editingCampaign = _campaigns.find(function (c) { return c.id === id; }) || null;
        var c = _editingCampaign;
        var start = new Date(); start.setMinutes(0, 0, 0);
        $('cm-title').textContent = c ? 'Edit campaign' : 'New banner campaign';
        $('cm-name').value = c ? c.name : '';
        $('cm-code').value = c ? c.code : '';
        $('cm-start').value = localInput(c ? c.startsAt : start);
        $('cm-end').value = localInput(c ? c.endsAt : new Date(start.getTime() + 30 * 86400000));
        $('cm-min').value = c ? c.attemptsRange.min : (_settings ? _settings.defaultMinAttempts : 1);
        $('cm-max').value = c ? c.attemptsRange.max : (_settings ? _settings.defaultMaxAttempts : 3);
        $('cm-active').checked = c ? c.isActive : true;
        $('cm-prizes').innerHTML = (c ? c.prizes : [{ prizeId: (_prizes.find(function (p) { return p.isActive; }) || {}).id, quantity: '' }]).map(campaignPrizeRow).join('');
        $('btn-delete-campaign').hidden = !c || c.players > 0;
        campaignTotal(); err('cm-error');
        modal('modal-campaign').show();
    }

    /** A printable A4 banner: big QR, the code to type, and how to play. */
    function printCampaign(id) {
        var c = _campaigns.find(function (x) { return x.id === id; });
        if (!c) return;
        var svg = qrSvg(campaignLink(c.code), 10);
        if (!svg) return showAlert('The QR maker could not load. Check the internet connection and reload the page.');
        var w = window.open('', '_blank');
        if (!w) return showAlert('Allow pop-ups for this page to print the banner.', 'warning');
        w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(c.name) + ' - banner QR</title><style>' +
            '@page{size:A4;margin:12mm}body{font-family:Arial,Helvetica,sans-serif;text-align:center;color:#1a1a1a;margin:0}' +
            '.wrap{max-width:180mm;margin:0 auto;padding-top:6mm}h1{font-size:46px;margin:0 0 4mm;color:#c2185b}h2{font-size:22px;font-weight:normal;margin:0 0 8mm}' +
            '.qr{width:120mm;height:120mm;margin:0 auto}.qr svg{width:100%;height:100%}.code{font-family:monospace;font-size:40px;letter-spacing:4px;font-weight:bold;margin:6mm 0 2mm}' +
            '.small{color:#555;font-size:15px}ol{text-align:left;display:inline-block;font-size:19px;line-height:1.7;margin:6mm 0}.foot{font-size:13px;color:#777;margin-top:4mm}' +
            '@media screen{body{background:#eee}.wrap{background:#fff;padding:10mm;margin:10mm auto;box-shadow:0 2px 10px rgba(0,0,0,.15)}}' +
            '</style></head><body><div class="wrap"><h1>Scan &amp; spin to win!</h1><h2>Everyone who plays wins a prize</h2>' +
            '<div class="qr">' + svg + '</div><div class="small">Can\'t scan? Enter this code in the app:</div><div class="code">' + esc(c.code) + '</div>' +
            '<ol><li>Open the <b>Hairlux</b> app and sign in</li><li>Go to <b>Prize wheel</b> and tap <b>Scan QR</b></li><li>Spin the wheel and win!</li></ol>' +
            '<div class="small">No app yet? Get <b>Hairlux</b> on the App Store or Google Play.</div>' +
            '<div class="foot">One play per customer. Valid until ' + esc(new Date(c.endsAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })) + ' or while prizes last.</div>' +
            '</div><script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>');
        w.document.close();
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
        $('pane-campaigns').hidden = tab !== 'campaigns';
        if (tab !== 'codes') _campaignFilter = null;
        $('campaign-filter').hidden = !_campaignFilter;
        if (_campaignFilter) { var fc = _campaigns.find(function (c) { return c.id === _campaignFilter; }); $('campaign-filter-name').textContent = fc ? fc.name : 'campaign'; }
        $('pane-settings').hidden = tab !== 'settings';
        $('f-status-wrap').hidden = tab === 'winners';
        $('f-fulfil-wrap').hidden = tab !== 'winners';
        if (tab === 'codes' || tab === 'winners') loadList();
        if (tab === 'prizes') loadPrizes().catch(function (e) { showAlert(e.message); });
        if (tab === 'campaigns') loadCampaigns();
    }

    // ── Events ───────────────────────────────────────────────────────────
    document.addEventListener('click', async function (e) {
        var t = e.target.closest('[data-tab],[data-open],[data-fulfil],[data-revoke],[data-edit-prize],#p-remove-image,[data-edit-campaign],[data-print-campaign],[data-campaign-players],[data-cp-remove]');
        if (!t) return;
        e.preventDefault();
        if (t.dataset.tab) return setTab(t.dataset.tab);
        if (t.dataset.editCampaign) return openCampaign(t.dataset.editCampaign);
        if (t.dataset.printCampaign) return printCampaign(t.dataset.printCampaign);
        if (t.dataset.campaignPlayers) { _campaignFilter = t.dataset.campaignPlayers; setTab('codes'); return; }
        if (t.hasAttribute('data-cp-remove')) { t.closest('tr').remove(); campaignTotal(); return; }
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
    $('btn-add-campaign').addEventListener('click', function () { openCampaign(null); });
    $('campaign-filter-clear').addEventListener('click', function (e) { e.preventDefault(); _campaignFilter = null; setTab('codes'); });
    $('cm-add-prize').addEventListener('click', function (e) {
        e.preventDefault();
        var used = Array.prototype.map.call(document.querySelectorAll('#cm-prizes [data-cp="prize"]'), function (s) { return s.value; });
        var next = _prizes.find(function (p) { return p.isActive && used.indexOf(p.id) === -1; });
        if (!next) return err('cm-error', 'Every prize is already listed.');
        $('cm-prizes').insertAdjacentHTML('beforeend', campaignPrizeRow({ prizeId: next.id, quantity: '' }));
    });
    $('cm-prizes').addEventListener('input', campaignTotal);
    $('btn-save-campaign').addEventListener('click', async function () {
        var btn = this; err('cm-error');
        var prizes = Array.prototype.map.call(document.querySelectorAll('#cm-prizes tr'), function (tr) {
            return { prizeId: tr.querySelector('[data-cp="prize"]').value, quantity: Number(tr.querySelector('[data-cp="qty"]').value) };
        });
        var payload = {
            name: $('cm-name').value.trim(), code: $('cm-code').value.trim(),
            startsAt: $('cm-start').value ? new Date($('cm-start').value).toISOString() : '', endsAt: $('cm-end').value ? new Date($('cm-end').value).toISOString() : '',
            minAttempts: Number($('cm-min').value), maxAttempts: Number($('cm-max').value), isActive: $('cm-active').checked, prizes: prizes,
        };
        if (!payload.name) return err('cm-error', 'Enter a name.');
        if (!/^[A-Za-z0-9 -]{4,30}$/.test(payload.code) || payload.code.replace(/[^A-Za-z0-9]/g, '').length < 4 || payload.code.replace(/[^A-Za-z0-9]/g, '').length > 16) return err('cm-error', 'The code must be 4 to 16 letters or digits.');
        if (!payload.startsAt || !payload.endsAt) return err('cm-error', 'Enter the start and end.');
        if (payload.minAttempts > payload.maxAttempts) return err('cm-error', 'The first spin number cannot be more than the last.');
        if (!prizes.length) return err('cm-error', 'Add at least one prize.');
        if (prizes.some(function (p) { return !(p.quantity >= 1); })) return err('cm-error', 'Enter how many of each prize (at least 1).');
        btn.disabled = true;
        try {
            if (_editingCampaign) await Roulette.saveCampaign(_editingCampaign.id, payload); else await Roulette.addCampaign(payload);
            modal('modal-campaign').hide(); showAlert('Campaign saved. Use "Print banner QR" to print it.', 'success'); loadCampaigns(); loadPrizes();
        } catch (e) { err('cm-error', e.message); } finally { btn.disabled = false; }
    });
    $('btn-delete-campaign').addEventListener('click', async function () {
        if (!_editingCampaign || !confirm('Delete "' + _editingCampaign.name + '"? Its prizes go back into stock.')) return;
        try { await Roulette.deleteCampaign(_editingCampaign.id); modal('modal-campaign').hide(); showAlert('Campaign deleted.', 'success'); loadCampaigns(); loadPrizes(); } catch (e) { err('cm-error', e.message); }
    });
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
