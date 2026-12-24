/**
 * Performance (/admin/performance) and service complaints
 * (/admin/service-complaints) API helpers, and the small display helpers
 * both pages share. Requires: auth.js (Auth.fetch)
 */
const HcsApi = (function () {
    async function request(path, options) {
        const res = await Auth.fetch(path, options || {});
        if (!res) throw new Error('Your session has ended. Please sign in again.');
        const raw = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error((Array.isArray(raw.message) ? raw.message.join('. ') : raw.message) || `Request failed (${res.status})`);
        return raw;
    }
    const body = (method, payload) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {}) });
    function qs(params) {
        const q = new URLSearchParams();
        Object.keys(params || {}).forEach((k) => { if (params[k] !== undefined && params[k] !== null && params[k] !== '') q.set(k, params[k]); });
        return q.toString() ? '?' + q : '';
    }
    return {
        raw: (path, params) => request(path + qs(params)),
        get: async (path, params) => (await request(path + qs(params))).data,
        send: async (method, path, payload) => (await request(path, body(method, payload))).data,
    };
})();

const HcsUI = (function () {
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const num = (n) => Number(n).toLocaleString('en-NG', { maximumFractionDigits: 2 });
    const naira = (n) => (Number(n) < 0 ? '-' : '') + '₦' + num(Math.abs(Number(n)));
    const date = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
    const dateTime = (v) => (v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
    const pct = (n) => (n == null ? '-' : num(n) + '%');
    const month = (m) => new Date(m + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const thisMonth = () => new Date(Date.now() + 3600000).toISOString().slice(0, 7);
    const amount = (v, unit) => (v == null ? '-' : unit === 'NAIRA' ? naira(v) : unit === 'PERCENT' ? pct(v) : num(v));
    const hours = (h) => (h == null ? '-' : h < 48 ? num(h) + ' h' : num(Math.round(h / 2.4) / 10) + ' days');
    /** A labelled bar: the number is always written next to it. */
    const bar = (value, text) => '<div class="d-flex align-items-center gap-2"><div class="progress flex-fill" style="height:6px;min-width:60px"><div class="progress-bar" style="width:' +
        Math.max(0, Math.min(100, Number(value) || 0)) + '%"></div></div><span class="text-nowrap small" style="min-width:3.5rem;text-align:right">' + esc(text) + '</span></div>';
    const stat = (label, value, hint) => '<div class="col-6 col-lg-3"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">' + esc(label) +
        '</div><div class="h2 mb-0">' + esc(value) + '</div>' + (hint ? '<div class="text-secondary small">' + esc(hint) + '</div>' : '') + '</div></div></div>';
    const empty = (cols, text) => '<tr><td colspan="' + cols + '" class="text-center text-secondary py-4">' + esc(text) + '</td></tr>';
    const alert = (el, msg, type) => { el.innerHTML = msg ? '<div class="alert alert-' + (type || 'danger') + '">' + esc(msg) + '</div>' : ''; };
    return { esc, num, naira, date, dateTime, pct, month, thisMonth, amount, hours, bar, stat, empty, alert };
})();
