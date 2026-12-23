/** Business Intelligence > Income by Source (income-by-source.html). */
(function () {
    Auth.requireAuth();
    RBAC.loadFromStorage();
    RBAC.applyPageGuard('business_intelligence:income_by_source:read');

    var $ = function (id) { return document.getElementById(id); };
    var money = BusinessIntelligence.formatMoney;
    var charts = {};
    var seq = 0;

    function esc(s) {
        var d = document.createElement('div');
        d.textContent = (s === null || s === undefined) ? '' : String(s);
        return d.innerHTML;
    }

    // ── Dates (Lagos time, UTC+1 all year) ──
    function today() { return new Date(Date.now() + 3600000).toISOString().slice(0, 10); }
    function addDays(d, n) { return new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10); }
    function rangeDates(range) {
        var t = today();
        if (range === 'last-month') {
            var end = addDays(t.slice(0, 8) + '01', -1);
            return [end.slice(0, 8) + '01', end];
        }
        if (range === '30' || range === '90') return [addDays(t, 1 - Number(range)), t];
        if (range === 'year') return [t.slice(0, 5) + '01-01', t];
        return [t.slice(0, 8) + '01', t];
    }
    function setRange(range) {
        var d = rangeDates(range);
        $('is-range').value = range;
        $('is-date-from').value = d[0];
        $('is-date-to').value = d[1];
    }
    function fmtDate(d) {
        return new Date(d + 'T00:00:00Z').toLocaleDateString('en-NG', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
    }
    function fmtPeriod(p) {
        if (p.length === 10) return new Date(p + 'T00:00:00Z').toLocaleDateString('en-NG', { timeZone: 'UTC', month: 'short', day: 'numeric' });
        return new Date(p + '-01T00:00:00Z').toLocaleDateString('en-NG', { timeZone: 'UTC', month: 'short', year: 'numeric' });
    }
    function shortMoney(v) {
        var a = Math.abs(v);
        if (a >= 1000000) return (v / 1000000).toFixed(1).replace(/\.0$/, '') + 'm';
        if (a >= 1000) return Math.round(v / 1000) + 'k';
        return String(Math.round(v));
    }

    function growthHtml(row) {
        if (row.growthPercent === null) return row.income > 0 ? '<span class="text-secondary">New</span>' : '<span class="text-secondary">-</span>';
        var cls = row.growthPercent > 0 ? 'text-green' : (row.growthPercent < 0 ? 'text-red' : 'text-secondary');
        return '<span class="' + cls + '">' + BusinessIntelligence.formatPercent(row.growthPercent) + '</span>';
    }

    function drawChart(key, id, empty, options) {
        if (charts[key]) { charts[key].destroy(); charts[key] = null; }
        var el = $(id);
        el.innerHTML = '';
        if (empty || !window.ApexCharts) {
            el.innerHTML = '<div class="text-secondary small text-center pt-5">No income in this period</div>';
            return;
        }
        charts[key] = new ApexCharts(el, options);
        charts[key].render();
    }

    function render(d) {
        current = d;
        $('is-income').textContent = money(d.totals.income);
        $('is-growth').innerHTML = d.totals.growthPercent === null
            ? 'Nothing to compare with' : growthHtml(d.totals) + ' vs ' + esc(fmtDate(d.previousPeriod.dateFrom)) + ' to ' + esc(fmtDate(d.previousPeriod.dateTo));
        $('is-sales').textContent = money(d.totals.sales);
        $('is-refunds').textContent = money(d.totals.refunds);
        $('is-count').textContent = d.totals.count.toLocaleString('en-NG');

        var note = '';
        if (!d.companyWide) note = 'Showing salon sources only: the shop, mart, tickets, academy, marketplace and partners do not belong to a branch.';
        else if (d.academyHidden) note = 'Academy income is not included: your role does not have permission to see Academy revenue.';
        $('is-scope-note').textContent = note;

        var earning = d.sources.filter(function (r) { return r.income !== 0; }).sort(function (a, b) { return b.income - a.income; });
        drawChart('source', 'is-source-chart', !earning.length, {
            chart: { type: 'bar', fontFamily: 'inherit', height: 280, animations: { enabled: false }, toolbar: { show: false } },
            plotOptions: { bar: { horizontal: true, borderRadius: 3, barHeight: '60%' } },
            dataLabels: { enabled: false },
            series: [{ name: 'Income', data: earning.map(function (r) { return r.income; }) }],
            xaxis: { categories: earning.map(function (r) { return r.label; }), tickAmount: 4, labels: { formatter: shortMoney, hideOverlappingLabels: true } },
            yaxis: { labels: { maxWidth: 200 } },
            tooltip: { theme: 'dark', y: { formatter: money } },
            grid: { strokeDashArray: 4 },
            colors: ['var(--tblr-primary)'],
            legend: { show: false },
        });

        var points = d.trend.points;
        // At most 8 dates on the axis; the tooltip still names every one.
        var step = Math.ceil(points.length / 8);
        $('is-trend-title').textContent = d.trend.unit === 'DAY' ? 'Income per day' : 'Income per month';
        drawChart('trend', 'is-trend-chart', points.every(function (p) { return !p.income; }), {
            chart: { type: 'bar', fontFamily: 'inherit', height: 280, animations: { enabled: false }, toolbar: { show: false } },
            plotOptions: { bar: { columnWidth: '60%', borderRadius: 2 } },
            dataLabels: { enabled: false },
            series: [{ name: 'Income', data: points.map(function (p) { return p.income; }) }],
            xaxis: { categories: points.map(function (p, i) { return i % step ? '' : fmtPeriod(p.period); }), axisTicks: { show: false }, labels: { rotate: 0, hideOverlappingLabels: false } },
            yaxis: { labels: { formatter: shortMoney } },
            tooltip: { theme: 'dark', x: { formatter: function (v, o) { return o && points[o.dataPointIndex] ? fmtPeriod(points[o.dataPointIndex].period) : v; } }, y: { formatter: money } },
            grid: { strokeDashArray: 4 },
            colors: ['var(--tblr-primary)'],
            legend: { show: false },
        });

        $('is-tbody').innerHTML = d.sources.map(function (r) {
            return '<tr data-source="' + esc(r.key) + '" role="button" tabindex="0" style="cursor:pointer" title="Click to see these sales"><td><div class="fw-medium">' + esc(r.label) + (r.commissionOnly ? ' <span class="badge bg-azure-lt ms-1">Commission</span>' : '') + '</div>' +
                r.notes.map(function (n) { return '<div class="small text-secondary">' + esc(n) + '</div>'; }).join('') + '</td>' +
                '<td class="text-end">' + r.count.toLocaleString('en-NG') + '</td>' +
                '<td class="text-end">' + money(r.sales) + '</td>' +
                '<td class="text-end">' + (r.refunds ? money(r.refunds) : '-') + '</td>' +
                '<td class="text-end fw-bold">' + money(r.income) + '</td>' +
                '<td class="text-end">' + r.sharePercent.toFixed(1) + '%</td>' +
                '<td class="text-end text-secondary">' + money(r.previousIncome) + '</td>' +
                '<td class="text-end">' + growthHtml(r) + '</td></tr>';
        }).join('');
        $('is-tfoot').innerHTML = '<tr class="fw-bold"><td>Total</td><td class="text-end">' + d.totals.count.toLocaleString('en-NG') + '</td>' +
            '<td class="text-end">' + money(d.totals.sales) + '</td><td class="text-end">' + (d.totals.refunds ? money(d.totals.refunds) : '-') + '</td>' +
            '<td class="text-end">' + money(d.totals.income) + '</td><td></td><td class="text-end">' + money(d.totals.previousIncome) + '</td>' +
            '<td class="text-end">' + growthHtml(d.totals) + '</td></tr>';
    }

    // ── What opens when a card or a source is clicked (assets/js/bi-card-details.js) ──
    var current = null, loaded = null;
    function salesView(source, refunds) {
        var ctx = loaded, title = source ? source.label : 'All sales';
        return {
            title: refunds ? 'Refunds: ' + title : title,
            note: source && source.commissionOnly ? 'Income is Hairlux\'s commission only. Newest first.' : 'Newest first.',
            empty: refunds ? 'No refunds in this period.' : 'No sales in this period.',
            load: async function (p) {
                var r = await BusinessIntelligence.getDetails('income', Object.assign({ page: p.page, limit: p.limit, source: source ? source.key : undefined, show: refunds ? 'REFUNDS' : undefined }, ctx));
                r.facts = BiDetail.count(r.total) + (r.total === 1 ? ' record · ' : ' records · ') + 'Sales ' + money(r.totals.sales) + ' · Refunds ' + money(r.totals.refunds) + ' · Income ' + money(r.totals.income);
                return r;
            },
            columns: [
                { label: 'Date', html: function (r) { return esc(BiDetail.date(r.date)); } },
                { label: 'Sale', html: function (r) { return BiDetail.two(r.reference, [source ? '' : r.sourceLabel, r.detail].filter(Boolean).join(' · ')) + (r.cancelled ? '<span class="badge bg-red-lt">Cancelled</span>' : ''); } },
                { label: 'Customer', html: function (r) { return esc(r.name || 'Not recorded'); } },
                { label: 'Sales', end: true, html: function (r) { return money(r.sales); } },
                { label: 'Refund', end: true, html: function (r) { return r.refunds ? money(r.refunds) : '-'; } },
                { label: 'Income', end: true, html: function (r) { return money(r.income); } },
            ],
        };
    }
    function sourcesCard(title, key, note) {
        return function () {
            if (!current) return null;
            var asCount = key === 'count', refunds = key === 'refunds', total = current.totals[key];
            var show = function (v) { return asCount ? BiDetail.count(v) : money(v); };
            var all = { label: 'All sources', all: true };
            all[key] = total;
            return {
                title: title, note: note, hint: 'Click a line to see each sale.', empty: refunds ? 'No refunds in this period.' : 'No sales in this period.',
                rows: total || current.totals.count ? [all].concat(current.sources.filter(function (r) { return r[key] !== 0; }).sort(function (a, b) { return b[key] - a[key]; })) : [],
                onRow: function (r) { return salesView(r.all ? null : r, refunds); },
                columns: [
                    { label: 'Source', html: function (r) { return r.all ? '<strong>' + esc(r.label) + '</strong>' : esc(r.label); } },
                    { label: 'Share', end: true, html: function (r) { return BiDetail.percent(r[key], total); } },
                    { label: title, end: true, html: function (r) { return show(r[key]); } },
                ],
            };
        };
    }
    BiDetail.attach({
        'is-income': sourcesCard('Income to Hairlux', 'income', 'What Hairlux keeps after refunds, or its commission.'),
        'is-sales': sourcesCard('Total sales', 'sales', 'What customers were charged.'),
        'is-refunds': sourcesCard('Refunds', 'refunds', 'Money given back to customers.'),
        'is-count': sourcesCard('Number of sales', 'count', 'Cancelled sales are not counted.'),
    });
    function openSource(e) {
        var tr = e.target.closest('tr[data-source]');
        if (!tr || !current || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        BiDetail.open(salesView(current.sources.filter(function (r) { return r.key === tr.dataset.source; })[0], false));
    }
    $('is-tbody').addEventListener('click', openSource);
    $('is-tbody').addEventListener('keydown', openSource);

    async function load() {
        var from = $('is-date-from').value, to = $('is-date-to').value;
        if (!from || !to) return; // still typing a date
        var mine = ++seq;
        $('is-error').classList.add('d-none');
        try {
            var ctx = { branchId: RBAC.scopeBranchId($('is-branch').value) || undefined, dateFrom: from, dateTo: to };
            var data = await BusinessIntelligence.getIncomeBySource(ctx);
            if (mine === seq) { loaded = ctx; render(data); }
        } catch (err) {
            if (mine !== seq) return;
            $('is-error').textContent = err.message || 'Failed to load Income by Source.';
            $('is-error').classList.remove('d-none');
        }
    }

    async function init() {
        setRange('month');
        var user = Auth.getUser();
        if (user && (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN')) {
            try {
                var branches = await Branches.getBranches();
                $('is-branch').innerHTML = '<option value="">All Branches</option>' +
                    branches.map(function (b) { return '<option value="' + b.id + '">' + esc(b.name) + '</option>'; }).join('');
                RBAC.applyBranchScope($('is-branch'));
                $('is-branch-wrap').classList.remove('d-none');
            } catch (err) { /* the branch picker just stays hidden */ }
        }
        $('is-branch').addEventListener('change', load);
        $('is-range').addEventListener('change', function () { if (this.value !== 'custom') { setRange(this.value); load(); } else $('is-date-from').focus(); });
        ['is-date-from', 'is-date-to'].forEach(function (id) {
            $(id).addEventListener('change', function () { $('is-range').value = 'custom'; load(); });
        });
        $('btn-is-reset').addEventListener('click', function () { $('is-branch').value = RBAC.scopeBranchId(''); setRange('month'); load(); });
        load();
    }

    init();
})();
