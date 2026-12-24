/**
 * Spin & Win page (spin-win.html): campaigns, prizes won, handing prizes over.
 * Requires: auth.js, rbac.js, spin-win.js, tabler.min.js, qrcode, html5-qrcode
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var P = { read: 'roulette:read', manage: 'roulette:manage', fulfil: 'roulette:fulfil' };
    var SITE = 'https://www.hairlux.com.ng';
    var STATE = {
        DRAFT: ['Draft', 'bg-secondary-lt'], SCHEDULED: ['Scheduled', 'bg-blue-lt'], RUNNING: ['Running', 'bg-green-lt'], SOLD_OUT: ['All prizes won', 'bg-orange-lt'],
        PAUSED: ['Paused', 'bg-yellow-lt'], STOPPED: ['Deactivated', 'bg-red-lt'], ENDED: ['Ended', 'bg-secondary-lt'],
    };
    var WIN = {
        PENDING: ['Not claimed yet', 'bg-yellow-lt'], CLAIMED: ['Claimed', 'bg-blue-lt'], PROCESSING: ['Processing', 'bg-blue-lt'], READY: ['Ready for collection', 'bg-purple-lt'],
        OUT_FOR_DELIVERY: ['Out for delivery', 'bg-purple-lt'], DELIVERED: ['Delivered', 'bg-green-lt'], REDEEMED: ['Redeemed', 'bg-green-lt'], EXPIRED: ['Expired', 'bg-orange-lt'], CANCELLED: ['Cancelled', 'bg-red-lt'],
    };
    var STEP = { PROCESSING: 'Start processing', READY: 'Mark ready for collection', OUT_FOR_DELIVERY: 'Mark out for delivery', DELIVERED: 'Mark delivered' };
    var HOW = { DIGITAL: 'Digital', BRANCH: 'Branch collection', DELIVERY: 'Home delivery' };
    var KIND = { GIFT: 'Physical gift', WALLET_CREDIT: 'Wallet credit', CASHBACK: 'Cashback', DISCOUNT: 'Discount', FREE_DELIVERY: 'Free delivery', FREE_PRODUCT: 'Free shop product', SERVICE: 'Service' };
    var KIND_HOW = { GIFT: ['BRANCH', 'DELIVERY'], WALLET_CREDIT: ['DIGITAL'], CASHBACK: ['DIGITAL'], DISCOUNT: ['DIGITAL'], FREE_DELIVERY: ['DIGITAL'], FREE_PRODUCT: ['DIGITAL', 'BRANCH', 'DELIVERY'], SERVICE: ['BRANCH'] };
    var SCOPES = { SERVICES: 'Services', SHOP: 'Shop', ACADEMY: 'Academy' };
    var LIFE = { NEVER_VISITED: 'Never visited', NEW: 'New', ACTIVE: 'Active', AT_RISK: 'At risk', DORMANT: 'Dormant', INACTIVE: 'Inactive' };
    var TIER = { STANDARD: 'Standard', PREMIUM: 'Premium', VIP: 'VIP' };
    var CHANNEL = { PUSH: 'Push', EMAIL: 'Email', SMS: 'SMS' };
    var COLORS = ['#e91e63', '#ffc107', '#9c27b0', '#03a9f4', '#4caf50', '#ff5722', '#3f51b5', '#009688'];

    var _campaigns = [], _options = { branches: [], products: [], myBranchIds: null }, _current = null, _report = null, _editing = null, _prizes = [];
    var _pl = { page: 1, meta: null }, _w = { page: 1, meta: null }, _timer = null, _busy = false;

    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function dt(v) { return v ? new Date(v).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'; }
    function day(v) { return v ? new Date(v).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'; }
    function naira(n) { return '₦' + Number(n || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 }); }
    function count(n) { return Number(n || 0).toLocaleString('en-NG'); }
    function plural(n, w) { return count(n) + ' ' + w + (n === 1 ? '' : 's'); }
    function badge(map, s) { var x = map[s] || [s, 'bg-secondary-lt']; return '<span class="badge ' + x[1] + '">' + esc(x[0]) + '</span>'; }
    function localInput(v) { if (!v) return ''; var d = new Date(v); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + (type || 'danger') + ' alert-dismissible"><div>' + esc(msg) + '</div><a class="btn-close" data-bs-dismiss="alert" aria-label="Close"></a></div>';
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function err(id, msg) { $(id).textContent = msg || ''; $(id).hidden = !msg; }
    function empty(cols, msg, bad) { return '<tr><td colspan="' + cols + '" class="text-center ' + (bad ? 'text-danger' : 'text-secondary') + ' py-5">' + esc(msg) + '</td></tr>'; }

    /** One click, one request. */
    async function run(btn, fn, errorId) {
        if (_busy) return;
        _busy = true; if (btn) btn.disabled = true; if (errorId) err(errorId);
        try { await fn(); } catch (e) { if (errorId) err(errorId, e.message); else showAlert(e.message); } finally { _busy = false; if (btn) btn.disabled = false; }
    }

    // ── Dialog ───────────────────────────────────────────────────────────
    function dialog(title, body, buttons) {
        $('m-title').textContent = title; $('m-body').innerHTML = body; err('m-error');
        $('m-footer').innerHTML = '<button class="btn btn-link link-secondary me-auto" data-bs-dismiss="modal">Close</button>';
        (buttons || []).forEach(function (b) {
            var el = document.createElement('button');
            el.className = 'btn ' + (b.cls || 'btn-primary'); el.textContent = b.label;
            el.addEventListener('click', function () { run(el, b.run, 'm-error'); });
            $('m-footer').appendChild(el);
        });
        bootstrap.Modal.getOrCreateInstance($('modal-box')).show();
    }
    function closeDialog() { bootstrap.Modal.getOrCreateInstance($('modal-box')).hide(); }

    function csv(name, rows) {
        var cell = function (v) {
            v = v == null ? '' : String(v);
            if (/^[=+\-@\t]/.test(v) && isNaN(Number(v))) v = "'" + v; // never a formula in Excel
            return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
        };
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(function (r) { return r.map(cell).join(','); }).join('\n')], { type: 'text/csv' }));
        a.download = name + '-' + new Date().toISOString().slice(0, 10) + '.csv';
        a.click();
    }
    async function allPages(load) {
        var out = [], page = 1, r;
        do { r = await load(page); out = out.concat(r.data); page++; } while (page <= r.meta.totalPages && page <= 50);
        return out;
    }

    // ── Panes ────────────────────────────────────────────────────────────
    function show(pane) {
        ['campaigns', 'detail', 'form', 'wins', 'collect'].forEach(function (p) { $('pane-' + p).hidden = p !== pane; });
        var tab = pane === 'detail' || pane === 'form' ? 'campaigns' : pane;
        document.querySelectorAll('#tabs .nav-link').forEach(function (a) { a.classList.toggle('active', a.dataset.tab === tab); });
        if (pane !== 'collect') stopCamera();
        $('page-alert').innerHTML = '';
    }
    function openTab(tab) {
        if (tab === 'collect' && !can(P.fulfil)) tab = 'campaigns';
        show(tab);
        if (tab === 'campaigns') loadCampaigns();
        if (tab === 'wins') { _w.page = 1; loadWins(); }
        if (tab === 'collect') $('r-code').focus();
    }

    // ── Campaign list ────────────────────────────────────────────────────
    async function loadCampaigns() {
        try {
            _campaigns = await SpinWin.campaigns();
            var keep = $('w-campaign').value;
            $('w-campaign').innerHTML = '<option value="">Any campaign</option>' + _campaigns.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('');
            $('w-campaign').value = keep;
            $('campaign-body').innerHTML = _campaigns.length ? _campaigns.map(function (c) {
                return '<tr><td><a href="#" data-open="' + c.id + '" class="fw-semibold">' + esc(c.name) + '</a><div class="small text-secondary font-monospace">' + esc(c.code) + '</div></td><td>' + badge(STATE, c.state) + '</td>' +
                    '<td class="small">' + dt(c.startsAt) + '<br>to ' + dt(c.endsAt) + '</td><td class="text-end">' + count(c.players) + '</td><td class="text-end">' + count(c.spins) + '</td><td class="text-end">' + count(c.prizesAwarded) + '</td>' +
                    '<td class="text-end"><div class="btn-list flex-nowrap justify-content-end"><button class="btn btn-sm" data-open="' + c.id + '">Open</button>' + (can(P.manage) ? '<button class="btn btn-sm" data-edit="' + c.id + '">Edit</button>' : '') + '</div></td></tr>';
            }).join('') : empty(7, 'No campaigns yet.');
        } catch (e) { $('campaign-body').innerHTML = empty(7, e.message, true); }
    }

    // ── One campaign ─────────────────────────────────────────────────────
    async function openCampaign(id) {
        var r = await Promise.all([SpinWin.campaign(id), SpinWin.report(id)]);
        _current = r[0]; _report = r[1];
        show('detail');
        var c = _current, t = _report.totals;
        $('d-name').textContent = c.name; $('d-state').innerHTML = badge(STATE, c.state);
        var b = function (act, label, cls) { return '<button class="btn btn-sm ' + (cls || '') + '" data-act="' + act + '">' + label + '</button>'; };
        var html = b('qr', 'QR and code') + b('wins', 'Prizes won');
        if (can(P.manage)) {
            if (c.state === 'DRAFT' || c.state === 'PAUSED' || c.state === 'STOPPED') html += b('ACTIVE', c.state === 'DRAFT' ? 'Switch on' : 'Resume', 'btn-success');
            if (['RUNNING', 'SCHEDULED', 'SOLD_OUT'].indexOf(c.state) >= 0) html += b('PAUSED', 'Pause');
            html += b('edit', 'Edit') + b('copy', 'Duplicate');
            if (['RUNNING', 'SCHEDULED', 'SOLD_OUT', 'PAUSED'].indexOf(c.state) >= 0) html += b('STOPPED', 'Deactivate', 'btn-outline-danger');
            if (!c.players) html += b('delete', 'Delete', 'btn-outline-danger');
        }
        $('d-actions').innerHTML = html;
        var kpi = function (label, value, sub) { return '<div class="col-6 col-lg-3"><div class="card card-sm"><div class="card-body"><div class="subheader">' + label + '</div><div class="h2 mb-0">' + value + '</div><div class="small text-secondary">' + sub + '</div></div></div></div>'; };
        $('d-kpis').innerHTML = kpi('Players', count(t.players), plural(t.spins, 'spin') + (t.players ? ', ' + (Math.round(t.spins / t.players * 10) / 10) + ' each' : '')) +
            kpi('Winners', count(t.winners), t.winnerRate + '% of players') +
            kpi('Prizes won', count(t.awarded), t.redemptionRate + '% redeemed, ' + count(t.open) + ' still open') +
            kpi('Estimated cost', naira(t.estimatedCost), naira(t.costGiven) + ' given, ' + naira(t.costOpen) + ' may follow');
        $('d-prizes').innerHTML = _report.prizes.length ? _report.prizes.map(function (p) {
            return '<tr><td>' + esc(p.name) + '<div class="small text-secondary">' + esc(KIND[p.kind]) + ' · ' + (p.method === 'AUTOMATIC' ? 'automatic' : 'by chance') + '</div></td><td class="text-end">' + (p.quantity === null ? 'Unlimited' : count(p.quantity)) + '</td><td class="text-end">' + count(p.awarded) + '</td><td class="text-end">' + (p.left === null ? '-' : count(p.left)) +
                '</td><td class="text-end">' + count(p.given) + '</td><td class="text-end">' + count(p.open) + '</td><td class="text-end">' + count(p.expired) + '</td><td class="text-end">' + p.redemptionRate + '%</td><td class="text-end">' + naira(p.costGiven + p.costOpen) + '</td></tr>';
        }).join('') : empty(9, 'No prizes yet.');
        $('d-days').innerHTML = _report.days.length ? _report.days.map(function (d) { return '<tr><td>' + day(d.day) + '</td><td class="text-end">' + count(d.players) + '</td><td class="text-end">' + count(d.spins) + '</td><td class="text-end">' + count(d.wins) + '</td></tr>'; }).join('') : empty(4, 'Nobody has played yet.');
        if (c.state === 'DRAFT' && c.problems.length) showAlert('Before it can be switched on: ' + c.problems.join(' '), 'warning');
        else if (_report.announcement.at) {
            var a = _report.announcement.result;
            if (a && a.error) showAlert('The announcement had a problem: ' + a.error, 'warning');
        }
        _pl.page = 1; $('pl-search').value = ''; $('pl-show').value = '';
        loadPlayers();
    }

    async function act(name, btn) {
        var c = _current;
        if (name === 'qr') return showQr(c);
        if (name === 'edit') return openForm(c.id);
        if (name === 'copy') return duplicate(c);
        if (name === 'wins') { $('w-campaign').value = c.id; return openTab('wins'); }
        if (name === 'delete') { if (confirm('Delete "' + c.name + '"? This cannot be undone.')) run(btn, async function () { await SpinWin.remove(c.id); openTab('campaigns'); }); return; }
        if (name === 'ACTIVE') return switchOn(c, btn);
        var ask = name === 'PAUSED' ? 'Pause "' + c.name + '"? Customers cannot spin until you resume it.' : 'Deactivate "' + c.name + '"? Customers will no longer see it. Prizes already won stay valid.';
        if (confirm(ask)) run(btn, async function () { await SpinWin.setStatus(c.id, name); await openCampaign(c.id); });
    }

    async function switchOn(c, btn) {
        return run(btn, async function () {
            var n = (await SpinWin.eligible(c.id)).customers;
            var tell = c.announceChannels.length && !c.announcedAt ? ' It will be announced by ' + c.announceChannels.map(function (x) { return CHANNEL[x].toLowerCase(); }).join(', ') + ' when it starts.' : ' It will not be announced.';
            if (!confirm('Switch on "' + c.name + '"? ' + plural(n, 'customer') + ' can play.' + tell)) return;
            await SpinWin.setStatus(c.id, 'ACTIVE');
            await openCampaign(c.id);
            showAlert('The campaign is on.', 'success');
        });
    }

    function duplicate(c) {
        var len = new Date(c.endsAt) - new Date(c.startsAt), start = new Date(Date.now() + 86400000);
        dialog('Duplicate campaign', '<p class="text-secondary">The copy has the same rules and prizes, with nothing won. It starts as a draft.</p><div class="row g-3">' +
            '<div class="col-md-6"><label class="form-label required" for="k-name">Name</label><input class="form-control" id="k-name" maxlength="80" value="' + esc(c.name + ' (copy)').slice(0, 120) + '"></div>' +
            '<div class="col-md-6"><label class="form-label required" for="k-code">New access code</label><input class="form-control font-monospace text-uppercase" id="k-code" maxlength="30"></div>' +
            '<div class="col-md-6"><label class="form-label required" for="k-start">Starts</label><input type="datetime-local" class="form-control" id="k-start" value="' + localInput(start) + '"></div>' +
            '<div class="col-md-6"><label class="form-label required" for="k-end">Ends</label><input type="datetime-local" class="form-control" id="k-end" value="' + localInput(new Date(+start + len)) + '"></div></div>', [{
            label: 'Create copy', run: async function () {
                if (!$('k-start').value || !$('k-end').value) throw new Error('Enter the start and end.');
                var n = await SpinWin.duplicate(c.id, { name: $('k-name').value, code: $('k-code').value, startsAt: new Date($('k-start').value).toISOString(), endsAt: new Date($('k-end').value).toISOString() });
                closeDialog(); await openForm(n.id);
            },
        }]);
    }

    // ── QR ───────────────────────────────────────────────────────────────
    function link(code) { return SITE + '/spin.html?code=' + encodeURIComponent(code); }
    function qrSvg(text) {
        if (typeof qrcode === 'undefined') return '';
        var q = qrcode(0, 'M'); q.addData(text); q.make();
        return q.createSvgTag({ cellSize: 10, margin: 2, scalable: true });
    }
    function showQr(c) {
        var svg = qrSvg(link(c.code));
        dialog('QR and code', '<div class="text-center"><div style="width:240px;height:240px;margin:0 auto;background:#fff">' + (svg || 'The QR maker could not load. Reload the page.') + '</div><div class="h1 font-monospace mt-3">' + esc(c.code) + '</div><div class="text-secondary small text-break">' + esc(link(c.code)) + '</div></div>', svg ? [
            { label: 'Download QR', cls: '', run: async function () { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); a.download = c.code + '-qr.svg'; a.click(); } },
            { label: 'Print banner', run: async function () { printBanner(c, svg); } },
        ] : []);
    }
    function printBanner(c, svg) {
        var w = window.open('', '_blank');
        if (!w) throw new Error('Allow pop-ups for this page to print the banner.');
        w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(c.name) + '</title><style>@page{size:A4;margin:12mm}body{font-family:Arial,Helvetica,sans-serif;text-align:center;color:#1a1a1a;margin:0}' +
            '.wrap{max-width:180mm;margin:0 auto;padding-top:4mm}.pic{max-width:100%;max-height:55mm}h1{font-size:42px;margin:3mm 0;color:#c2185b}h2{font-size:21px;font-weight:normal;margin:0 0 6mm}.qr{width:105mm;height:105mm;margin:0 auto}.qr svg{width:100%;height:100%}' +
            '.code{font-family:monospace;font-size:38px;letter-spacing:4px;font-weight:bold;margin:4mm 0 2mm}ol{text-align:left;display:inline-block;font-size:18px;line-height:1.6;margin:4mm 0}.foot{font-size:13px;color:#777}</style></head><body><div class="wrap">' +
            (c.bannerUrl ? '<img class="pic" src="' + esc(c.bannerUrl) + '" alt="">' : '') + '<h1>Spin &amp; Win</h1><h2>' + esc(c.name) + '</h2><div class="qr">' + svg + '</div><div>Or enter this code in the app:</div><div class="code">' + esc(c.code) + '</div>' +
            '<ol><li>Open the <b>Hairlux</b> app and sign in</li><li>Go to <b>Spin &amp; Win</b> and scan this QR</li><li>Spin for free: ' + plural(c.maxSpins, 'spin') + ' per customer</li></ol>' +
            '<div class="foot">' + esc(day(c.startsAt)) + ' to ' + esc(day(c.endsAt)) + ', while prizes last. Winning is random and not guaranteed. Terms apply.</div></div><script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>');
        w.document.close();
    }

    // ── Players ──────────────────────────────────────────────────────────
    function playerQuery(page, limit) { return { page: page, limit: limit, search: $('pl-search').value.trim(), show: $('pl-show').value }; }
    async function loadPlayers() {
        try {
            var r = await SpinWin.players(_current.id, playerQuery(_pl.page, 25)); _pl.meta = r.meta;
            $('pl-body').innerHTML = r.data.length ? r.data.map(function (p) {
                return '<tr><td>' + esc(p.customer.name) + '<div class="small text-secondary">' + esc(p.customer.email) + (p.customer.phone ? ' · ' + esc(p.customer.phone) : '') + '</div></td><td class="text-end">' + p.spinsUsed + '</td><td class="text-end">' + p.wins + '</td><td class="small">' + dt(p.joinedAt) + '</td><td>' +
                    (p.blockedAt ? '<span class="badge bg-red-lt">Blocked</span> ' : '') + (p.sameNetwork > 1 ? '<span class="badge bg-yellow-lt">' + p.sameNetwork + ' accounts on this network</span>' : '') + '</td><td class="text-end"><button class="btn btn-sm" data-player="' + p.id + '">Spins</button></td></tr>';
            }).join('') : empty(6, 'No players here.');
            pager('pl', r.meta, 'player');
        } catch (e) { $('pl-body').innerHTML = empty(6, e.message, true); }
    }
    function pager(prefix, m, word) {
        $(prefix + '-label').textContent = m.total ? plural(m.total, word) + (m.totalPages > 1 ? ', page ' + m.page + ' of ' + m.totalPages : '') : '';
        $(prefix + '-prev').disabled = m.page <= 1; $(prefix + '-next').disabled = m.page >= m.totalPages;
    }
    async function openPlayer(id) {
        var p = await SpinWin.player(id);
        var body = '<div class="mb-3">' + esc(p.customer.email) + (p.customer.phone ? ' · ' + esc(p.customer.phone) : '') + '<div class="text-secondary small">' + p.spinsUsed + ' of ' + p.campaign.maxSpins + ' spins used, joined ' + dt(p.joinedAt) + '</div></div>' +
            (p.blockedAt ? '<div class="alert alert-danger">Blocked ' + dt(p.blockedAt) + ': ' + esc(p.blockedReason) + '</div>' : '') +
            '<div class="table-responsive"><table class="table table-sm"><thead><tr><th>Spin</th><th>When</th><th>Result</th><th>Network address</th></tr></thead><tbody>' + (p.spins.length ? p.spins.map(function (s) { return '<tr><td>' + s.attempt + '</td><td>' + dt(s.at) + '</td><td>' + (s.win ? esc(s.win.prizeName) + ' ' + badge(WIN, s.win.status) : '<span class="text-secondary">No win</span>') + '</td><td class="small">' + esc(s.ip || '-') + '</td></tr>'; }).join('') : empty(4, 'Has not spun yet.')) + '</tbody></table></div>' +
            (can(P.manage) && !p.blockedAt ? '<label class="form-label" for="b-reason">Block from this campaign: reason</label><input class="form-control" id="b-reason" maxlength="300">' : '');
        var again = async function () { await openPlayer(id); loadPlayers(); };
        dialog(p.customer.name, body, !can(P.manage) ? [] : [p.blockedAt
            ? { label: 'Unblock', run: async function () { await SpinWin.unblock(id); await again(); } }
            : { label: 'Block', cls: 'btn-outline-danger', run: async function () { if (!$('b-reason').value.trim()) throw new Error('Say why.'); await SpinWin.block(id, $('b-reason').value.trim()); await again(); } }]);
    }

    // ── Campaign form ────────────────────────────────────────────────────
    function checks(box, map, on) { $(box).innerHTML = Object.keys(map).map(function (k) { return '<label class="form-check mb-1"><input class="form-check-input" type="checkbox" value="' + k + '"' + (on.indexOf(k) >= 0 ? ' checked' : '') + '><span class="form-check-label">' + map[k] + '</span></label>'; }).join(''); }
    function ticked(el) { return Array.from((typeof el === 'string' ? $(el) : el).querySelectorAll('input:checked')).map(function (i) { return i.value; }); }
    function picture(id, url) { $(id).innerHTML = url ? '<img src="' + esc(url) + '" alt="" style="max-height:90px;max-width:100%;border-radius:6px"> <a href="#" class="small" data-clear-banner>Remove</a>' : ''; }

    function newPrize() {
        return { name: '', kind: 'GIFT', method: 'PROBABILITY', probability: '', quantity: '', value: '', discountPercent: '', discountScopes: ['SERVICES', 'SHOP'], productId: '', redemptions: ['BRANCH'], branchIds: [], deliveryFee: 0, description: '', imageUrl: '', color: COLORS[_prizes.length % COLORS.length], instructions: '', expiresAt: null, validDays: 30, isActive: true, awarded: 0, open: true };
    }

    async function openForm(id) {
        var c = id ? await SpinWin.campaign(id) : null;
        _editing = c;
        var start = new Date(); start.setMinutes(0, 0, 0); start = new Date(+start + 3600000);
        var v = c || { startsAt: start, endsAt: new Date(+start + 7 * 86400000), maxSpins: 3, maxWins: 1, noWinProbability: 100, tryAgainLabel: 'Try again', eligibility: 'ALL', eligibleLifecycles: [], eligibleTiers: [], eligibleEmails: [], announceChannels: [], notifyChannels: ['PUSH', 'EMAIL'], expiryReminderDays: 3, prizes: [] };
        show('form');
        $('f-title').textContent = c ? 'Edit ' + c.name : 'New campaign';
        ['name', 'code', 'description', 'bannerUrl', 'termsText', 'maxSpins', 'maxWins', 'tryAgainLabel', 'eligibility', 'noWinProbability', 'expectedPlayers', 'announceTitle', 'announceMessage', 'expiryReminderDays'].forEach(function (k) { $('c-' + k).value = v[k] == null ? '' : v[k]; });
        $('c-startsAt').value = localInput(v.startsAt); $('c-endsAt').value = localInput(v.endsAt); $('c-banner-file').value = '';
        if (c) { $('c-announceTitle').placeholder = c.announceDefaults.title; $('c-announceMessage').placeholder = c.announceDefaults.message; }
        picture('c-banner-preview', v.bannerUrl);
        checks('c-lifecycles', LIFE, v.eligibleLifecycles); checks('c-tiers', TIER, v.eligibleTiers); checks('c-announce', CHANNEL, v.announceChannels); checks('c-notify', CHANNEL, v.notifyChannels);
        $('c-emails').value = v.eligibleEmails.join('\n');
        $('groups-wrap').hidden = v.eligibility !== 'GROUPS';
        $('btn-save-on').hidden = !!c && c.status !== 'DRAFT';
        _prizes = v.prizes.map(function (p) { return Object.assign({}, p, { open: false }); });
        if (!_prizes.length) _prizes.push(newPrize());
        err('f-error'); renderPrizes();
    }

    function field(i, k, label, input, hint, col) { return '<div class="' + (col || 'col-md-4') + '"><label class="form-label" for="p' + i + '-' + k + '">' + label + '</label>' + input + (hint ? '<div class="form-hint">' + hint + '</div>' : '') + '</div>'; }
    function inp(i, k, type, value, extra) { return '<input class="form-control' + (type === 'color' ? ' form-control-color w-100' : '') + '" type="' + type + '" id="p' + i + '-' + k + '" data-k="' + k + '" value="' + esc(value == null ? '' : value) + '" ' + (extra || '') + '>'; }
    function sel(i, k, map, value) { return '<select class="form-select" id="p' + i + '-' + k + '" data-k="' + k + '">' + Object.keys(map).map(function (x) { return '<option value="' + x + '"' + (x === value ? ' selected' : '') + '>' + esc(map[x]) + '</option>'; }).join('') + '</select>'; }
    function boxes(k, map, on) { return '<div data-boxes="' + k + '">' + Object.keys(map).map(function (x) { return '<label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" value="' + x + '"' + (on.indexOf(x) >= 0 ? ' checked' : '') + '><span class="form-check-label">' + esc(map[x]) + '</span></label>'; }).join('') + '</div>'; }

    function renderPrizes() {
        $('prize-forms').innerHTML = _prizes.map(function (p, i) {
            var money = p.kind === 'WALLET_CREDIT' || p.kind === 'CASHBACK';
            var how = {}; KIND_HOW[p.kind].forEach(function (k) { how[k] = k === 'DIGITAL' ? 'Online coupon' : HOW[k]; });
            var summary = '<div class="d-flex align-items-center gap-2 flex-wrap"><span style="width:14px;height:14px;border-radius:3px;background:' + esc(p.color || '#ccc') + '"></span><strong>' + esc(p.name || 'New prize') + '</strong><span class="text-secondary small">' + KIND[p.kind] + ' · ' +
                (p.method === 'AUTOMATIC' ? 'automatic' : (p.probability || 0) + '% chance') + ' · ' + (p.quantity === '' || p.quantity == null ? 'unlimited' : plural(Number(p.quantity), 'unit')) + (p.awarded ? ' · ' + count(p.awarded) + ' won' : '') + '</span>' + (p.isActive ? '' : '<span class="badge bg-secondary-lt">Off</span>') +
                '<div class="ms-auto btn-list"><button class="btn btn-sm" data-toggle-prize="' + i + '">' + (p.open ? 'Done' : 'Edit') + '</button>' + (p.awarded ? '' : '<button class="btn btn-sm btn-ghost-danger" data-remove-prize="' + i + '">Remove</button>') + '</div></div>';
            if (!p.open) return '<div class="card-body border-bottom py-3">' + summary + '</div>';
            var branches = {}; _options.branches.forEach(function (b) { branches[b.id] = b.name; });
            var f = field(i, 'name', 'Name on the wheel', inp(i, 'name', 'text', p.name, 'maxlength="60"'), '', 'col-md-5') +
                field(i, 'kind', 'Type', '<select class="form-select" id="p' + i + '-kind" data-k="kind"' + (p.awarded ? ' disabled' : '') + '>' + Object.keys(KIND).map(function (x) { return '<option value="' + x + '"' + (x === p.kind ? ' selected' : '') + '>' + KIND[x] + '</option>'; }).join('') + '</select>') +
                field(i, 'color', 'Wheel colour', inp(i, 'color', 'color', p.color || '#e91e63'), '', 'col-md-3') +
                field(i, 'method', 'How it is won', sel(i, 'method', { PROBABILITY: 'By chance', AUTOMATIC: 'Automatic' }, p.method)) +
                (p.method === 'PROBABILITY' ? field(i, 'probability', 'Chance on each spin (%)', inp(i, 'probability', 'number', p.probability, 'min="0" max="100" step="0.0001"')) : '') +
                field(i, 'quantity', 'Quantity', inp(i, 'quantity', 'number', p.quantity, 'min="' + (p.awarded || 0) + '"' + (p.method === 'PROBABILITY' ? ' placeholder="Unlimited"' : ''))) +
                field(i, 'value', money ? 'Amount to credit (₦)' : 'Cost of one to Hairlux (₦)', inp(i, 'value', 'number', p.value, 'min="0" step="0.01"'), money ? '' : 'For the cost report.');
            if (p.kind === 'DISCOUNT') f += field(i, 'discountPercent', 'Discount (%)', inp(i, 'discountPercent', 'number', p.discountPercent, 'min="1" max="100"')) + '<div class="col-md-8"><div class="form-label">Works on</div>' + boxes('discountScopes', SCOPES, p.discountScopes) + '</div>';
            if (p.kind === 'FREE_PRODUCT') { var prods = { '': 'Choose a product' }; _options.products.forEach(function (x) { prods[x.id] = x.name + ' (' + naira(x.price) + ')'; }); if (p.productId && !prods[p.productId]) prods[p.productId] = 'Current product (not on sale)'; f += field(i, 'productId', 'Shop product', sel(i, 'productId', prods, p.productId || ''), 'With a coupon, the customer pays only for delivery.', 'col-md-8'); }
            if (KIND_HOW[p.kind].length > 1) f += '<div class="col-12"><div class="form-label">How the customer can get it</div>' + boxes('redemptions', how, p.redemptions) + '</div>';
            if (p.redemptions.indexOf('BRANCH') >= 0) f += '<div class="col-12"><div class="form-label">Branches where it can be collected</div>' + boxes('branchIds', branches, p.branchIds) + '<div class="form-hint">None ticked means every branch.</div></div>';
            if (p.redemptions.indexOf('DELIVERY') >= 0) f += field(i, 'deliveryFee', 'Delivery charge (₦)', inp(i, 'deliveryFee', 'number', p.deliveryFee, 'min="0"'), 'Taken from the customer\'s wallet. 0 = free.');
            if (!money) f += field(i, 'validDays', 'Days to claim or use it', inp(i, 'validDays', 'number', p.validDays, 'min="1" max="730" placeholder="No limit"'), 'Counted from the win.') + field(i, 'expiresAt', 'Or last date', inp(i, 'expiresAt', 'datetime-local', localInput(p.expiresAt)), 'The earlier of the two counts.');
            f += field(i, 'image', 'Picture', '<input type="file" class="form-control" id="p' + i + '-image" data-picture accept="image/png,image/jpeg,image/webp,image/gif">' + (p.imageUrl ? '<img src="' + esc(p.imageUrl) + '" alt="" class="mt-2" style="max-height:60px;border-radius:6px">' : ''), '', 'col-md-6') +
                field(i, 'description', 'Description', inp(i, 'description', 'text', p.description, 'maxlength="500"'), '', 'col-md-6') +
                field(i, 'instructions', 'Instructions for the winner', inp(i, 'instructions', 'text', p.instructions, 'maxlength="500"'), '', 'col-12') +
                '<div class="col-12"><label class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" data-k="isActive"' + (p.isActive ? ' checked' : '') + '><span class="form-check-label">On the wheel</span></label></div>';
            return '<div class="card-body border-bottom" data-prize="' + i + '">' + summary + '<div class="row g-3 mt-1">' + f + '</div></div>';
        }).join('');
        total();
    }
    function total() {
        var on = _prizes.filter(function (p) { return p.isActive; });
        var sum = on.filter(function (p) { return p.method === 'PROBABILITY'; }).reduce(function (n, p) { return n + Number(p.probability || 0); }, 0);
        var t = Math.round((sum + Number($('c-noWinProbability').value || 0)) * 1e4) / 1e4;
        $('chance-total').className = 'fw-semibold ' + (t === 100 ? 'text-green' : 'text-danger');
        $('chance-total').innerHTML = 'Total: ' + t + '%' + (t === 100 ? '' : ' (must be 100%) <button class="btn btn-sm ms-2" id="btn-fill">Fix "no win"</button>');
        $('expected-wrap').hidden = !on.some(function (p) { return p.method === 'AUTOMATIC'; });
    }

    function payload() {
        var g = function (k) { return $('c-' + k).value.trim(); };
        if (!g('startsAt') || !g('endsAt')) throw new Error('Enter when the campaign starts and ends.');
        var groups = g('eligibility') === 'GROUPS';
        return {
            name: g('name'), code: g('code'), description: g('description'), bannerUrl: g('bannerUrl'), termsText: g('termsText'), startsAt: new Date(g('startsAt')).toISOString(), endsAt: new Date(g('endsAt')).toISOString(),
            maxSpins: Number(g('maxSpins')), maxWins: Number(g('maxWins') || 1), noWinProbability: Number(g('noWinProbability') || 0), expectedPlayers: g('expectedPlayers'), eligibility: g('eligibility'),
            eligibleLifecycles: groups ? ticked('c-lifecycles') : [], eligibleTiers: groups ? ticked('c-tiers') : [], eligibleEmails: groups ? g('emails').split(/[\s,;]+/).filter(Boolean) : [],
            tryAgainLabel: g('tryAgainLabel') || 'Try again', announceChannels: ticked('c-announce'), announceTitle: g('announceTitle'), announceMessage: g('announceMessage'), notifyChannels: ticked('c-notify'), expiryReminderDays: Number(g('expiryReminderDays') || 0),
            prizes: _prizes.map(function (p) {
                return {
                    id: p.id || undefined, name: p.name, kind: p.kind, method: p.method, probability: p.method === 'PROBABILITY' ? Number(p.probability || 0) : null, quantity: p.quantity === '' ? null : p.quantity, value: Number(p.value || 0),
                    discountPercent: p.kind === 'DISCOUNT' ? p.discountPercent : null, discountScopes: p.discountScopes, productId: p.kind === 'FREE_PRODUCT' && p.productId ? p.productId : null, redemptions: p.redemptions, branchIds: p.branchIds, deliveryFee: Number(p.deliveryFee || 0),
                    description: p.description, imageUrl: p.imageUrl, color: p.color, instructions: p.instructions, expiresAt: p.expiresAt || null, validDays: p.validDays, isActive: p.isActive,
                };
            }),
        };
    }
    async function save(on) {
        var p = payload();
        var c = _editing ? await SpinWin.save(_editing.id, p) : await SpinWin.create(p);
        _editing = c; // a second try after an error updates it, instead of making another
        if (on && c.problems.length) { await openForm(c.id); err('f-error', 'Saved as a draft, but it can\'t be switched on yet: ' + c.problems.join(' ')); return; }
        await openCampaign(c.id);
        if (!c.problems.length) showAlert('Saved.', 'success');
        if (on) setTimeout(function () { switchOn(_current, null); }, 0);
    }

    // ── Prizes won ───────────────────────────────────────────────────────
    function winQuery(page, limit) { return { page: page, limit: limit, search: $('w-search').value.trim(), campaignId: $('w-campaign').value, status: $('w-status').value, redemption: $('w-redemption').value }; }
    async function loadWins() {
        try {
            var r = await SpinWin.wins(winQuery(_w.page, 25)); _w.meta = r.meta;
            $('w-body').innerHTML = r.data.length ? r.data.map(function (w) {
                return '<tr><td>' + esc(w.prizeName) + '<div class="small text-secondary"><span class="font-monospace">' + esc(w.code) + '</span> · ' + esc(w.campaign.name) + '</div></td><td>' + esc(w.customer.name) + '<div class="small text-secondary">' + esc(w.customer.phone || w.customer.email) + '</div></td><td class="small">' + dt(w.wonAt) + '</td><td class="small">' + (w.redemption ? HOW[w.redemption] : '-') + (w.branch ? '<div class="text-secondary">' + esc(w.branch.name) + '</div>' : '') + '</td><td>' + badge(WIN, w.status) + '</td><td class="small">' + day(w.expiresAt) + '</td><td class="text-end"><button class="btn btn-sm" data-win="' + w.id + '">Open</button></td></tr>';
            }).join('') : empty(7, 'No prizes here.');
            pager('w', r.meta, 'prize');
        } catch (e) { $('w-body').innerHTML = empty(7, e.message, true); }
    }
    function branchSelect(id, w) {
        var list = _options.branches.filter(function (b) { return (!w.branchIds.length || w.branchIds.indexOf(b.id) >= 0) && (!_options.myBranchIds || _options.myBranchIds.indexOf(b.id) >= 0); });
        var pick = w.branch && list.some(function (b) { return b.id === w.branch.id; }) ? w.branch.id : list.length === 1 ? list[0].id : '';
        return '<select class="form-select" id="' + id + '"><option value="">Choose a branch</option>' + list.map(function (b) { return '<option value="' + b.id + '"' + (b.id === pick ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('') + '</select>';
    }
    function winFacts(w) {
        var row = function (k, v) { return v ? '<div class="datagrid-item"><div class="datagrid-title">' + k + '</div><div class="datagrid-content">' + v + '</div></div>' : ''; };
        return '<div class="datagrid mb-3">' + row('Prize', esc(w.prizeName)) + row('Status', badge(WIN, w.status)) + row('Customer', esc(w.customer.name) + '<div class="small text-secondary">' + esc(w.customer.phone || '') + ' ' + esc(w.customer.email) + '</div>') + row('Campaign', esc(w.campaign.name)) + row('Prize code', '<span class="font-monospace">' + esc(w.code) + '</span>') +
            row('How', w.redemption ? HOW[w.redemption] : 'Customer has not chosen yet') + row('Branch', w.branch && esc(w.branch.name)) + row('Coupon', w.coupon && '<span class="font-monospace">' + esc(w.coupon) + '</span>') + row('Expires', w.expiresAt && dt(w.expiresAt)) +
            (w.delivery ? row('Deliver to', esc(w.delivery.name) + ', ' + esc(w.delivery.phone) + '<div class="small">' + esc([w.delivery.address, w.delivery.city, w.delivery.state].filter(Boolean).join(', ')) + '</div>') + row('Delivery paid', naira(w.delivery.fee)) + row('Tracking', esc(w.trackingInfo)) : '') + '</div>';
    }
    async function openWin(id) {
        var w = await SpinWin.win(id), buttons = [], form = '';
        var after = async function () { await openWin(id); loadWins(); };
        if (can(P.fulfil)) {
            if (w.nextSteps.indexOf('READY') >= 0) form += '<div class="mb-3"><label class="form-label" for="x-branch">Branch where it is ready</label>' + branchSelect('x-branch', w) + '</div>';
            if (w.nextSteps.indexOf('OUT_FOR_DELIVERY') >= 0) form += '<div class="mb-3"><label class="form-label" for="x-track">Rider or tracking details (the customer sees this)</label><input class="form-control" id="x-track" maxlength="300"></div>';
            w.nextSteps.forEach(function (s) {
                buttons.push({ label: STEP[s], run: async function () {
                    var p = { status: s };
                    if (s === 'READY') { if (!$('x-branch').value) throw new Error('Choose the branch.'); p.branchId = $('x-branch').value; }
                    if (s === 'OUT_FOR_DELIVERY' && $('x-track').value.trim()) p.trackingInfo = $('x-track').value.trim();
                    await SpinWin.advance(id, p); await after();
                } });
            });
        }
        if (can(P.manage) && w.canCancel) {
            form += '<details><summary class="text-danger">Cancel this prize</summary><div class="mt-2"><label class="form-label" for="x-reason">Reason</label><div class="input-group"><input class="form-control" id="x-reason" maxlength="300"><button class="btn btn-outline-danger" id="x-cancel">Cancel prize</button></div><div class="form-hint">The customer loses it, it goes back into the campaign, and any delivery charge is returned.</div></div></details>';
        }
        dialog('Prize won', winFacts(w) + form + '<h4 class="mt-3">History</h4><ul class="list-unstyled small mb-0">' + w.history.map(function (h) { return '<li class="mb-1">' + badge(WIN, h.status) + ' ' + dt(h.at) + (h.note ? ' · ' + esc(h.note) : '') + (h.by ? ' <span class="text-secondary">by ' + esc(h.by) + '</span>' : '') + '</li>'; }).join('') + '</ul>', buttons);
        if ($('x-cancel')) $('x-cancel').addEventListener('click', function () {
            if (!$('x-reason').value.trim()) return err('m-error', 'Say why.');
            if (confirm('Cancel "' + w.prizeName + '" for ' + w.customer.name + '?')) run(this, async function () { await SpinWin.cancel(id, $('x-reason').value.trim()); await after(); }, 'm-error');
        });
    }

    // ── Hand over ────────────────────────────────────────────────────────
    var WHY = { REDEEMED: 'This prize has already been given to the customer.', DELIVERED: 'This prize has already been delivered.', EXPIRED: 'This prize has expired.', CANCELLED: 'This prize was cancelled.' };
    async function check() {
        var code = $('r-code').value.trim(); if (!code) return;
        $('r-result').innerHTML = '';
        try {
            var w = await SpinWin.lookup(code);
            var ok = w.canCollect;
            $('r-result').innerHTML = '<div class="alert ' + (ok ? 'alert-success' : 'alert-danger') + '">' + esc(ok ? 'Valid prize. Check the customer\'s name, then hand it over.' : WHY[w.status] || (w.redemption === 'DELIVERY' ? 'The customer asked for home delivery of this prize.' : 'This prize is not collected at a branch.')) + '</div>' + winFacts(w) +
                (ok ? '<label class="form-label" for="r-branch">Branch handing it over</label>' + branchSelect('r-branch', w) + '<button class="btn btn-success w-100 mt-3" id="r-give">Hand over the prize</button><div class="alert alert-danger mt-3" id="r-error" hidden></div>' : '');
            if (ok) $('r-give').addEventListener('click', function () {
                run(this, async function () {
                    if (!$('r-branch').value) throw new Error('Choose the branch.');
                    var d = await SpinWin.redeem({ code: w.code, branchId: $('r-branch').value });
                    $('r-result').innerHTML = '<div class="alert alert-success"><strong>Done.</strong> ' + esc(d.prizeName) + ' given to ' + esc(d.customer.name) + '.</div>';
                    $('r-code').value = ''; $('r-code').focus();
                }, 'r-error');
            });
        } catch (e) { $('r-result').innerHTML = '<div class="alert alert-danger">' + esc(e.message) + '</div>'; }
    }
    var _camera = null;
    async function toggleCamera() {
        if (_camera) return stopCamera();
        if (typeof Html5Qrcode === 'undefined') return showAlert('The camera scanner could not load. Reload the page.');
        $('r-camera-wrap').hidden = false;
        try {
            _camera = new Html5Qrcode('r-camera', { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false });
            await _camera.start({ facingMode: 'environment' }, { fps: 10, qrbox: function (w, h) { var s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } }, function (text) { $('r-code').value = String(text).trim().slice(0, 60); stopCamera(); check(); }, function () { /* nothing in this frame */ });
            $('r-camera-btn').textContent = 'Stop camera';
        } catch (e) {
            _camera = null; $('r-camera-wrap').hidden = true;
            showAlert(/NotAllowed|Permission|denied/i.test(String(e && e.message || e)) ? 'Allow the camera for this site in the browser settings, then try again.' : 'The camera could not start. It needs the admin to be opened over https.');
        }
    }
    async function stopCamera() {
        var cam = _camera; _camera = null;
        try { if (cam) { await cam.stop(); cam.clear(); } } catch (e) { /* already stopped */ }
        $('r-camera-wrap').hidden = true; $('r-camera-btn').textContent = 'Scan with the camera';
    }

    // ── Events ───────────────────────────────────────────────────────────
    document.addEventListener('click', function (e) {
        var t = e.target.closest('[data-tab],[data-open],[data-edit],[data-back],[data-act],[data-player],[data-win],[data-toggle-prize],[data-remove-prize],[data-clear-banner],#btn-fill'); if (!t) return;
        var d = t.dataset, go = function (fn) { fn().catch(function (x) { showAlert(x.message); }); };
        if (t.tagName === 'A') e.preventDefault();
        if (d.tab) openTab(d.tab);
        else if (d.open) go(function () { return openCampaign(d.open); });
        else if (d.edit) go(function () { return openForm(d.edit); });
        else if ('back' in d) openTab('campaigns');
        else if (d.act) go(function () { return Promise.resolve(act(d.act, t)); });
        else if (d.player) go(function () { return openPlayer(d.player); });
        else if (d.win) go(function () { return openWin(d.win); });
        else if (d.togglePrize) { _prizes[d.togglePrize].open = !_prizes[d.togglePrize].open; renderPrizes(); }
        else if (d.removePrize) { _prizes.splice(Number(d.removePrize), 1); renderPrizes(); }
        else if ('clearBanner' in d) { $('c-bannerUrl').value = ''; picture('c-banner-preview', ''); }
        else if (t.id === 'btn-fill') { var sum = _prizes.filter(function (p) { return p.isActive && p.method === 'PROBABILITY'; }).reduce(function (n, p) { return n + Number(p.probability || 0); }, 0); $('c-noWinProbability').value = Math.max(0, Math.round((100 - sum) * 1e4) / 1e4); total(); }
    });
    $('prize-forms').addEventListener('input', function (e) {
        var box = e.target.closest('[data-prize]'); if (!box) return;
        var p = _prizes[box.dataset.prize], k = e.target.dataset.k;
        if (k && k !== 'isActive') p[k] = k === 'expiresAt' ? (e.target.value ? new Date(e.target.value).toISOString() : null) : e.target.value;
        if (k === 'probability') total();
    });
    $('prize-forms').addEventListener('change', async function (e) {
        var box = e.target.closest('[data-prize]'); if (!box) return;
        var p = _prizes[box.dataset.prize], k = e.target.dataset.k, group = e.target.closest('[data-boxes]');
        if (group) { p[group.dataset.boxes] = ticked(group); if (group.dataset.boxes === 'redemptions') renderPrizes(); }
        else if (k === 'isActive') { p.isActive = e.target.checked; total(); }
        else if (k === 'kind') { p.redemptions = KIND_HOW[p.kind].slice(0, 1); renderPrizes(); }
        else if (k === 'method') renderPrizes();
        else if ('picture' in e.target.dataset && e.target.files[0]) { try { p.imageUrl = (await SpinWin.uploadImage(e.target.files[0])).url; renderPrizes(); } catch (x) { err('f-error', x.message); } }
    });
    $('c-noWinProbability').addEventListener('input', total);
    $('c-eligibility').addEventListener('change', function () { $('groups-wrap').hidden = this.value !== 'GROUPS'; });
    $('c-banner-file').addEventListener('change', async function () { if (!this.files[0]) return; try { var u = (await SpinWin.uploadImage(this.files[0])).url; $('c-bannerUrl').value = u; picture('c-banner-preview', u); } catch (e) { err('f-error', e.message); } });
    $('btn-new').addEventListener('click', function () { openForm(null).catch(function (e) { showAlert(e.message); }); });
    $('btn-add-prize').addEventListener('click', function () { _prizes.push(newPrize()); renderPrizes(); });
    $('btn-save').addEventListener('click', function () { run(this, function () { return save(false); }, 'f-error'); });
    $('btn-save-on').addEventListener('click', function () { run(this, function () { return save(true); }, 'f-error'); });
    function later(fn) { return function () { clearTimeout(_timer); _timer = setTimeout(fn, 300); }; }
    $('pl-search').addEventListener('input', later(function () { _pl.page = 1; loadPlayers(); }));
    $('pl-show').addEventListener('change', function () { _pl.page = 1; loadPlayers(); });
    $('pl-prev').addEventListener('click', function () { _pl.page--; loadPlayers(); }); $('pl-next').addEventListener('click', function () { _pl.page++; loadPlayers(); });
    $('w-search').addEventListener('input', later(function () { _w.page = 1; loadWins(); }));
    ['w-campaign', 'w-status', 'w-redemption'].forEach(function (id) { $(id).addEventListener('change', function () { _w.page = 1; loadWins(); }); });
    $('w-prev').addEventListener('click', function () { _w.page--; loadWins(); }); $('w-next').addEventListener('click', function () { _w.page++; loadWins(); });
    $('r-check').addEventListener('click', check);
    $('r-code').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); check(); } });
    $('r-camera-btn').addEventListener('click', toggleCamera);

    $('btn-players-csv').addEventListener('click', function () {
        run(this, async function () {
            var rows = await allPages(function (p) { return SpinWin.players(_current.id, playerQuery(p, 1000)); });
            csv('spin-win-players', [['Customer', 'Email', 'Phone', 'Spins', 'Wins', 'Joined', 'Accounts on this network', 'Blocked']].concat(rows.map(function (p) { return [p.customer.name, p.customer.email, p.customer.phone, p.spinsUsed, p.wins, dt(p.joinedAt), p.sameNetwork, p.blockedReason || '']; })));
        });
    });
    $('btn-wins-csv').addEventListener('click', function () {
        run(this, async function () {
            var rows = await allPages(function (p) { return SpinWin.wins(winQuery(p, 1000)); });
            csv('spin-win-prizes', [['Prize code', 'Campaign', 'Prize', 'Type', 'Customer', 'Email', 'Phone', 'Won', 'How', 'Branch', 'Status', 'Expires', 'Redeemed', 'Est. cost']].concat(rows.map(function (w) { return [w.code, w.campaign.name, w.prizeName, KIND[w.kind], w.customer.name, w.customer.email, w.customer.phone, dt(w.wonAt), HOW[w.redemption] || '', w.branch && w.branch.name, (WIN[w.status] || [w.status])[0], w.expiresAt ? dt(w.expiresAt) : '', w.redeemedAt ? dt(w.redeemedAt) : '', w.cost]; })));
        });
    });
    $('btn-report-csv').addEventListener('click', function () {
        var r = _report, t = r.totals;
        csv('spin-win-report-' + r.campaign.code, [['Campaign', r.campaign.name], ['Code', r.campaign.code], ['Starts', dt(r.campaign.startsAt)], ['Ends', dt(r.campaign.endsAt)], ['Players', t.players], ['Spins', t.spins], ['Winners', t.winners], ['Prizes won', t.awarded], ['Given or used', t.given], ['Still open', t.open], ['Expired', t.expired], ['Cancelled', t.cancelled], ['Redemption rate %', t.redemptionRate], ['Estimated cost', t.estimatedCost], ['Delivery charges collected', t.deliveryFeesCollected], [],
            ['Prize', 'Type', 'Quantity', 'Won', 'Left', 'Given or used', 'Still open', 'Expired', 'Redemption rate %', 'Estimated cost']].concat(r.prizes.map(function (p) { return [p.name, KIND[p.kind], p.quantity === null ? 'Unlimited' : p.quantity, p.awarded, p.left, p.given, p.open, p.expired, p.redemptionRate, p.costGiven + p.costOpen]; }), [[], ['Day', 'Players', 'Spins', 'Wins']], r.days.map(function (d) { return [d.day, d.players, d.spins, d.wins]; })));
    });

    document.addEventListener('DOMContentLoaded', async function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        document.querySelectorAll('[data-perm]').forEach(function (el) { if (!can(el.dataset.perm)) el.hidden = true; });
        $('w-status').innerHTML = '<option value="">Any status</option>' + Object.keys(WIN).map(function (k) { return '<option value="' + k + '">' + WIN[k][0] + '</option>'; }).join('');
        try { _options = await SpinWin.options(); } catch (e) { showAlert(e.message); }
        await loadCampaigns();
        var q = new URLSearchParams(location.search);
        if (q.get('tab')) openTab(q.get('tab'));
    });
})();
