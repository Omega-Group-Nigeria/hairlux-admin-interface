/**
 * Mart page (mart.html): the Hairlux Mart physical store back office.
 * Overview, products (barcode labels), restocks, suppliers, stock counts,
 * sales (receipts and voids), stock history and reports.
 * Requires: auth.js, rbac.js, mart.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var P = { read: 'mart:read', manage: 'mart:manage', sell: 'mart:sell', void: 'mart:void' };
    var TYPE = {
        RESTOCK: ['Restock', 'bg-green-lt'], SALE: ['Sale', 'bg-blue-lt'], SALE_VOID: ['Voided sale', 'bg-purple-lt'],
        ADJUSTMENT: ['Adjustment', 'bg-orange-lt'], COUNT: ['Stock count', 'bg-cyan-lt'],
    };
    var REASON = {
        DAMAGED: 'Damaged', EXPIRED: 'Expired', LOST: 'Lost / missing', THEFT: 'Theft', FOUND: 'Found', CUSTOMER_RETURN: 'Customer returned it',
        RETURN_TO_SUPPLIER: 'Returned to supplier', INTERNAL_USE: 'Used in-house', OTHER: 'Other',
    };
    var PAY = { CASH: 'Cash', TRANSFER: 'Transfer', CARD: 'Card (POS)' };
    var STOCK = { OUT: ['Out of stock', 'bg-red-lt'], LOW: ['Low', 'bg-orange-lt'], OK: ['OK', 'bg-green-lt'] };

    var S = {
        tab: 'overview', products: [], pMeta: null, pPage: 1, selected: {}, categories: [], suppliers: [],
        product: null, editing: null, restockLines: [], count: null, countDirty: {}, sMeta: null, sPage: 1,
        hMeta: null, hPage: 1, hRows: [], rep: 'reorder', allProducts: null, editingSupplier: null,
    };

    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function money(n) { return '₦' + Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
    function num(n) { return Number(n || 0).toLocaleString('en-NG'); }
    function dt(v) { return v ? new Date(v).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }) : '-'; }
    function day(v) { return v ? new Date(v).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }) : '-'; }
    function lagosToday(offsetDays) { return new Date(Date.now() + 3600000 + (offsetDays || 0) * 86400000).toISOString().slice(0, 10); }
    function badge(map, k) { var x = map[k] || [k, 'bg-secondary-lt']; return '<span class="badge ' + x[1] + '">' + esc(x[0]) + '</span>'; }
    function signed(n) { return n > 0 ? '<span class="text-green">+' + num(n) + '</span>' : n < 0 ? '<span class="text-red">' + num(n) + '</span>' : '0'; }
    function showAlert(msg, type) {
        $('page-alert').innerHTML = '<div class="alert alert-' + (type || 'danger') + ' alert-dismissible">' + esc(msg) + '<a class="btn-close" data-bs-dismiss="alert"></a></div>';
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function err(id, msg) { $(id).textContent = msg || ''; $(id).hidden = !msg; }
    function modal(id) { return bootstrap.Modal.getOrCreateInstance($(id)); }
    function empty(cols, text) { return '<tr><td colspan="' + cols + '" class="text-center text-secondary py-4">' + esc(text) + '</td></tr>'; }
    function loading(id, cols) { $(id).innerHTML = empty(cols, 'Loading...'); }
    function pager(prefix, meta) {
        var total = meta.total, pages = meta.pages || 1;
        $(prefix + '-page-label').textContent = num(total) + ' in total' + (pages > 1 ? ' · page ' + meta.page + ' of ' + pages : '');
        $(prefix + '-prev').disabled = meta.page <= 1;
        $(prefix + '-next').disabled = meta.page >= pages;
    }
    function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms || 300); }; }
    function csv(rows) { return rows.map(function (r) { return r.map(function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\n'); }
    function download(name, text) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
        a.download = name; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }
    function printHtml(title, inner, css) {
        var w = window.open('', '_blank');
        if (!w) return showAlert('Allow pop-ups for this site to print.');
        w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>body{font-family:Arial,sans-serif;font-size:12px;margin:16px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}.r{text-align:right}h2{margin:0 0 4px}' + (css || '') + '</style></head><body>' + inner + '<script>window.onload=function(){window.print()}<\/script></body></html>');
        w.document.close();
    }

    // ── Tabs ─────────────────────────────────────────────────────────────
    var LOADERS = {
        overview: loadOverview, products: loadProducts, restock: loadRestocks, suppliers: loadSuppliers,
        counts: loadCounts, sales: loadSales, history: loadHistory, reports: loadReport,
    };
    function setTab(tab) {
        if (!LOADERS[tab]) tab = 'overview';
        S.tab = tab;
        document.querySelectorAll('#tabs .nav-link').forEach(function (a) { a.classList.toggle('active', a.dataset.tab === tab); });
        Object.keys(LOADERS).forEach(function (k) { $('pane-' + k).hidden = k !== tab; });
        if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
        LOADERS[tab]().catch(function (e) { showAlert(e.message); });
    }
    document.querySelectorAll('#tabs .nav-link').forEach(function (a) {
        a.addEventListener('click', function (e) { e.preventDefault(); setTab(a.dataset.tab); });
    });
    window.addEventListener('hashchange', function () { var t = location.hash.slice(1); if (t && t !== S.tab) setTab(t); });

    // ── Shared lookups ───────────────────────────────────────────────────
    async function loadSuppliersList() {
        S.suppliers = await Mart.suppliers();
        var opts = S.suppliers.filter(function (s) { return s.isActive; }).map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>'; }).join('');
        $('pf-supplier').innerHTML = '<option value="">None</option>' + opts;
        $('rs-supplier').innerHTML = '<option value="">Not recorded</option>' + opts;
    }
    function setCategories(cats) {
        S.categories = cats || [];
        var keep = $('p-category').value;
        $('p-category').innerHTML = '<option value="">All categories</option>' + S.categories.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
        $('p-category').value = keep;
        $('pf-cats').innerHTML = S.categories.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('');
        $('nc-category').innerHTML = '<option value="">Every product on sale</option>' + S.categories.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
    }
    async function allProducts(force) {
        if (S.allProducts && !force) return S.allProducts;
        var res = await Mart.products({ status: 'all', limit: 500 });
        S.allProducts = res.data;
        setCategories(res.meta.categories);
        $('h-product').innerHTML = '<option value="">All products</option>' + res.data.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' (' + esc(p.sku) + ')</option>'; }).join('');
        return S.allProducts;
    }

    // ── Overview ─────────────────────────────────────────────────────────
    async function loadOverview() {
        var r = await Promise.all([Mart.overview(), Mart.reorder(), Mart.expiry(30)]);
        var o = r[0], re = r[1], ex = r[2];
        var kpi = function (label, value, sub, cls) { return '<div class="col-6 col-lg-3"><div class="card card-sm"><div class="card-body"><div class="subheader">' + label + '</div><div class="h2 mb-0 ' + (cls || '') + '">' + value + '</div>' + (sub ? '<div class="small text-secondary">' + sub + '</div>' : '') + '</div></div></div>'; };
        $('ov-kpis').innerHTML =
            kpi('Sales today', money(o.today.total), num(o.today.sales) + ' sale' + (o.today.sales === 1 ? '' : 's') + ' · profit ' + money(o.today.grossProfit)) +
            kpi('Stock value (cost)', money(o.stockValueAtCost), num(o.unitsInStock) + ' units · ' + money(o.stockValueAtPrice) + ' at selling price') +
            kpi('To reorder', num(o.needsReorder), num(o.lowStock) + ' low · ' + num(o.outOfStock) + ' out of stock', o.needsReorder ? 'text-orange' : '') +
            kpi('Expiry', num(o.expiredBatchesInStock) + ' expired', num(o.batchesExpiringIn30Days) + ' batch' + (o.batchesExpiringIn30Days === 1 ? '' : 'es') + ' expire in 30 days', o.expiredBatchesInStock ? 'text-red' : '') +
            (o.openStockCounts ? '<div class="col-12"><div class="alert alert-info mb-0">' + o.openStockCounts + ' stock count' + (o.openStockCounts === 1 ? ' is' : 's are') + ' still open. <a href="#counts">Open stock counts</a></div></div>' : '');
        $('ov-reorder').innerHTML = re.items.length ? re.items.slice(0, 12).map(function (i) {
            return '<tr><td>' + esc(i.name) + ' ' + badge(STOCK, i.status) + '</td><td class="text-end">' + num(i.stock) + '</td><td class="text-end">' + num(i.reorderLevel) + '</td><td class="text-end fw-semibold">' + num(i.suggestedQuantity) + '</td><td class="small">' + esc(i.supplier ? i.supplier.name : '-') + '</td></tr>';
        }).join('') : empty(5, 'Nothing needs reordering.');
        var max = Math.max.apply(null, o.last7Days.map(function (d) { return d.total; }).concat([1]));
        $('ov-week').innerHTML = o.last7Days.map(function (d) {
            var label = new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric' });
            return '<div class="d-flex align-items-center mb-1 small"><div style="width:64px">' + label + '</div><div class="flex-fill me-2"><div class="progress progress-sm"><div class="progress-bar bg-primary" style="width:' + Math.round((d.total / max) * 100) + '%"></div></div></div><div style="width:110px" class="text-end">' + money(d.total) + '</div></div>';
        }).join('');
        $('ov-expiry').innerHTML = ex.items.length ? ex.items.slice(0, 10).map(function (b) {
            return '<tr><td>' + esc(b.product.name) + '</td><td class="small">' + esc(b.batchNumber || '-') + '</td><td>' + (b.status === 'EXPIRED' ? '<span class="badge bg-red-lt">Expired</span> ' : '') + day(b.expiryDate) + '</td><td class="text-end">' + num(b.quantity) + '</td></tr>';
        }).join('') : empty(4, 'Nothing expired or expiring soon.');
    }

    // ── Products ─────────────────────────────────────────────────────────
    async function loadProducts() {
        loading('p-body', 9);
        var res = await Mart.products({
            search: $('p-search').value.trim() || undefined, category: $('p-category').value || undefined,
            stock: $('p-stock').value, status: $('p-status').value, page: S.pPage, limit: 50,
        });
        S.products = res.data; S.pMeta = res.meta;
        setCategories(res.meta.categories);
        pager('p', res.meta);
        $('p-body').innerHTML = res.data.length ? res.data.map(function (p) {
            return '<tr><td><input type="checkbox" class="form-check-input" data-sel="' + esc(p.id) + '"' + (S.selected[p.id] ? ' checked' : '') + '></td>' +
                '<td><a href="#" data-open="' + esc(p.id) + '" class="fw-semibold">' + esc(p.name) + '</a>' + (p.isActive ? '' : ' <span class="badge bg-secondary-lt">Off</span>') +
                '<div class="small text-secondary">' + esc(p.sku) + (p.brand ? ' · ' + esc(p.brand) : '') + (p.unit ? ' · ' + esc(p.unit) : '') + '</div></td>' +
                '<td class="font-monospace small">' + esc(p.barcode || '-') + '</td><td class="small">' + esc(p.category || '-') + '</td>' +
                '<td class="text-end">' + money(p.sellingPrice) + '</td><td class="text-end">' + money(p.averageCost) + (p.marginPercent != null ? '<div class="small text-secondary">' + p.marginPercent + '% margin</div>' : '') + '</td>' +
                '<td class="text-end fw-semibold">' + num(p.stock) + ' ' + (p.stockStatus === 'OK' ? '' : badge(STOCK, p.stockStatus)) + '<div class="small text-secondary">reorder at ' + num(p.reorderLevel) + '</div></td>' +
                '<td class="text-end">' + money(p.stockValueAtCost) + '</td>' +
                '<td class="text-end"><button class="btn btn-sm" data-open="' + esc(p.id) + '">Details</button></td></tr>';
        }).join('') : empty(9, 'No products here yet.');
        $('p-all').checked = res.data.length > 0 && res.data.every(function (p) { return S.selected[p.id]; });
        updateLabelButton();
    }
    function updateLabelButton() {
        var n = Object.keys(S.selected).length;
        $('btn-labels').textContent = n ? 'Print labels (' + n + ')' : 'Print labels';
    }
    $('p-body').addEventListener('click', function (e) {
        var o = e.target.closest('[data-open]');
        if (o) { e.preventDefault(); openDetail(o.dataset.open); }
    });
    $('p-body').addEventListener('change', function (e) {
        var id = e.target.dataset.sel; if (!id) return;
        var p = S.products.find(function (x) { return x.id === id; });
        if (e.target.checked) S.selected[id] = p; else delete S.selected[id];
        updateLabelButton();
    });
    $('p-all').addEventListener('change', function () {
        var on = this.checked;
        S.products.forEach(function (p) { if (on) S.selected[p.id] = p; else delete S.selected[p.id]; });
        document.querySelectorAll('[data-sel]').forEach(function (c) { c.checked = on; });
        updateLabelButton();
    });
    $('p-search').addEventListener('input', debounce(function () { S.pPage = 1; loadProducts().catch(function (e) { showAlert(e.message); }); }));
    ['p-category', 'p-stock', 'p-status'].forEach(function (id) { $(id).addEventListener('change', function () { S.pPage = 1; loadProducts().catch(function (e) { showAlert(e.message); }); }); });
    $('p-prev').addEventListener('click', function () { if (S.pPage > 1) { S.pPage--; loadProducts(); } });
    $('p-next').addEventListener('click', function () { if (S.pMeta && S.pPage < S.pMeta.pages) { S.pPage++; loadProducts(); } });

    // Barcode labels: one label per item, A4 sheet, cut by hand or on label paper.
    function printLabels(list) {
        if (!list.length) return showAlert('Tick the products you want labels for first.', 'warning');
        var copies = prompt('How many labels for each product?', '1');
        if (copies === null) return;
        copies = Math.max(1, Math.min(200, parseInt(copies, 10) || 1));
        var html = '';
        list.forEach(function (p) {
            var code = p.barcode || p.sku;
            var label = '<div class="lbl"><div class="n">' + esc(p.name) + '</div>' + MartBarcode.svg(code, { height: 40, module: /^\d{13}$/.test(code) ? 1.6 : 1.2 }) + '<div class="p">' + money(p.sellingPrice) + '</div></div>';
            for (var i = 0; i < copies; i++) html += label;
        });
        printHtml('Mart labels', '<div class="sheet">' + html + '</div>',
            '.sheet{display:flex;flex-wrap:wrap;gap:6px}.lbl{width:62mm;height:32mm;border:1px dashed #bbb;padding:2mm;box-sizing:border-box;text-align:center;overflow:hidden;page-break-inside:avoid}.lbl svg{max-width:100%;height:auto}.n{font-size:10px;font-weight:bold;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.p{font-size:13px;font-weight:bold}@media print{.lbl{border-color:#eee}}');
    }
    $('btn-labels').addEventListener('click', function () { printLabels(Object.values(S.selected)); });

    // Product detail
    async function openDetail(id) {
        $('d-body').innerHTML = '<div class="text-secondary">Loading...</div>';
        modal('m-detail').show();
        try {
            var p = await Mart.product(id);
            S.product = p;
            $('d-title').textContent = p.name;
            var row = function (k, v) { return '<div class="col-6 col-md-3"><div class="small text-secondary">' + k + '</div><div class="fw-semibold">' + v + '</div></div>'; };
            $('d-body').innerHTML =
                '<div class="row g-3 mb-3">' +
                (p.imageUrl ? '<div class="col-auto"><img src="' + esc(p.imageUrl) + '" class="rounded" style="max-height:110px"></div>' : '') +
                '<div class="col"><div class="row g-3">' +
                row('In stock', num(p.stock) + ' ' + badge(STOCK, p.stockStatus)) + row('Selling price', money(p.sellingPrice)) +
                row('Average cost', money(p.averageCost) + (p.lastCost != null ? '<div class="small text-secondary">last bought at ' + money(p.lastCost) + '</div>' : '')) +
                row('Margin', p.marginPercent != null ? p.marginPercent + '%' : '-') +
                row('SKU', esc(p.sku)) + row('Barcode', '<span class="font-monospace">' + esc(p.barcode || '-') + '</span>') +
                row('Category', esc(p.category || '-')) + row('Supplier', esc(p.preferredSupplier ? p.preferredSupplier.name : '-')) +
                row('Reorder at', num(p.reorderLevel) + (p.reorderQuantity ? ' (order ' + num(p.reorderQuantity) + ')' : '')) +
                row('Value at cost', money(p.stockValueAtCost)) + row('Sold, last 30 days', num(p.last30Days.quantitySold) + ' · ' + money(p.last30Days.salesValue)) +
                row('Status', p.isActive ? 'On sale' : 'Switched off') +
                '</div></div>' +
                (p.barcode || p.sku ? '<div class="col-auto">' + MartBarcode.svg(p.barcode || p.sku, { height: 44, module: 1.4 }) + '</div>' : '') +
                '</div>' +
                (p.batches.length ? '<h4>Batches in stock</h4><div class="table-responsive mb-3"><table class="table table-sm"><thead><tr><th>Batch</th><th>Received</th><th>Expires</th><th class="text-end">Received qty</th><th class="text-end">Left</th></tr></thead><tbody>' +
                    p.batches.map(function (b) {
                        var expired = b.expiryDate && new Date(b.expiryDate) < new Date();
                        return '<tr><td>' + esc(b.batchNumber || '-') + '</td><td>' + day(b.receivedAt) + '</td><td>' + (b.expiryDate ? (expired ? '<span class="badge bg-red-lt">Expired</span> ' : '') + day(b.expiryDate) : '-') + '</td><td class="text-end">' + num(b.quantityReceived) + '</td><td class="text-end">' + num(b.quantityRemaining) + '</td></tr>';
                    }).join('') + '</tbody></table></div>' : '') +
                '<h4>Recent stock changes</h4><div class="table-responsive"><table class="table table-sm"><thead><tr><th>When</th><th>Change</th><th class="text-end">Qty</th><th class="text-end">Stock after</th><th>Reason</th><th>By</th></tr></thead><tbody>' +
                (p.recentMovements.length ? p.recentMovements.map(movementRow.bind(null, false)).join('') : empty(6, 'No stock changes yet.')) + '</tbody></table></div>';
        } catch (e) { $('d-body').innerHTML = '<div class="text-danger">' + esc(e.message) + '</div>'; }
    }
    function movementRow(withProduct, m) {
        var why = m.reasonCategory ? REASON[m.reasonCategory] || m.reasonCategory : '';
        if (m.reason) why += (why ? ': ' : '') + m.reason;
        return '<tr><td class="small text-nowrap">' + dt(m.createdAt) + '</td>' + (withProduct ? '<td>' + esc(m.product ? m.product.name : '') + '</td>' : '') +
            '<td>' + badge(TYPE, m.type) + '</td><td class="text-end">' + signed(m.quantityDelta) + '</td><td class="text-end">' + num(m.balanceAfter) + '</td>' +
            '<td class="small">' + esc(why || '-') + '</td><td class="small">' + esc(m.performedBy || '-') + '</td></tr>';
    }
    $('d-label').addEventListener('click', function () { if (S.product) printLabels([S.product]); });
    $('d-history').addEventListener('click', async function () {
        if (!S.product) return;
        modal('m-detail').hide();
        await allProducts();
        $('h-product').value = S.product.id; S.hPage = 1; setTab('history');
    });
    $('d-edit').addEventListener('click', function () { if (S.product) { modal('m-detail').hide(); openProductForm(S.product); } });
    $('d-adjust').addEventListener('click', function () {
        var p = S.product; if (!p) return;
        $('a-name').textContent = p.name; $('a-now').textContent = 'In stock now: ' + num(p.stock);
        $('a-qty').value = ''; $('a-note').value = ''; $('a-reason').value = 'DAMAGED'; $('a-out').checked = true; err('a-error');
        modal('m-detail').hide(); modal('m-adjust').show();
        setTimeout(function () { $('a-qty').focus(); }, 300);
    });
    $('a-in').addEventListener('change', function () { if (this.checked && ['DAMAGED', 'EXPIRED', 'LOST', 'THEFT', 'INTERNAL_USE', 'RETURN_TO_SUPPLIER'].indexOf($('a-reason').value) >= 0) $('a-reason').value = 'FOUND'; });
    $('a-out').addEventListener('change', function () { if (this.checked && ['FOUND', 'CUSTOMER_RETURN'].indexOf($('a-reason').value) >= 0) $('a-reason').value = 'DAMAGED'; });
    $('a-save').addEventListener('click', async function () {
        var btn = this; err('a-error');
        var qty = parseInt($('a-qty').value, 10);
        if (!qty || qty < 1) return err('a-error', 'Enter how many.');
        var sign = $('a-in').checked ? 1 : -1;
        btn.disabled = true;
        try {
            var r = await Mart.adjust(S.product.id, { quantityDelta: sign * qty, reasonCategory: $('a-reason').value, reason: $('a-note').value.trim() || undefined });
            modal('m-adjust').hide();
            showAlert(S.product.name + ': stock is now ' + num(r.balanceAfter) + '.', 'success');
            S.allProducts = null;
            if (S.tab === 'products') loadProducts(); else if (S.tab === 'overview') loadOverview();
        } catch (e) { err('a-error', e.message); } finally { btn.disabled = false; }
    });

    // Product add / edit
    function openProductForm(p) {
        S.editing = p || null; err('pf-error');
        $('pf-title').textContent = p ? 'Edit ' + p.name : 'Add product';
        $('pf-name').value = p ? p.name : ''; $('pf-brand').value = p ? p.brand || '' : '';
        $('pf-barcode').value = p ? p.barcode || '' : ''; $('pf-gen').checked = false;
        $('pf-gen-wrap').hidden = !!(p && p.barcode);
        $('pf-category').value = p ? p.category || '' : ''; $('pf-unit').value = p ? p.unit || '' : '';
        $('pf-price').value = p ? p.sellingPrice : ''; $('pf-reorder').value = p ? p.reorderLevel : 5;
        $('pf-reorderqty').value = p && p.reorderQuantity ? p.reorderQuantity : '';
        $('pf-supplier').value = p && p.preferredSupplier ? p.preferredSupplier.id : '';
        $('pf-expiry').checked = !!(p && p.trackExpiry); $('pf-active').checked = p ? p.isActive : true;
        $('pf-opening').hidden = !!p; $('pf-open-qty').value = ''; $('pf-open-cost').value = '';
        $('pf-image').value = p ? p.imageUrl || '' : ''; $('pf-file').value = '';
        $('pf-image-preview').innerHTML = p && p.imageUrl ? '<img src="' + esc(p.imageUrl) + '" style="max-height:70px" class="rounded">' : '';
        $('pf-desc').value = p ? p.description || '' : '';
        $('pf-delete').hidden = !p;
        modal('m-product').show();
        setTimeout(function () { (p ? $('pf-name') : $('pf-barcode')).focus(); }, 300);
    }
    $('btn-add-product').addEventListener('click', function () { openProductForm(null); });
    $('pf-gen').addEventListener('change', function () { $('pf-barcode').disabled = this.checked; if (this.checked) $('pf-barcode').value = ''; });
    // A scanner types the code and presses Enter: move on instead of submitting.
    $('pf-barcode').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('pf-name').focus(); } });
    $('pf-file').addEventListener('change', async function () {
        var f = this.files[0]; if (!f) return;
        err('pf-error'); $('pf-image-preview').innerHTML = '<span class="small text-secondary">Uploading...</span>';
        try { var up = await Mart.uploadImage(f); $('pf-image').value = up.url; $('pf-image-preview').innerHTML = '<img src="' + esc(up.url) + '" style="max-height:70px" class="rounded">'; }
        catch (e) { $('pf-image-preview').innerHTML = ''; err('pf-error', e.message); }
    });
    $('pf-save').addEventListener('click', async function () {
        var btn = this; err('pf-error');
        var editing = S.editing;
        var payload = {
            name: $('pf-name').value.trim(), brand: $('pf-brand').value.trim() || null, category: $('pf-category').value.trim() || null,
            unit: $('pf-unit').value.trim() || null, description: $('pf-desc').value.trim() || null, imageUrl: $('pf-image').value || null,
            sellingPrice: Number($('pf-price').value), reorderLevel: Number($('pf-reorder').value || 0),
            reorderQuantity: $('pf-reorderqty').value ? Number($('pf-reorderqty').value) : null,
            preferredSupplierId: $('pf-supplier').value || null, trackExpiry: $('pf-expiry').checked, isActive: $('pf-active').checked,
        };
        if (!payload.name) return err('pf-error', 'Enter the product name.');
        if ($('pf-price').value === '') return err('pf-error', 'Enter the selling price.');
        if ($('pf-gen').checked) payload.generateBarcode = true;
        else payload.barcode = $('pf-barcode').value.trim() || null;
        if (!editing) {
            Object.keys(payload).forEach(function (k) { if (payload[k] === null) delete payload[k]; });
            var oq = Number($('pf-open-qty').value || 0);
            if (oq > 0) {
                if ($('pf-open-cost').value === '') return err('pf-error', 'Enter the cost per unit of the stock already on the shelf.');
                payload.openingStock = oq; payload.openingCost = Number($('pf-open-cost').value);
            }
        }
        btn.disabled = true;
        try {
            var saved = editing ? await Mart.saveProduct(editing.id, payload) : await Mart.addProduct(payload);
            modal('m-product').hide();
            showAlert((editing ? 'Saved ' : 'Added ') + saved.name + ' (' + saved.sku + (saved.barcode ? ', barcode ' + saved.barcode : '') + ').', 'success');
            S.allProducts = null;
            if (S.tab === 'products') loadProducts(); else setTab('products');
        } catch (e) { err('pf-error', e.message); } finally { btn.disabled = false; }
    });
    $('pf-delete').addEventListener('click', async function () {
        var p = S.editing; if (!p || !confirm('Delete ' + p.name + '? This only works for a product with no stock history. Otherwise switch it off.')) return;
        try { await Mart.deleteProduct(p.id); modal('m-product').hide(); showAlert('Deleted ' + p.name + '.', 'success'); delete S.selected[p.id]; S.allProducts = null; loadProducts(); }
        catch (e) { err('pf-error', e.message); }
    });

    // ── Restock ──────────────────────────────────────────────────────────
    async function loadRestocks() {
        loading('r-body', 9);
        var res = await Mart.restocks({ limit: 100 });
        $('r-body').innerHTML = res.data.length ? res.data.map(function (r) {
            return '<tr><td class="font-monospace">' + esc(r.reference) + '</td><td>' + dt(r.receivedAt) + '</td><td>' + esc(r.supplier ? r.supplier.name : '-') + '</td><td>' + esc(r.invoiceNumber || '-') + '</td>' +
                '<td class="text-end">' + num(r.lines) + '</td><td class="text-end">' + num(r.units) + '</td><td class="text-end">' + money(r.totalCost) + '</td><td class="small">' + esc(r.receivedBy || '-') + '</td>' +
                '<td class="text-end"><button class="btn btn-sm" data-restock="' + esc(r.id) + '">View</button></td></tr>';
        }).join('') : empty(9, 'No stock received yet.');
    }
    $('r-body').addEventListener('click', async function (e) {
        var b = e.target.closest('[data-restock]'); if (!b) return;
        try {
            var r = await Mart.restock(b.dataset.restock);
            $('v-title').textContent = 'Restock ' + r.reference;
            $('v-body').innerHTML = '<div class="mb-3">' + dt(r.receivedAt) + ' · ' + esc(r.supplier ? r.supplier.name : 'No supplier') + (r.invoiceNumber ? ' · invoice ' + esc(r.invoiceNumber) : '') + ' · received by ' + esc(r.receivedBy || '-') + '</div>' +
                '<table class="table table-sm"><thead><tr><th>Product</th><th class="text-end">Qty</th><th class="text-end">Cost each</th><th>Batch</th><th>Expiry</th><th class="text-end">Line cost</th></tr></thead><tbody>' +
                r.lines.map(function (l) { return '<tr><td>' + esc(l.product.name) + '</td><td class="text-end">' + num(l.quantity) + '</td><td class="text-end">' + money(l.unitCost) + '</td><td>' + esc(l.batchNumber || '-') + '</td><td>' + day(l.expiryDate) + '</td><td class="text-end">' + money(l.lineCost) + '</td></tr>'; }).join('') +
                '</tbody><tfoot><tr><th colspan="5" class="text-end">Total</th><th class="text-end">' + money(r.totalCost) + '</th></tr></tfoot></table>' + (r.notes ? '<div class="small">' + esc(r.notes) + '</div>' : '');
            $('v-footer').innerHTML = '<button class="btn" data-bs-dismiss="modal">Close</button>';
            modal('m-view').show();
        } catch (er) { showAlert(er.message); }
    });

    function localNow() { var d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); }
    $('btn-new-restock').addEventListener('click', function () {
        S.restockLines = []; renderRestockLines();
        $('rs-supplier').value = ''; $('rs-invoice').value = ''; $('rs-notes').value = ''; $('rs-date').value = localNow();
        $('rs-find').value = ''; $('rs-matches').innerHTML = ''; err('rs-error');
        modal('m-restock').show();
        setTimeout(function () { $('rs-find').focus(); }, 300);
    });
    function addRestockLine(p) {
        $('rs-matches').innerHTML = '';
        var existing = S.restockLines.find(function (l) { return l.product.id === p.id && !l.batchNumber && !l.expiryDate; });
        if (existing) existing.quantity = (Number(existing.quantity) || 0) + 1;
        else S.restockLines.push({ product: p, quantity: 1, unitCost: p.lastCost != null ? p.lastCost : (p.averageCost || ''), batchNumber: '', expiryDate: '' });
        if (!$('rs-supplier').value && p.preferredSupplier) $('rs-supplier').value = p.preferredSupplier.id;
        renderRestockLines();
        $('rs-find').value = ''; $('rs-find').focus();
    }
    function renderRestockLines() {
        var L = S.restockLines;
        $('rs-lines').innerHTML = L.length ? L.map(function (l, i) {
            return '<tr><td>' + esc(l.product.name) + '<div class="small text-secondary">' + esc(l.product.sku) + ' · in stock ' + num(l.product.stock) + '</div></td>' +
                '<td><input type="number" class="form-control form-control-sm" min="1" data-i="' + i + '" data-f="quantity" value="' + esc(l.quantity) + '"></td>' +
                '<td><input type="number" class="form-control form-control-sm" min="0" step="0.01" data-i="' + i + '" data-f="unitCost" value="' + esc(l.unitCost) + '"></td>' +
                '<td><input class="form-control form-control-sm" maxlength="60" data-i="' + i + '" data-f="batchNumber" value="' + esc(l.batchNumber) + '"></td>' +
                '<td><input type="date" class="form-control form-control-sm" data-i="' + i + '" data-f="expiryDate" value="' + esc(l.expiryDate) + '"' + (l.product.trackExpiry ? ' required title="Needed: this product tracks expiry"' : '') + '>' + (l.product.trackExpiry ? '<div class="small text-orange">needed</div>' : '') + '</td>' +
                '<td class="text-end" data-line="' + i + '">' + money((Number(l.quantity) || 0) * (Number(l.unitCost) || 0)) + '</td>' +
                '<td><button class="btn btn-sm btn-ghost-danger" data-del="' + i + '" title="Remove">✕</button></td></tr>';
        }).join('') : empty(7, 'Scan or search to add products.');
        restockTotal();
    }
    function restockTotal() {
        $('rs-total').textContent = money(S.restockLines.reduce(function (s, l) { return s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0); }, 0));
    }
    $('rs-lines').addEventListener('input', function (e) {
        var i = e.target.dataset.i, f = e.target.dataset.f; if (i == null) return;
        S.restockLines[i][f] = e.target.value;
        var cell = document.querySelector('[data-line="' + i + '"]');
        if (cell) cell.textContent = money((Number(S.restockLines[i].quantity) || 0) * (Number(S.restockLines[i].unitCost) || 0));
        restockTotal();
    });
    $('rs-lines').addEventListener('click', function (e) {
        var d = e.target.closest('[data-del]'); if (!d) return;
        S.restockLines.splice(Number(d.dataset.del), 1); renderRestockLines();
    });
    async function restockFind() {
        var q = $('rs-find').value.trim(); if (!q) return;
        $('rs-matches').innerHTML = '';
        try { addRestockLine(await Mart.productByCode(q)); return; } catch (_) { /* not a code: search by name */ }
        try {
            var res = await Mart.products({ search: q, status: 'all', limit: 10 });
            if (res.data.length === 1) return addRestockLine(res.data[0]);
            $('rs-matches').innerHTML = res.data.length ? res.data.map(function (p, i) {
                return '<a href="#" class="list-group-item list-group-item-action py-2" data-pick="' + i + '">' + esc(p.name) + ' <span class="small text-secondary">' + esc(p.sku) + ' · in stock ' + num(p.stock) + '</span></a>';
            }).join('') : '<div class="list-group-item text-secondary small">Nothing matches "' + esc(q) + '". Add it as a product first.</div>';
            S.matches = res.data;
        } catch (e) { err('rs-error', e.message); }
    }
    $('rs-find').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); restockFind(); } });
    $('rs-find-btn').addEventListener('click', restockFind);
    $('rs-matches').addEventListener('click', function (e) {
        var a = e.target.closest('[data-pick]'); if (!a) return;
        e.preventDefault(); addRestockLine(S.matches[Number(a.dataset.pick)]);
    });
    $('rs-save').addEventListener('click', async function () {
        var btn = this; err('rs-error');
        if (!S.restockLines.length) return err('rs-error', 'Add at least one product.');
        for (var i = 0; i < S.restockLines.length; i++) {
            var l = S.restockLines[i];
            if (!(Number(l.quantity) >= 1)) return err('rs-error', 'Enter the quantity for ' + l.product.name + '.');
            if (l.unitCost === '' || !(Number(l.unitCost) >= 0)) return err('rs-error', 'Enter the cost per unit for ' + l.product.name + '.');
            if (l.product.trackExpiry && !l.expiryDate) return err('rs-error', 'Enter the expiry date for ' + l.product.name + '.');
        }
        var total = S.restockLines.reduce(function (s, l) { return s + Number(l.quantity) * (Math.round(Number(l.unitCost) * 100) / 100); }, 0);
        if (!confirm('Receive ' + S.restockLines.length + ' line(s), total cost ' + money(total) + '? Stock goes up straight away.')) return;
        btn.disabled = true;
        try {
            var r = await Mart.receive({
                supplierId: $('rs-supplier').value || undefined, invoiceNumber: $('rs-invoice').value.trim() || undefined,
                receivedAt: $('rs-date').value ? new Date($('rs-date').value).toISOString() : undefined, notes: $('rs-notes').value.trim() || undefined,
                lines: S.restockLines.map(function (l) {
                    return { productId: l.product.id, quantity: Number(l.quantity), unitCost: Math.round(Number(l.unitCost) * 100) / 100, batchNumber: l.batchNumber.trim() || null, expiryDate: l.expiryDate || null };
                }),
            });
            modal('m-restock').hide();
            showAlert('Stock received: ' + r.reference + ', ' + money(r.totalCost) + '.', 'success');
            S.allProducts = null;
            setTab('restock');
        } catch (e) { err('rs-error', e.message); } finally { btn.disabled = false; }
    });

    // ── Suppliers ────────────────────────────────────────────────────────
    async function loadSuppliers() {
        loading('s-body', 7);
        await loadSuppliersList();
        $('s-body').innerHTML = S.suppliers.length ? S.suppliers.map(function (s) {
            return '<tr><td class="fw-semibold">' + esc(s.name) + (s.isActive ? '' : ' <span class="badge bg-secondary-lt">Inactive</span>') + '</td>' +
                '<td class="small">' + esc(s.contactName || '') + (s.phone ? '<div>' + esc(s.phone) + '</div>' : '') + (s.email ? '<div>' + esc(s.email) + '</div>' : '') + '</td>' +
                '<td class="text-end">' + num(s.products) + '</td><td class="text-end">' + num(s.restocks) + '</td><td class="text-end">' + money(s.totalPurchased) + '</td><td>' + day(s.lastDeliveryAt) + '</td>' +
                '<td class="text-end">' + (can(P.manage) ? '<button class="btn btn-sm" data-sup="' + esc(s.id) + '">Edit</button>' : '') + '</td></tr>';
        }).join('') : empty(7, 'No suppliers yet.');
    }
    function openSupplier(s) {
        S.editingSupplier = s || null; err('sf-error');
        $('sf-title').textContent = s ? 'Edit supplier' : 'Add supplier';
        $('sf-name').value = s ? s.name : ''; $('sf-contact').value = s ? s.contactName || '' : ''; $('sf-phone').value = s ? s.phone || '' : '';
        $('sf-email').value = s ? s.email || '' : ''; $('sf-address').value = s ? s.address || '' : ''; $('sf-notes').value = s ? s.notes || '' : '';
        $('sf-active').checked = s ? s.isActive : true;
        modal('m-supplier').show();
    }
    $('btn-add-supplier').addEventListener('click', function () { openSupplier(null); });
    $('s-body').addEventListener('click', function (e) {
        var b = e.target.closest('[data-sup]'); if (!b) return;
        openSupplier(S.suppliers.find(function (s) { return s.id === b.dataset.sup; }));
    });
    $('sf-save').addEventListener('click', async function () {
        var btn = this; err('sf-error');
        var p = {
            name: $('sf-name').value.trim(), contactName: $('sf-contact').value.trim() || null, phone: $('sf-phone').value.trim() || null,
            email: $('sf-email').value.trim() || null, address: $('sf-address').value.trim() || null, notes: $('sf-notes').value.trim() || null, isActive: $('sf-active').checked,
        };
        if (!p.name) return err('sf-error', 'Enter the supplier name.');
        btn.disabled = true;
        try {
            if (S.editingSupplier) await Mart.saveSupplier(S.editingSupplier.id, p); else await Mart.addSupplier(p);
            modal('m-supplier').hide(); showAlert('Supplier saved.', 'success'); loadSuppliers();
        } catch (e) { err('sf-error', e.message); } finally { btn.disabled = false; }
    });

    // ── Stock counts ─────────────────────────────────────────────────────
    var COUNT_STATUS = { IN_PROGRESS: ['Counting', 'bg-blue-lt'], COMPLETED: ['Done', 'bg-green-lt'], CANCELLED: ['Cancelled', 'bg-secondary-lt'] };
    async function loadCounts() {
        loading('c-body', 8);
        var rows = await Mart.counts();
        $('c-body').innerHTML = rows.length ? rows.map(function (c) {
            return '<tr><td><span class="fw-semibold">' + esc(c.name) + '</span><div class="small text-secondary">' + esc(c.reference) + (c.category ? ' · ' + esc(c.category) : ' · all products') + '</div></td>' +
                '<td>' + badge(COUNT_STATUS, c.status) + '</td><td class="text-end">' + num(c.products) + '</td><td class="text-end">' + num(c.counted) + '</td>' +
                '<td class="text-end">' + num(c.withDifference) + (c.withDifference ? '<div class="small text-secondary">' + num(c.unitsShort) + ' short · ' + num(c.unitsOver) + ' over</div>' : '') + '</td>' +
                '<td class="text-end ' + (c.varianceValue < 0 ? 'text-red' : '') + '">' + money(c.varianceValue) + '</td>' +
                '<td class="small">' + dt(c.createdAt) + '<div class="text-secondary">' + esc(c.startedBy || '') + '</div></td>' +
                '<td class="text-end"><button class="btn btn-sm ' + (c.status === 'IN_PROGRESS' ? 'btn-primary' : '') + '" data-count="' + esc(c.id) + '">' + (c.status === 'IN_PROGRESS' && can(P.manage) ? 'Continue' : 'View') + '</button></td></tr>';
        }).join('') : empty(8, 'No stock counts yet.');
    }
    $('btn-new-count').addEventListener('click', async function () {
        err('nc-error');
        $('nc-name').value = 'Stock count ' + new Date().toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
        $('nc-notes').value = '';
        try { await allProducts(true); } catch (_) { /* categories stay as they were */ }
        modal('m-newcount').show();
    });
    $('nc-save').addEventListener('click', async function () {
        var btn = this; err('nc-error');
        if (!$('nc-name').value.trim()) return err('nc-error', 'Give the count a name.');
        btn.disabled = true;
        try {
            var c = await Mart.startCount({ name: $('nc-name').value.trim(), category: $('nc-category').value || undefined, notes: $('nc-notes').value.trim() || undefined });
            modal('m-newcount').hide(); loadCounts(); openCount(c.id);
        } catch (e) { err('nc-error', e.message); } finally { btn.disabled = false; }
    });
    $('c-body').addEventListener('click', function (e) { var b = e.target.closest('[data-count]'); if (b) openCount(b.dataset.count); });

    async function openCount(id) {
        S.countDirty = {}; err('cd-error'); $('cd-scan-msg').textContent = ''; $('cd-filter').value = ''; $('cd-show').value = '';
        $('cd-lines').innerHTML = empty(6, 'Loading...');
        modal('m-count').show();
        try { S.count = await Mart.count(id); renderCount(); } catch (e) { err('cd-error', e.message); }
    }
    function renderCount() {
        var c = S.count, open = c.status === 'IN_PROGRESS' && can(P.manage);
        $('cd-title').textContent = c.name + ' (' + c.reference + ')';
        $('cd-summary').innerHTML = badge(COUNT_STATUS, c.status) + ' <span class="ms-2">' + num(c.counted) + ' of ' + num(c.products) + ' products counted · ' + num(c.withDifference) + ' with a difference (' +
            num(c.unitsShort) + ' short, ' + num(c.unitsOver) + ' over) · value ' + '<span class="' + (c.varianceValue < 0 ? 'text-red' : '') + '">' + money(c.varianceValue) + '</span></span>' +
            (c.status === 'COMPLETED' ? '<div class="small text-secondary mt-1">Finished ' + dt(c.completedAt) + ' by ' + esc(c.completedBy || '-') + '. Stock was corrected for counted products.</div>' : '');
        $('cd-scanwrap').hidden = !open;
        $('cd-footer').hidden = !open;
        var f = $('cd-filter').value.trim().toLowerCase(), show = $('cd-show').value;
        var lines = c.lines.filter(function (l) {
            if (f && (l.product.name + ' ' + (l.product.barcode || '') + ' ' + l.product.sku).toLowerCase().indexOf(f) < 0) return false;
            if (show === 'todo') return l.countedQty === null;
            if (show === 'diff') return l.variance !== null && l.variance !== 0;
            return true;
        });
        $('cd-lines').innerHTML = lines.length ? lines.map(function (l) {
            var val = S.countDirty[l.productId] !== undefined ? S.countDirty[l.productId] : (l.countedQty === null ? '' : l.countedQty);
            return '<tr data-row="' + esc(l.productId) + '"><td>' + esc(l.product.name) + '<div class="small text-secondary">' + esc(l.product.sku) + '</div></td><td class="font-monospace small">' + esc(l.product.barcode || '-') + '</td>' +
                '<td class="text-end">' + num(l.expectedQty) + '</td>' +
                '<td class="text-end">' + (open ? '<input type="number" min="0" class="form-control form-control-sm text-end" data-cnt="' + esc(l.productId) + '" value="' + esc(val) + '">' : (l.countedQty === null ? '<span class="text-secondary">-</span>' : num(l.countedQty))) + '</td>' +
                '<td class="text-end">' + (l.variance === null ? '' : signed(l.variance)) + '</td><td class="text-end">' + (l.varianceValue ? money(l.varianceValue) : '') + '</td></tr>';
        }).join('') : empty(6, 'No products match.');
    }
    $('cd-filter').addEventListener('input', debounce(renderCount, 200));
    $('cd-show').addEventListener('change', renderCount);
    $('cd-lines').addEventListener('input', function (e) { var id = e.target.dataset.cnt; if (id) S.countDirty[id] = e.target.value; });
    async function countScan() {
        var code = $('cd-scan').value.trim(); if (!code) return;
        $('cd-scan').value = '';
        try {
            var r = await Mart.scanCount(S.count.id, code, 1);
            delete S.countDirty[r.productId];
            $('cd-scan-msg').innerHTML = '<span class="text-green">✓ ' + esc(r.name) + ': counted ' + num(r.countedQty) + ' (expected ' + num(r.expectedQty) + ')</span>';
            S.count = await Mart.count(S.count.id); renderCount();
        } catch (e) { $('cd-scan-msg').innerHTML = '<span class="text-red">' + esc(e.message) + '</span>'; }
        $('cd-scan').focus();
    }
    $('cd-scan').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); countScan(); } });
    $('cd-scan-btn').addEventListener('click', countScan);
    async function saveTypedCounts() {
        var entries = Object.keys(S.countDirty).map(function (id) { var v = S.countDirty[id]; return { productId: id, countedQty: v === '' ? null : Number(v) }; });
        if (!entries.length) return false;
        if (entries.some(function (x) { return x.countedQty !== null && !(x.countedQty >= 0 && Number.isInteger(x.countedQty)); })) throw new Error('Counts must be whole numbers, 0 or more.');
        await Mart.recordCount(S.count.id, entries);
        S.countDirty = {};
        S.count = await Mart.count(S.count.id);
        renderCount();
        return true;
    }
    $('cd-save').addEventListener('click', async function () {
        err('cd-error');
        try { var saved = await saveTypedCounts(); $('cd-scan-msg').innerHTML = saved ? '<span class="text-green">Counts saved.</span>' : 'Nothing new to save.'; } catch (e) { err('cd-error', e.message); }
    });
    $('cd-complete').addEventListener('click', async function () {
        var btn = this; err('cd-error');
        try { await saveTypedCounts(); } catch (e) { return err('cd-error', e.message); }
        var c = S.count;
        if (!c.counted) return err('cd-error', 'Nothing has been counted yet.');
        if (!confirm('Finish this count and correct stock for ' + c.counted + ' counted product(s)?\n\n' + c.withDifference + ' with a difference, value ' + money(c.varianceValue) + '.\n' +
            (c.products - c.counted) + ' product(s) not counted will be left as they are.')) return;
        btn.disabled = true;
        try { S.count = await Mart.completeCount(c.id); S.count = await Mart.count(c.id); renderCount(); loadCounts(); S.allProducts = null; showAlert('Stock count finished and stock corrected.', 'success'); }
        catch (e) { err('cd-error', e.message); } finally { btn.disabled = false; }
    });
    $('cd-cancel').addEventListener('click', async function () {
        if (!confirm('Cancel this count? Nothing in stock changes.')) return;
        try { await Mart.cancelCount(S.count.id); modal('m-count').hide(); loadCounts(); } catch (e) { err('cd-error', e.message); }
    });

    // ── Sales ────────────────────────────────────────────────────────────
    async function loadSales() {
        loading('sa-body', 8);
        if (!$('sa-from').value) $('sa-from').value = lagosToday(-6);
        if (!$('sa-to').value) $('sa-to').value = lagosToday();
        var res = await Mart.sales({
            from: $('sa-from').value, to: $('sa-to').value, paymentMethod: $('sa-pay').value || undefined, status: $('sa-status').value || undefined,
            search: $('sa-search').value.trim() || undefined, page: S.sPage, limit: 50,
        });
        S.sMeta = res.meta; S.sales = res.data;
        pager('sa', res.meta);
        $('sa-totals').innerHTML = '<span class="fw-semibold">' + num(res.meta.completedSales) + ' completed sale' + (res.meta.completedSales === 1 ? '' : 's') + '</span> · ' + money(res.meta.salesTotal) + ' · gross profit ' + money(res.meta.grossProfit);
        $('sa-body').innerHTML = res.data.length ? res.data.map(function (s) {
            return '<tr class="' + (s.status === 'VOIDED' ? 'text-secondary' : '') + '"><td class="font-monospace">' + esc(s.receiptNumber) + (s.status === 'VOIDED' ? ' <span class="badge bg-red-lt">Voided</span>' : '') + '</td>' +
                '<td class="small">' + dt(s.createdAt) + '</td><td class="text-end">' + num(s.items) + '</td><td>' + esc(PAY[s.paymentMethod] || s.paymentMethod) + '</td>' +
                '<td class="text-end">' + money(s.total) + '</td><td class="text-end">' + money(s.grossProfit) + '</td><td class="small">' + esc(s.soldBy || '-') + '</td>' +
                '<td class="text-end"><button class="btn btn-sm" data-sale="' + esc(s.id) + '">Receipt</button></td></tr>';
        }).join('') : empty(8, 'No sales in this period.');
    }
    $('sa-search').addEventListener('input', debounce(function () { S.sPage = 1; loadSales(); }));
    ['sa-from', 'sa-to', 'sa-pay', 'sa-status'].forEach(function (id) { $(id).addEventListener('change', function () { S.sPage = 1; loadSales().catch(function (e) { showAlert(e.message); }); }); });
    $('sa-prev').addEventListener('click', function () { if (S.sPage > 1) { S.sPage--; loadSales(); } });
    $('sa-next').addEventListener('click', function () { if (S.sMeta && S.sPage < S.sMeta.pages) { S.sPage++; loadSales(); } });
    $('sa-body').addEventListener('click', async function (e) {
        var b = e.target.closest('[data-sale]'); if (!b) return;
        try { showSale(await Mart.sale(b.dataset.sale)); } catch (er) { showAlert(er.message); }
    });
    function receiptHtml(s) {
        return '<div class="font-monospace small">' +
            '<div class="text-center fw-bold">HAIRLUX MART</div><div class="text-center">Receipt ' + esc(s.receiptNumber) + '</div><div class="text-center mb-2">' + dt(s.createdAt) + '</div>' +
            '<table class="table table-sm mb-2"><tbody>' + s.lines.map(function (l) {
                return '<tr><td>' + esc(l.productName) + '<div class="text-secondary">' + num(l.quantity) + ' × ' + money(l.unitPrice) + '</div></td><td class="text-end">' + money(l.lineTotal) + '</td></tr>';
            }).join('') + '</tbody></table>' +
            '<div class="d-flex"><span>Subtotal</span><span class="ms-auto">' + money(s.subtotal) + '</span></div>' +
            (s.discount ? '<div class="d-flex"><span>Discount</span><span class="ms-auto">-' + money(s.discount) + '</span></div>' : '') +
            '<div class="d-flex fw-bold"><span>Total</span><span class="ms-auto">' + money(s.total) + '</span></div>' +
            '<div class="d-flex"><span>Paid by</span><span class="ms-auto">' + esc(PAY[s.paymentMethod] || s.paymentMethod) + '</span></div>' +
            (s.amountTendered != null ? '<div class="d-flex"><span>Cash given</span><span class="ms-auto">' + money(s.amountTendered) + '</span></div><div class="d-flex"><span>Change</span><span class="ms-auto">' + money(s.changeGiven) + '</span></div>' : '') +
            (s.paymentReference ? '<div class="d-flex"><span>Reference</span><span class="ms-auto">' + esc(s.paymentReference) + '</span></div>' : '') +
            '<div class="mt-2">Served by ' + esc(s.soldBy || '-') + '</div>' +
            (s.customerName || s.customerPhone ? '<div>Customer: ' + esc([s.customerName, s.customerPhone].filter(Boolean).join(', ')) + '</div>' : '') +
            '</div>';
    }
    function showSale(s) {
        $('v-title').textContent = 'Receipt ' + s.receiptNumber;
        $('v-body').innerHTML = (s.status === 'VOIDED' ? '<div class="alert alert-danger">Voided ' + dt(s.voidedAt) + ' by ' + esc(s.voidedBy || '-') + ': ' + esc(s.voidReason || '') + '. The items went back into stock.</div>' : '') +
            '<div class="row"><div class="col-md-7">' + receiptHtml(s) + '</div><div class="col-md-5 small">' +
            '<div class="mb-1">Cost of goods: ' + money(s.costTotal) + '</div><div class="mb-1">Gross profit: <span class="fw-semibold">' + money(s.grossProfit) + '</span></div>' +
            (s.note ? '<div class="mt-2">Note: ' + esc(s.note) + '</div>' : '') + '</div></div>';
        $('v-footer').innerHTML = '<button class="btn me-auto" id="v-print">Print</button>' +
            (s.status === 'COMPLETED' && can(P.void) ? '<button class="btn btn-outline-danger" id="v-void">Void sale</button>' : '') + '<button class="btn" data-bs-dismiss="modal">Close</button>';
        $('v-print').addEventListener('click', function () { printHtml('Receipt ' + s.receiptNumber, receiptHtml(s), '.font-monospace{font-family:monospace;width:72mm}.text-center{text-align:center}.fw-bold{font-weight:bold}.d-flex{display:flex}.ms-auto{margin-left:auto}.text-secondary{color:#666}.text-end{text-align:right}.mb-2{margin-bottom:6px}.mt-2{margin-top:6px}table td{border:0;padding:2px 0}'); });
        if ($('v-void')) $('v-void').addEventListener('click', async function () {
            var reason = prompt('Why is this sale being voided? The items go back into stock.');
            if (reason === null) return;
            if (!reason.trim()) return alert('Enter a reason.');
            try { var v = await Mart.voidSale(s.id, reason.trim()); showSale(v); loadSales(); S.allProducts = null; } catch (e) { alert(e.message); }
        });
        modal('m-view').show();
    }

    // ── Stock history ────────────────────────────────────────────────────
    function historyFilters() {
        return { productId: $('h-product').value || undefined, type: $('h-type').value || undefined, from: $('h-from').value || undefined, to: $('h-to').value || undefined };
    }
    async function loadHistory() {
        loading('h-body', 7);
        await allProducts();
        var res = await Mart.movements(Object.assign(historyFilters(), { page: S.hPage, limit: 100 }));
        S.hMeta = res.meta;
        pager('h', res.meta);
        $('h-body').innerHTML = res.data.length ? res.data.map(movementRow.bind(null, true)).join('') : empty(7, 'No stock changes match.');
    }
    ['h-product', 'h-type', 'h-from', 'h-to'].forEach(function (id) { $(id).addEventListener('change', function () { S.hPage = 1; loadHistory().catch(function (e) { showAlert(e.message); }); }); });
    $('h-prev').addEventListener('click', function () { if (S.hPage > 1) { S.hPage--; loadHistory(); } });
    $('h-next').addEventListener('click', function () { if (S.hMeta && S.hPage < S.hMeta.pages) { S.hPage++; loadHistory(); } });
    $('h-export').addEventListener('click', async function () {
        var btn = this; btn.disabled = true;
        try {
            var rows = [], page = 1, pages = 1;
            do {
                var res = await Mart.movements(Object.assign(historyFilters(), { page: page, limit: 500 }));
                rows = rows.concat(res.data); pages = res.meta.pages; page++;
            } while (page <= pages && page <= 20);
            download('mart-stock-history.csv', csv([['When', 'Product', 'SKU', 'Change', 'Qty', 'Stock after', 'Unit cost', 'Reason', 'Note', 'By']].concat(rows.map(function (m) {
                return [new Date(m.createdAt).toISOString(), m.product ? m.product.name : '', m.product ? m.product.sku : '', (TYPE[m.type] || [m.type])[0], m.quantityDelta, m.balanceAfter, m.unitCost, m.reasonCategory ? REASON[m.reasonCategory] : '', m.reason, m.performedBy];
            }))));
        } catch (e) { showAlert(e.message); } finally { btn.disabled = false; }
    });

    // ── Reports ──────────────────────────────────────────────────────────
    document.querySelectorAll('#rep-switch [data-rep]').forEach(function (b) {
        b.addEventListener('click', function () {
            S.rep = b.dataset.rep;
            document.querySelectorAll('#rep-switch [data-rep]').forEach(function (x) { x.classList.toggle('active', x === b); });
            loadReport().catch(function (e) { showAlert(e.message); });
        });
    });
    ['rep-from', 'rep-to'].forEach(function (id) { $(id).addEventListener('change', function () { loadReport().catch(function (e) { showAlert(e.message); }); }); });
    $('rep-print').addEventListener('click', function () {
        var titles = { reorder: 'Mart reorder list', sales: 'Mart sales and profit', value: 'Mart stock value', expiry: 'Mart expiry report' };
        printHtml(titles[S.rep], '<h2>' + titles[S.rep] + '</h2><div style="margin-bottom:8px">' + new Date().toLocaleString('en-NG') + '</div>' + $('rep-body').innerHTML, '.text-end{text-align:right}.badge{font-size:10px}.row{display:block}.card{border:1px solid #ddd;margin:0 0 8px;padding:6px}');
    });
    function table(head, rows, foot) {
        return '<div class="table-responsive"><table class="table table-sm table-vcenter"><thead><tr>' + head.map(function (h) { return '<th' + (h.charAt(0) === '>' ? ' class="text-end">' + h.slice(1) : '>' + h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody>' + (foot || '') + '</table></div>';
    }
    async function loadReport() {
        var body = $('rep-body');
        $('rep-range').classList.toggle('d-none', S.rep !== 'sales');
        body.innerHTML = '<div class="text-secondary">Loading...</div>';
        if (S.rep === 'reorder') {
            var r = await Mart.reorder();
            if (!r.items.length) { body.innerHTML = '<div class="text-secondary">Nothing is at or below its reorder level.</div>'; return; }
            var groups = {};
            r.items.forEach(function (i) { var k = i.supplier ? i.supplier.name : 'No supplier set'; (groups[k] = groups[k] || []).push(i); });
            body.innerHTML = '<div class="mb-3">' + r.items.length + ' product(s) to reorder · estimated cost <span class="fw-semibold">' + money(r.totalEstimatedCost) + '</span> (at the last price paid)</div>' +
                Object.keys(groups).sort().map(function (k) {
                    var items = groups[k], sum = items.reduce(function (s, i) { return s + i.estimatedCost; }, 0);
                    return '<h3 class="mt-3">' + esc(k) + '</h3>' + table(['Product', '>In stock', '>Reorder at', '>Sold (30 days)', '>Days left', '>Order', '>Cost each', '>Estimated'],
                        items.map(function (i) {
                            return '<tr><td>' + esc(i.name) + ' ' + badge(STOCK, i.status) + '<div class="small text-secondary">' + esc(i.sku) + (i.barcode ? ' · ' + esc(i.barcode) : '') + '</div></td><td class="text-end">' + num(i.stock) + '</td><td class="text-end">' + num(i.reorderLevel) + '</td>' +
                                '<td class="text-end">' + num(i.soldLast30Days) + '</td><td class="text-end">' + (i.daysOfStockLeft == null ? '-' : num(i.daysOfStockLeft)) + '</td><td class="text-end fw-semibold">' + num(i.suggestedQuantity) + '</td><td class="text-end">' + money(i.lastCost) + '</td><td class="text-end">' + money(i.estimatedCost) + '</td></tr>';
                        }).join(''), '<tfoot><tr><th colspan="7" class="text-end">Total</th><th class="text-end">' + money(sum) + '</th></tr></tfoot>');
                }).join('');
        } else if (S.rep === 'sales') {
            if (!$('rep-from').value) $('rep-from').value = lagosToday(-29);
            if (!$('rep-to').value) $('rep-to').value = lagosToday();
            var s = await Mart.salesReport({ from: $('rep-from').value, to: $('rep-to').value });
            var k = function (l, v, sub) { return '<div class="col-6 col-lg-3"><div class="card card-sm"><div class="card-body"><div class="subheader">' + l + '</div><div class="h3 mb-0">' + v + '</div>' + (sub ? '<div class="small text-secondary">' + sub + '</div>' : '') + '</div></div></div>'; };
            var max = Math.max.apply(null, s.byDay.map(function (d) { return d.total; }).concat([1]));
            body.innerHTML = '<div class="row row-cards mb-3">' + k('Sales', money(s.total), num(s.sales) + ' sales · average ' + money(s.averageSale)) + k('Gross profit', money(s.grossProfit), s.marginPercent != null ? s.marginPercent + '% margin' : '') +
                k('Cost of goods sold', money(s.cost), 'discounts given ' + money(s.discounts)) + k('Voided', num(s.voided.sales), money(s.voided.total) + ' (not counted)') + '</div>' +
                '<div class="row"><div class="col-lg-6"><h3>By day</h3>' + table(['Day', '', '>Sales', '>Total', '>Profit'], s.byDay.slice().reverse().map(function (d) {
                    return '<tr><td class="text-nowrap">' + day(d.date + 'T12:00:00Z') + '</td><td style="width:35%"><div class="progress progress-sm"><div class="progress-bar" style="width:' + Math.round((d.total / max) * 100) + '%"></div></div></td><td class="text-end">' + num(d.sales) + '</td><td class="text-end">' + money(d.total) + '</td><td class="text-end">' + money(d.grossProfit) + '</td></tr>';
                }).join('')) + '</div><div class="col-lg-6"><h3>Payment methods</h3>' + table(['Method', '>Sales', '>Total'], s.byPaymentMethod.map(function (p) { return '<tr><td>' + esc(PAY[p.method] || p.method) + '</td><td class="text-end">' + num(p.sales) + '</td><td class="text-end">' + money(p.total) + '</td></tr>'; }).join('') || empty(3, 'No sales.')) +
                '<h3>Cashiers</h3>' + table(['Cashier', '>Sales', '>Total'], s.byCashier.map(function (c) { return '<tr><td>' + esc(c.name) + '</td><td class="text-end">' + num(c.sales) + '</td><td class="text-end">' + money(c.total) + '</td></tr>'; }).join('') || empty(3, 'No sales.')) +
                '<h3>Top products</h3>' + table(['Product', '>Qty', '>Sales', '>Profit'], s.topProducts.map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td class="text-end">' + num(p.quantity) + '</td><td class="text-end">' + money(p.revenue) + '</td><td class="text-end">' + money(p.grossProfit) + '</td></tr>'; }).join('') || empty(4, 'No sales.')) +
                '</div></div>';
        } else if (S.rep === 'value') {
            var v = await Mart.stockValue();
            body.innerHTML = '<div class="mb-3">As of ' + dt(v.asOf) + ': <span class="fw-semibold">' + money(v.atCost) + '</span> at cost · ' + money(v.atPrice) + ' at selling price · potential profit ' + money(v.potentialProfit) + '</div>' +
                '<h3>By category</h3>' + table(['Category', '>Products', '>Units', '>At cost', '>At selling price', '>Potential profit'], v.categories.map(function (c) {
                    return '<tr><td>' + esc(c.category) + '</td><td class="text-end">' + num(c.products) + '</td><td class="text-end">' + num(c.units) + '</td><td class="text-end">' + money(c.atCost) + '</td><td class="text-end">' + money(c.atPrice) + '</td><td class="text-end">' + money(c.potentialProfit) + '</td></tr>';
                }).join(''), '<tfoot><tr><th colspan="3">Total</th><th class="text-end">' + money(v.atCost) + '</th><th class="text-end">' + money(v.atPrice) + '</th><th class="text-end">' + money(v.potentialProfit) + '</th></tr></tfoot>') +
                '<h3 class="mt-3">By product</h3>' + table(['Product', 'Category', '>In stock', '>Avg cost', '>At cost', '>At selling price'], v.products.map(function (p) {
                    return '<tr><td>' + esc(p.name) + '<div class="small text-secondary">' + esc(p.sku) + '</div></td><td class="small">' + esc(p.category) + '</td><td class="text-end">' + num(p.stock) + '</td><td class="text-end">' + money(p.averageCost) + '</td><td class="text-end">' + money(p.atCost) + '</td><td class="text-end">' + money(p.atPrice) + '</td></tr>';
                }).join(''));
        } else {
            var e = await Mart.expiry(90);
            body.innerHTML = '<div class="mb-3">Batches in stock that have expired or expire in the next 90 days. Expired: <span class="fw-semibold text-red">' + money(e.expiredValue) + '</span> at cost · expiring: ' + money(e.atRiskValue) + '. Take expired items off the shelf with Adjust stock (reason: Expired).</div>' +
                (e.items.length ? table(['Product', 'Batch', 'Expires', '>Days left', '>Qty', '>Value at cost'], e.items.map(function (b) {
                    var st = b.status === 'EXPIRED' ? '<span class="badge bg-red-lt">Expired</span>' : b.status === 'SOON' ? '<span class="badge bg-orange-lt">Within 30 days</span>' : '';
                    return '<tr><td><a href="#" data-open="' + esc(b.product.id) + '">' + esc(b.product.name) + '</a></td><td>' + esc(b.batchNumber || '-') + '</td><td>' + day(b.expiryDate) + ' ' + st + '</td><td class="text-end">' + num(b.daysLeft) + '</td><td class="text-end">' + num(b.quantity) + '</td><td class="text-end">' + money(b.valueAtCost) + '</td></tr>';
                }).join('')) : '<div class="text-secondary">Nothing expired or expiring in the next 90 days.</div>');
        }
    }
    $('rep-body').addEventListener('click', function (e) { var o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); openDetail(o.dataset.open); } });

    // ── Start ────────────────────────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', async function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        document.querySelectorAll('[data-perm]').forEach(function (el) { if (!can(el.dataset.perm)) el.hidden = true; });
        try { await loadSuppliersList(); } catch (e) { showAlert(e.message); }
        setTab(location.hash.slice(1) || 'overview');
    });
})();
