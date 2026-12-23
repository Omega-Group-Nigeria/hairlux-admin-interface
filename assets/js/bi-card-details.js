/**
 * Business Intelligence: click a card, see what is behind it.
 *
 *   BiDetail.attach({ 'cs-dormant': function () { return BiDetail.views.customers(ctx, 'DORMANT'); } });
 *
 * Keys are the id of the figure inside the card. The function returns a view
 * (or null while the page is still loading):
 *   title, note, hint (shown only when there are rows), summary: [[label, value]]
 *   columns: [{ label, end, html(row) }]
 *   rows (already on the page) or load({ page, limit, search, filter }) -> { rows, total, facts }
 *   search: true, filters: [[value, label]], onRow(row) -> another view, link: { href, label }
 */
var BiDetail = (function () {
    'use strict';
    var money = BusinessIntelligence.formatMoney;
    var PER_PAGE = 25;
    var stack = [], modal = null, el = null, seq = 0, timer = null;

    function esc(s) {
        return String(s === null || s === undefined ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function date(d) {
        return d ? new Date(d).toLocaleDateString('en-NG', { timeZone: 'Africa/Lagos', year: 'numeric', month: 'short', day: 'numeric' }) : '-';
    }
    function count(n) { return Number(n || 0).toLocaleString('en-NG'); }
    function percent(part, whole) { return whole > 0 ? (part / whole * 100).toFixed(1) + '%' : '-'; }
    function change(v, upIsBad) {
        if (v === null || v === undefined) return '<span class="text-secondary">-</span>';
        var good = upIsBad ? v < 0 : v > 0;
        return '<span class="' + (v === 0 ? 'text-secondary' : good ? 'text-green' : 'text-red') + '">' + BusinessIntelligence.formatPercent(v) + '</span>';
    }
    function two(main, small) { return '<div>' + esc(main || '-') + '</div>' + (small ? '<div class="small text-secondary">' + esc(small) + '</div>' : ''); }

    // ── The window ──
    function build() {
        el = document.createElement('div');
        el.className = 'modal modal-blur fade';
        el.id = 'bi-detail-modal';
        el.tabIndex = -1;
        el.setAttribute('aria-labelledby', 'bi-detail-title');
        el.innerHTML = '<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content">' +
            '<div class="modal-header"><button type="button" class="btn btn-sm btn-outline-secondary me-2 d-none" data-bd="back">&lsaquo; Back</button>' +
            '<h5 class="modal-title" id="bi-detail-title"></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>' +
            '<div class="modal-body"><div data-bd="note" class="text-secondary small mb-2"></div><div data-bd="summary" class="mb-3"></div>' +
            '<div data-bd="tools" class="row g-2 mb-2"><div class="col-sm"><input type="search" class="form-control form-control-sm" data-bd="search" placeholder="Search" aria-label="Search"></div>' +
            '<div class="col-sm-auto"><select class="form-select form-select-sm" data-bd="filter" aria-label="Show"></select></div></div>' +
            '<div data-bd="error" class="alert alert-danger d-none"></div><div data-bd="facts" class="small fw-medium mb-2"></div>' +
            '<div class="table-responsive" data-bd="table"><table class="table table-vcenter table-sm mb-0"><thead><tr data-bd="head"></tr></thead><tbody data-bd="body"></tbody></table></div></div>' +
            '<div class="modal-footer"><div class="me-auto d-flex align-items-center gap-2" data-bd="pager"><button type="button" class="btn btn-sm btn-outline-secondary" data-bd="prev">&lsaquo; Previous</button>' +
            '<button type="button" class="btn btn-sm btn-outline-secondary" data-bd="next">Next &rsaquo;</button><span class="small text-secondary" data-bd="range"></span></div>' +
            '<a class="btn btn-outline-primary" data-bd="link"></a></div></div></div>';
        document.body.appendChild(el);
        modal = new window.tabler.bootstrap.Modal(el);
        part('back').addEventListener('click', function () { stack.pop(); show(); });
        part('prev').addEventListener('click', function () { top().page--; fill(); });
        part('next').addEventListener('click', function () { top().page++; fill(); });
        part('filter').addEventListener('change', function () { top().filter = this.value; top().page = 1; fill(); });
        part('search').addEventListener('input', function () {
            var value = this.value, state = top();
            clearTimeout(timer);
            timer = setTimeout(function () { if (state !== top()) return; state.search = value.trim(); state.page = 1; fill(); }, 300);
        });
        part('body').addEventListener('click', pick);
        part('body').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') pick(e); });
        el.addEventListener('hidden.bs.modal', function () { seq++; stack = []; });
    }
    function part(name) { return el.querySelector('[data-bd="' + name + '"]'); }
    function top() { return stack[stack.length - 1]; }
    function toggle(name, on) { part(name).classList.toggle('d-none', !on); }

    function pick(e) {
        var tr = e.target.closest('tr[data-row]');
        if (!tr) return;
        e.preventDefault();
        var next = top().view.onRow(top().shown[Number(tr.dataset.row)]);
        if (next) push(next);
    }
    function push(view) {
        stack.push({ view: view, page: 1, search: '', filter: view.filters ? view.filters[0][0] : '', shown: [] });
        show();
    }
    function open(view) {
        if (!view) return;
        if (!el) build();
        stack = [];
        push(view);
        modal.show();
    }

    function show() {
        var s = top(), v = s.view;
        clearTimeout(timer);
        part('back').classList.toggle('d-none', stack.length < 2);
        el.querySelector('#bi-detail-title').textContent = v.title;
        var note = [v.note, v.rows && v.rows.length ? v.hint : ''].filter(Boolean).join(' ');
        part('note').textContent = note;
        toggle('note', !!note);
        part('summary').innerHTML = (v.summary || []).map(function (r) {
            return '<div class="d-flex justify-content-between gap-3 py-1 border-bottom"><span class="text-secondary">' + esc(r[0]) + '</span><span class="text-end fw-medium">' + esc(r[1]) + '</span></div>';
        }).join('');
        toggle('summary', !!v.summary);
        toggle('tools', !!(v.search || v.filters));
        part('search').parentElement.classList.toggle('d-none', !v.search);
        part('search').value = s.search;
        part('filter').parentElement.classList.toggle('d-none', !v.filters);
        part('filter').innerHTML = (v.filters || []).map(function (f) { return '<option value="' + esc(f[0]) + '">' + esc(f[1]) + '</option>'; }).join('');
        part('filter').value = s.filter;
        toggle('table', !!v.columns);
        part('head').innerHTML = (v.columns || []).map(function (c) { return '<th' + (c.end ? ' class="text-end"' : '') + '>' + esc(c.label) + '</th>'; }).join('');
        toggle('link', !!v.link);
        if (v.link) { part('link').href = v.link.href; part('link').textContent = v.link.label; }
        part('facts').textContent = '';
        toggle('facts', false);
        toggle('error', false);
        toggle('pager', false);
        part('body').innerHTML = '';
        el.querySelector('.modal-footer').classList.toggle('d-none', !v.link);
        if (v.columns) fill();
    }

    function local(v, s) {
        var needle = s.search.toLowerCase();
        var rows = v.rows.filter(function (r) { return !needle || String(v.text ? v.text(r) : '').toLowerCase().indexOf(needle) >= 0; });
        return { rows: rows.slice((s.page - 1) * PER_PAGE, s.page * PER_PAGE), total: rows.length };
    }

    async function fill() {
        var s = top(), v = s.view, mine = ++seq, cols = v.columns.length;
        toggle('error', false);
        try {
            var res;
            if (v.load) {
                part('body').innerHTML = '<tr><td colspan="' + cols + '" class="text-center text-secondary py-4">Loading…</td></tr>';
                part('prev').disabled = part('next').disabled = true;
                res = await v.load({ page: s.page, limit: PER_PAGE, search: s.search || undefined, filter: s.filter || undefined });
                if (mine !== seq) return; // another view, page or search was opened meanwhile
            } else res = local(v, s);
            s.shown = res.rows;
            part('body').innerHTML = res.rows.length ? res.rows.map(function (r, i) {
                var go = v.onRow && (!v.canOpen || v.canOpen(r));
                return '<tr' + (go ? ' data-row="' + i + '" role="button" tabindex="0" style="cursor:pointer"' : '') + '>' + v.columns.map(function (c, n) {
                    return '<td' + (c.end ? ' class="text-end"' : '') + '>' + c.html(r) + (go && n === cols - 1 ? ' <span class="text-secondary">&rsaquo;</span>' : '') + '</td>';
                }).join('') + '</tr>';
            }).join('') : '<tr><td colspan="' + cols + '" class="text-center text-secondary py-4">' + esc(s.search ? 'Nothing matches your search.' : v.empty || 'Nothing to show.') + '</td></tr>';
            part('facts').textContent = res.facts || '';
            toggle('facts', !!res.facts);
            var paged = res.total > PER_PAGE;
            toggle('pager', paged);
            el.querySelector('.modal-footer').classList.toggle('d-none', !paged && !v.link);
            part('prev').disabled = s.page <= 1;
            part('next').disabled = s.page * PER_PAGE >= res.total;
            part('range').textContent = ((s.page - 1) * PER_PAGE + 1) + '–' + Math.min(s.page * PER_PAGE, res.total) + ' of ' + count(res.total);
        } catch (err) {
            if (mine !== seq) return;
            part('body').innerHTML = '';
            part('error').textContent = err.message || 'Could not load the details.';
            toggle('error', true);
        }
    }

    // ── Cards ──
    function clickable(card, fn, label) {
        card.style.cursor = 'pointer';
        card.classList.add('card-link', 'card-link-pop');
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        card.title = 'Click to see the details';
        if (label && !card.querySelector('.bi-more')) label.insertAdjacentHTML('beforeend', '<span class="bi-more float-end" aria-hidden="true">&rsaquo;</span>');
        card.addEventListener('click', function (e) { if (!e.target.closest('a, button, input, label, select')) fn(); });
        card.addEventListener('keydown', function (e) {
            if (e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return;
            e.preventDefault();
            fn();
        });
    }
    function attach(map) {
        Object.keys(map).forEach(function (id) {
            var value = document.getElementById(id), card = value && value.closest('.card');
            if (!card) return;
            clickable(card, function () { open(map[id]()); }, card.querySelector('.text-secondary.small'));
        });
    }

    // ── Lists used by more than one page. ctx = { branchId, dateFrom, dateTo } ──
    function query(ctx, p, extra) {
        return Object.assign({ branchId: ctx.branchId, dateFrom: ctx.dateFrom, dateTo: ctx.dateTo, page: p.page, limit: p.limit, search: p.search }, extra);
    }
    var SEGMENTS = [['', 'All customers'], ['NEW', 'New'], ['ACTIVE', 'Active'], ['AT_RISK', 'At risk'], ['DORMANT', 'Dormant'], ['INACTIVE', 'Inactive'], ['NEVER_VISITED', 'Never visited']];
    function segmentLabel(k) { var f = SEGMENTS.filter(function (s) { return s[0] === k; })[0]; return f ? f[1] : k; }
    var CATEGORY = { SALARY: 'Salary', REFUND: 'Refund', OPERATIONAL_EXPENSE: 'Operational Expense', LOGISTICS: 'Logistics', OTHER_EXPENSE: 'Other Expense', SOFTWARE_TECHNOLOGY: 'Software & Technology' };
    function categoryLabel(c) { return CATEGORY[c] || c; }

    var views = {
        customers: function (ctx, segment) {
            return {
                title: segment ? segmentLabel(segment) + ' customers' : 'All customers',
                note: 'All-time figures, app bookings included. Biggest spenders first.',
                search: true, filters: segment ? null : SEGMENTS, empty: 'No customers here.',
                load: async function (p) {
                    var r = await BusinessIntelligence.getDetails('customers', { branchId: ctx.branchId, page: p.page, limit: p.limit, search: p.search, segment: segment || p.filter });
                    r.facts = count(r.total) + (r.total === 1 ? ' customer · ' : ' customers · ') + money(r.totalAmount) + ' spent in all';
                    return r;
                },
                columns: [
                    { label: 'Customer', html: function (c) { return two(c.name, c.phone); } },
                    { label: 'Status', html: function (c) { return '<span class="badge bg-secondary-lt">' + esc(segmentLabel(c.lifecycle)) + '</span>'; } },
                    { label: 'Visits', end: true, html: function (c) { return count(c.visitCount); } },
                    { label: 'Total spend', end: true, html: function (c) { return money(c.totalSpend); } },
                    { label: 'Last visit', html: function (c) { return two(date(c.lastVisitDate), c.daysSinceLastVisit === null ? '' : c.daysSinceLastVisit < 1 ? 'Today' : c.daysSinceLastVisit + ' day(s) ago'); } },
                ],
            };
        },
        expenses: function (ctx, category) {
            return {
                title: category ? categoryLabel(category) : 'Expenses',
                note: 'Every payment in this period, newest first. Supplier payments are not included.',
                search: true, empty: 'No expenses recorded in this period.',
                filters: category ? null : [['', 'All categories']].concat(Object.keys(CATEGORY).map(function (k) { return [k, CATEGORY[k]]; })),
                load: async function (p) {
                    var r = await BusinessIntelligence.getDetails('expenses', query(ctx, p, { category: category || p.filter }));
                    r.facts = count(r.total) + (r.total === 1 ? ' payment · ' : ' payments · ') + money(r.totalAmount);
                    return r;
                },
                columns: [
                    { label: 'Date', html: function (r) { return esc(date(r.date)); } },
                    { label: 'What for', html: function (r) { return two(r.description || categoryLabel(r.category), categoryLabel(r.category) + ' · ' + r.reference); } },
                    { label: 'Branch', html: function (r) { return two(r.branchName || 'Company-wide', r.recordedBy ? 'By ' + r.recordedBy : ''); } },
                    { label: 'Amount', end: true, html: function (r) { return money(r.amount); } },
                ],
            };
        },
        inventory: function (ctx) {
            return {
                title: 'Inventory Value', note: 'Units in store, on sale and in use, valued at cost price. Items with no cost price are not in the total.',
                search: true, filters: [['', 'All items'], ['COSTED', 'With a cost price'], ['NO_COST', 'No cost price']], empty: 'No items here.',
                load: async function (p) {
                    var r = await BusinessIntelligence.getDetails('inventory', { branchId: ctx.branchId, page: p.page, limit: p.limit, search: p.search, show: p.filter });
                    r.facts = count(r.total) + (r.total === 1 ? ' item · ' : ' items · ') + money(r.totalAmount);
                    return r;
                },
                columns: [
                    { label: 'Item', html: function (r) { return two(r.name, r.branchName); } },
                    { label: 'Units', end: true, html: function (r) { return count(r.units); } },
                    { label: 'Cost price', end: true, html: function (r) { return r.unitCost === null ? '<span class="text-warning">Not set</span>' : money(r.unitCost); } },
                    { label: 'Value', end: true, html: function (r) { return r.value === null ? '-' : money(r.value); } },
                ],
            };
        },
        bankTransfers: function (ctx) {
            return {
                title: 'Total Bank Transfers', note: 'Salon bookings, counter products and app booking balances paid by bank transfer.',
                search: true, filters: [['TRANSFER', 'Bank transfers'], ['UNKNOWN', 'No payment method on file']], empty: 'Nothing here for this period.',
                load: async function (p) {
                    var r = await BusinessIntelligence.getDetails('bank-transfers', query(ctx, p, { show: p.filter }));
                    r.facts = count(r.total) + (r.total === 1 ? ' payment · ' : ' payments · ') + money(r.totalAmount);
                    return r;
                },
                columns: [
                    { label: 'Date', html: function (r) { return esc(date(r.date)); } },
                    { label: 'Payment', html: function (r) { return two(r.type, r.reference); } },
                    { label: 'Customer', html: function (r) { return two(r.customerName || 'Not recorded', r.branchName); } },
                    { label: 'Amount', end: true, html: function (r) { return money(r.amount); } },
                ],
            };
        },
        payables: function (d) {
            return {
                title: 'Outstanding Payables', note: 'What Hairlux still owes each supplier for goods bought. Company-wide.',
                summary: [['Total owed', money(d.outstandingPayables.value)]], search: true, empty: 'Nothing is owed to suppliers.',
                rows: d.outstandingPayables.byVendor.filter(function (v) { return v.outstandingPayable > 0; }).sort(function (a, b) { return b.outstandingPayable - a.outstandingPayable; }),
                text: function (v) { return v.vendorName; },
                columns: [
                    { label: 'Supplier', html: function (v) { return esc(v.vendorName); } },
                    { label: 'Outstanding goods value', end: true, html: function (v) { return money(v.outstandingGoodsValue); } },
                    { label: 'Owed', end: true, html: function (v) { return money(v.outstandingPayable); } },
                ],
            };
        },
        overpayments: function (d) {
            return {
                title: 'Supplier Overpayments', note: 'Suppliers holding Hairlux money: they were paid more than is owed to them.',
                summary: [['Total credit', money(d.vendorOverpayments.value)]], search: true, empty: 'No supplier has been overpaid.',
                rows: d.vendorOverpayments.byVendor.slice().sort(function (a, b) { return b.overpayment - a.overpayment; }),
                text: function (v) { return v.vendorName; },
                columns: [
                    { label: 'Supplier', html: function (v) { return esc(v.vendorName); } },
                    { label: 'Credit', end: true, html: function (v) { return money(v.overpayment); } },
                ],
            };
        },
        /** Sales from GET /revenue-filtered (Business Snapshot's own list), so it needs that page's permission. */
        sales: function (ctx, serviceKey, title) {
            return {
                title: title || 'Sales', note: 'Completed bookings and counter products in this period, newest first.', search: true, empty: 'No sales in this period.',
                load: async function (p) {
                    var r = await BusinessIntelligence.getRevenueFiltered({ branchId: ctx.branchId, dateFrom: ctx.dateFrom, dateTo: ctx.dateTo, serviceKey: serviceKey, search: p.search });
                    return {
                        rows: r.transactions.slice((p.page - 1) * p.limit, p.page * p.limit), total: r.transactions.length,
                        facts: count(r.transactionCount) + (r.transactionCount === 1 ? ' sale · ' : ' sales · ') + money(r.total) +
                            (r.transactionCount > r.transactions.length ? ' · showing the latest ' + count(r.transactions.length) : ''),
                    };
                },
                columns: [
                    { label: 'Date', html: function (t) { return esc(date(t.date)); } },
                    { label: 'Customer', html: function (t) { return two(t.customerName || 'Not recorded', t.reference); } },
                    { label: 'Staff', html: function (t) { return two(t.staffName || 'Unassigned', t.branchId ? t.branchName : 'Home service (no branch)'); } },
                    { label: 'Amount', end: true, html: function (t) { return money(t.amount); } },
                ],
            };
        },
    };

    return { open: open, attach: attach, clickable: clickable, views: views, two: two, esc: esc, date: date, count: count, percent: percent, change: change, categoryLabel: categoryLabel };
})();
