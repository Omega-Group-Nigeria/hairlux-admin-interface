/**
 * Mart till (mart-till.html): sell at the Hairlux Mart counter.
 * Works with a USB/Bluetooth barcode scanner (it types the code and presses
 * Enter into the scan box). Prices always come from the server; a sale is
 * sent with an idempotency key so a retry after a dropped connection can't
 * record it twice. Needs the mart:sell permission (admin or staff role).
 * Requires: auth.js, rbac.js, mart.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var PAY = { CASH: 'Cash', TRANSFER: 'Transfer', CARD: 'Card (POS)' };
    var cart = [];            // [{ product, qty }]
    var pay = 'CASH';
    var saleKey = null;       // idempotency key for the sale being paid
    var lastSale = null;
    var busy = false;
    var results = [];

    function $(id) { return document.getElementById(id); }
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function money(n) { return '₦' + Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
    function dt(v) { return new Date(v).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }); }
    function modal(id) { return bootstrap.Modal.getOrCreateInstance($(id)); }
    function newKey() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'k' + Date.now() + Math.random().toString(36).slice(2); }
    function beep(ok) {
        try {
            var ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
            var o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.value = ok ? 1200 : 300; g.gain.value = 0.08;
            o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (ok ? 0.08 : 0.3));
        } catch (_) { /* no sound */ }
    }
    function msg(text, ok) { $('scan-msg').innerHTML = text ? '<span class="' + (ok ? 'text-green' : 'text-red') + '">' + esc(text) + '</span>' : ''; }
    function focusScan() { if (!document.querySelector('.modal.show')) $('scan').focus(); }

    // ── Cart ─────────────────────────────────────────────────────────────
    function totals() {
        var subtotal = cart.reduce(function (s, l) { return s + l.qty * l.product.sellingPrice; }, 0);
        var discount = Math.min(Math.max(Number($('discount').value) || 0, 0), subtotal);
        return { subtotal: Math.round(subtotal * 100) / 100, discount: discount, total: Math.round((subtotal - discount) * 100) / 100 };
    }
    function cartChanged() { saleKey = null; render(); }
    function add(p, qty) {
        var line = cart.find(function (l) { return l.product.id === p.id; });
        var want = (line ? line.qty : 0) + (qty || 1);
        if (want > p.stock) {
            beep(false);
            msg(p.stock <= 0 ? p.name + ' is out of stock.' : 'Only ' + p.stock + ' of ' + p.name + ' in stock.');
            return;
        }
        if (line) { line.qty = want; line.product = p; } else cart.push({ product: p, qty: qty || 1 });
        beep(true);
        msg('Added ' + p.name + ' · ' + money(p.sellingPrice), true);
        cartChanged();
    }
    function render() {
        $('cart').innerHTML = cart.length ? cart.map(function (l, i) {
            var short = l.qty > l.product.stock;
            return '<tr' + (short ? ' class="table-danger"' : '') + '><td><div class="fw-semibold">' + esc(l.product.name) + '</div><div class="small text-secondary">' + esc(l.product.barcode || l.product.sku) + ' · ' + l.product.stock + ' in stock</div></td>' +
                '<td class="text-end">' + money(l.product.sellingPrice) + '</td>' +
                '<td class="text-center text-nowrap"><button class="btn btn-sm btn-icon" data-dec="' + i + '">−</button> <input type="number" class="form-control form-control-sm d-inline-block qty-input text-center" min="1" data-qty="' + i + '" value="' + l.qty + '"> <button class="btn btn-sm btn-icon" data-inc="' + i + '">+</button></td>' +
                '<td class="text-end fw-semibold">' + money(l.qty * l.product.sellingPrice) + '</td>' +
                '<td><button class="btn btn-sm btn-ghost-danger" data-del="' + i + '" title="Remove">✕</button></td></tr>';
        }).join('') : '<tr><td colspan="5" class="text-center text-secondary py-5">Scan an item to start a sale.</td></tr>';
        var t = totals();
        var items = cart.reduce(function (s, l) { return s + l.qty; }, 0);
        $('subtotal-line').textContent = items ? items + ' item' + (items === 1 ? '' : 's') + ' · subtotal ' + money(t.subtotal) + (t.discount ? ' · discount ' + money(t.discount) : '') : '';
        $('total').textContent = money(t.total);
        updateChange();
        $('btn-pay').disabled = !cart.length || busy;
    }
    function updateChange() {
        var t = totals(), given = Number($('tendered').value);
        if (pay !== 'CASH' || $('tendered').value === '') { $('change').textContent = '-'; $('change').className = 'form-control-plaintext fw-bold fs-3'; return; }
        var c = Math.round((given - t.total) * 100) / 100;
        $('change').textContent = c < 0 ? 'Short ' + money(-c) : money(c);
        $('change').className = 'form-control-plaintext fw-bold fs-3 ' + (c < 0 ? 'text-red' : 'text-green');
    }
    $('cart').addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        var i;
        if ((i = b.dataset.inc) != null) { var l = cart[i]; if (l.qty + 1 > l.product.stock) { beep(false); msg('Only ' + l.product.stock + ' of ' + l.product.name + ' in stock.'); } else { l.qty++; cartChanged(); } }
        else if ((i = b.dataset.dec) != null) { if (cart[i].qty > 1) { cart[i].qty--; cartChanged(); } }
        else if ((i = b.dataset.del) != null) { cart.splice(Number(i), 1); cartChanged(); }
        focusScan();
    });
    $('cart').addEventListener('change', function (e) {
        var i = e.target.dataset.qty; if (i == null) return;
        var q = Math.max(1, parseInt(e.target.value, 10) || 1), l = cart[i];
        if (q > l.product.stock) { beep(false); msg('Only ' + l.product.stock + ' of ' + l.product.name + ' in stock.'); q = Math.max(1, l.product.stock); }
        l.qty = q; cartChanged();
    });
    $('btn-clear').addEventListener('click', function () {
        if (cart.length && !confirm('Clear this sale?')) return;
        resetSale(); focusScan();
    });
    function resetSale() {
        cart = []; saleKey = null;
        ['discount', 'tendered', 'payref', 'cust-name', 'cust-phone', 'note'].forEach(function (id) { $(id).value = ''; });
        setPay('CASH'); $('sale-error').hidden = true; msg('');
        render();
    }
    $('discount').addEventListener('input', function () { saleKey = null; render(); });
    $('tendered').addEventListener('input', updateChange);

    // ── Scan & search ────────────────────────────────────────────────────
    async function scan() {
        var code = $('scan').value.trim(); $('scan').value = '';
        if (!code) return;
        // "3*CODE" adds three at once.
        var m = /^(\d{1,3})\*(.+)$/.exec(code), qty = 1;
        if (m) { qty = parseInt(m[1], 10); code = m[2]; }
        try { add(await Mart.till.byCode(code), qty); }
        catch (e) { beep(false); msg(e.message); }
    }
    $('scan').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); scan(); } });

    var searchTimer;
    $('search').addEventListener('input', function () {
        clearTimeout(searchTimer);
        var q = this.value.trim();
        if (q.length < 2) { $('results').innerHTML = ''; return; }
        searchTimer = setTimeout(async function () {
            try {
                results = await Mart.till.search(q);
                $('results').innerHTML = results.length ? results.map(function (p, i) {
                    return '<a href="#" class="list-group-item list-group-item-action d-flex align-items-center' + (p.stock <= 0 ? ' text-secondary' : '') + '" data-pick="' + i + '">' +
                        (p.imageUrl ? '<img src="' + esc(p.imageUrl) + '" class="rounded me-2" style="width:36px;height:36px;object-fit:cover">' : '') +
                        '<div class="flex-fill"><div>' + esc(p.name) + '</div><div class="small text-secondary">' + esc(p.sku) + ' · ' + (p.stock <= 0 ? 'out of stock' : p.stock + ' in stock') + '</div></div><div class="fw-semibold">' + money(p.sellingPrice) + '</div></a>';
                }).join('') : '<div class="text-secondary small p-2">Nothing found.</div>';
            } catch (e) { $('results').innerHTML = '<div class="text-danger small p-2">' + esc(e.message) + '</div>'; }
        }, 250);
    });
    $('search').addEventListener('keydown', function (e) { if (e.key === 'Enter' && results.length === 1) { e.preventDefault(); add(results[0], 1); } });
    $('results').addEventListener('click', function (e) {
        var a = e.target.closest('[data-pick]'); if (!a) return;
        e.preventDefault(); add(results[Number(a.dataset.pick)], 1); focusScan();
    });

    // A scan while the cursor is elsewhere (not in a text box) still lands in the scan box.
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { focusScan(); return; }
        if (e.key === 'F9') { e.preventDefault(); if (!$('btn-pay').disabled) complete(); return; }
        var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
        if (!typing && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('.modal.show')) $('scan').focus();
    });

    // ── Payment ──────────────────────────────────────────────────────────
    function setPay(m) {
        pay = m; saleKey = null;
        document.querySelectorAll('[data-pay]').forEach(function (b) { b.classList.toggle('active', b.dataset.pay === m); });
        $('cash-row').hidden = m !== 'CASH';
        $('ref-row').hidden = m === 'CASH';
        updateChange();
    }
    document.querySelectorAll('[data-pay]').forEach(function (b) { b.addEventListener('click', function () { setPay(b.dataset.pay); if (pay === 'CASH') $('tendered').focus(); }); });

    async function complete() {
        if (busy || !cart.length) return;
        var t = totals();
        $('sale-error').hidden = true;
        if (pay === 'CASH' && $('tendered').value !== '' && Number($('tendered').value) < t.total) {
            $('sale-error').textContent = 'Cash given is less than the total.'; $('sale-error').hidden = false; return;
        }
        if (!saleKey) saleKey = newKey();
        busy = true; render();
        $('btn-pay').textContent = 'Saving...';
        try {
            var sale = await Mart.till.sell({
                idempotencyKey: saleKey,
                lines: cart.map(function (l) { return { productId: l.product.id, quantity: l.qty }; }),
                paymentMethod: pay,
                discount: t.discount || undefined,
                amountTendered: pay === 'CASH' && $('tendered').value !== '' ? Number($('tendered').value) : undefined,
                paymentReference: pay !== 'CASH' ? ($('payref').value.trim() || undefined) : undefined,
                customerName: $('cust-name').value.trim() || undefined,
                customerPhone: $('cust-phone').value.trim() || undefined,
                note: $('note').value.trim() || undefined,
            });
            lastSale = sale;
            showDone(sale);
            resetSale();
        } catch (e) {
            // Keep the same key: retrying after a lost reply returns the sale already made.
            $('sale-error').textContent = e.message + (/stock|out of/i.test(e.message) ? ' Refresh the item by scanning it again.' : '');
            $('sale-error').hidden = false;
            beep(false);
        } finally {
            busy = false; $('btn-pay').textContent = 'Complete sale'; render();
        }
    }
    $('btn-pay').addEventListener('click', complete);

    function receiptHtml(s) {
        var row = function (a, b, bold) { return '<div style="display:flex' + (bold ? ';font-weight:bold' : '') + '"><span>' + a + '</span><span style="margin-left:auto">' + b + '</span></div>'; };
        return '<div style="text-align:center;font-weight:bold">HAIRLUX MART</div><div style="text-align:center">Receipt ' + esc(s.receiptNumber) + '</div><div style="text-align:center;margin-bottom:6px">' + dt(s.createdAt) + '</div>' +
            s.lines.map(function (l) { return '<div>' + esc(l.productName) + '</div>' + row('&nbsp;&nbsp;' + l.quantity + ' × ' + money(l.unitPrice), money(l.lineTotal)); }).join('') +
            '<hr style="border:0;border-top:1px dashed #999">' + row('Subtotal', money(s.subtotal)) + (s.discount ? row('Discount', '-' + money(s.discount)) : '') + row('TOTAL', money(s.total), true) +
            row('Paid by', PAY[s.paymentMethod] || s.paymentMethod) +
            (s.amountTendered != null ? row('Cash given', money(s.amountTendered)) + row('Change', money(s.changeGiven)) : '') +
            (s.paymentReference ? row('Reference', esc(s.paymentReference)) : '') +
            '<div style="margin-top:6px">Served by ' + esc(s.soldBy || '-') + '</div>' +
            (s.status === 'VOIDED' ? '<div style="font-weight:bold;margin-top:4px">VOIDED</div>' : '') +
            '<div style="text-align:center;margin-top:8px">Thank you for shopping with Hairlux</div>';
    }
    function showDone(s) {
        $('done-body').innerHTML = '<div class="text-center mb-3"><div class="text-green fs-1">✓</div><div class="fw-bold">Sale recorded</div><div class="text-secondary small">' + esc(s.receiptNumber) + '</div></div>' +
            '<div class="text-center fs-2 fw-bold">' + money(s.total) + '</div>' +
            (s.changeGiven != null ? '<div class="text-center mt-2 fs-3">Change: <span class="fw-bold text-green">' + money(s.changeGiven) + '</span></div>' : '<div class="text-center text-secondary">' + esc(PAY[s.paymentMethod]) + '</div>');
        modal('m-done').show();
        setTimeout(function () { $('btn-next-sale').focus(); }, 300);
    }
    function printReceipt(s) { $('print-area').innerHTML = receiptHtml(s); window.print(); }
    $('btn-print').addEventListener('click', function () { if (lastSale) printReceipt(lastSale); });
    $('btn-next-sale').addEventListener('click', function () { modal('m-done').hide(); });
    $('m-done').addEventListener('hidden.bs.modal', focusScan);
    $('m-mine').addEventListener('hidden.bs.modal', focusScan);

    // ── My sales today ───────────────────────────────────────────────────
    $('btn-my-sales').addEventListener('click', async function () {
        $('mine-body').innerHTML = '<div class="text-secondary">Loading...</div>';
        modal('m-mine').show();
        try {
            var res = await Mart.till.mySales({ limit: 200 });
            var m = res.meta;
            $('mine-body').innerHTML = '<div class="mb-3"><span class="fw-semibold">' + m.completedSales + ' sale' + (m.completedSales === 1 ? '' : 's') + '</span> · ' + money(m.salesTotal) + '</div>' +
                (res.data.length ? '<table class="table table-sm"><thead><tr><th>Receipt</th><th>Time</th><th>Payment</th><th class="text-end">Total</th><th></th></tr></thead><tbody>' +
                    res.data.map(function (s) {
                        return '<tr' + (s.status === 'VOIDED' ? ' class="text-secondary"' : '') + '><td class="font-monospace">' + esc(s.receiptNumber) + (s.status === 'VOIDED' ? ' <span class="badge bg-red-lt">Voided</span>' : '') + '</td><td>' + dt(s.createdAt) + '</td><td>' + esc(PAY[s.paymentMethod]) + '</td><td class="text-end">' + money(s.total) + '</td>' +
                            '<td class="text-end"><button class="btn btn-sm" data-reprint="' + esc(s.id) + '">Print</button></td></tr>';
                    }).join('') + '</tbody></table>' : '<div class="text-secondary">No sales yet today.</div>') +
                '<div class="small text-secondary">To void a sale, ask a manager (it needs the void permission in the back office).</div>';
        } catch (e) { $('mine-body').innerHTML = '<div class="text-danger">' + esc(e.message) + '</div>'; }
    });
    $('mine-body').addEventListener('click', async function (e) {
        var b = e.target.closest('[data-reprint]'); if (!b) return;
        try { printReceipt(await Mart.till.receipt(b.dataset.reprint)); } catch (er) { alert(er.message); }
    });

    // ── Start ────────────────────────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', async function () {
        await Auth.requireAuth();
        if (!Auth.isLoggedIn()) return;
        var me = await RBAC.fetchMe();
        if (me) $('who').textContent = [me.firstName, me.lastName].filter(Boolean).join(' ');
        if (!RBAC.can('mart:sell')) {
            $('blocked').innerHTML = 'Your account can\'t use the Mart till. Ask an administrator to give your role the <b>Use the mart till</b> permission.';
            $('blocked').hidden = false; $('till').hidden = true; $('btn-my-sales').hidden = true;
        }
        $('link-back').hidden = !RBAC.can('mart:read');
        $('link-portal').hidden = RBAC.getRole() !== 'STAFF';
        render(); focusScan();
    });
    window.addEventListener('beforeunload', function (e) { if (cart.length) { e.preventDefault(); e.returnValue = ''; } });
})();
