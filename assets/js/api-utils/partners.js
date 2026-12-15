/**
 * Partner Network API helper: /admin/partners/*
 * Partner businesses (salons, spas, barbers...) that receive customer
 * bookings through Hairlux. They use the Hairlux Partner mobile app.
 * Requires: auth.js (Auth.fetch)
 */
const Partners = (function () {
    async function apiFetch(path, options = {}) {
        const res = await Auth.fetch(path, options);
        if (!res) throw new Error('Your session has ended. Please sign in again.');
        const raw = await res.json().catch(() => ({}));
        if (!res.ok) {
            const msg = Array.isArray(raw.message) ? raw.message.join('. ') : raw.message;
            throw new Error(msg || `Request failed (${res.status})`);
        }
        return raw.data !== undefined ? raw.data : raw;
    }
    function body(method, payload) {
        return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {}) };
    }
    function qs(params) {
        const q = new URLSearchParams();
        Object.keys(params || {}).forEach(function (k) {
            const v = params[k];
            if (v === undefined || v === null || v === '') return;
            q.set(k, Array.isArray(v) ? v.join(',') : v);
        });
        const s = q.toString();
        return s ? '?' + s : '';
    }
    const B = '/admin/partners';
    const post = (path, payload) => apiFetch(B + path, body('POST', payload));

    return {
        // Overview and partners
        overview: (params) => apiFetch(`${B}/overview${qs(params)}`),
        list: (params) => apiFetch(B + qs(params)),
        get: (id) => apiFetch(`${B}/${id}`),
        documentUrl: (id, docId) => apiFetch(`${B}/${id}/documents/${docId}/url`),
        reviewDocument: (id, docId, status, note) => post(`/${id}/documents/${docId}/review`, { status, note }),
        startReview: (id) => post(`/${id}/start-review`),
        requestChanges: (id, reason) => post(`/${id}/request-changes`, { reason }),
        scheduleInspection: (id, scheduledAt, notes) => post(`/${id}/inspection/schedule`, { scheduledAt, notes }),
        recordInspection: (id, result, notes) => post(`/${id}/inspection/result`, { result, notes }),
        verifyCac: (id) => post(`/${id}/verify-cac`),
        approve: (id, note, activate) => post(`/${id}/approve`, { note, activate }),
        activate: (id) => post(`/${id}/activate`),
        reject: (id, reason) => post(`/${id}/reject`, { reason }),
        suspend: (id, reason, cancelUpcomingBookings) => post(`/${id}/suspend`, { reason, cancelUpcomingBookings }),
        reactivate: (id, note) => post(`/${id}/reactivate`, { note }),
        update: (id, payload) => apiFetch(`${B}/${id}`, body('PATCH', payload)),
        setCommission: (id, payload) => apiFetch(`${B}/${id}/commission`, body('PUT', payload)),
        ledger: (id, params) => apiFetch(`${B}/${id}/ledger${qs(params)}`),
        adjust: (id, amount, note) => post(`/${id}/ledger/adjust`, { amount, note }),
        recalculateScore: (id) => post(`/${id}/score/recalculate`),

        // Reviews (Phase 2)
        reviews: (params) => apiFetch(`${B}/reviews${qs(params)}`),
        hideReview: (id, reason) => post(`/reviews/${id}/hide`, { reason }),
        unhideReview: (id) => post(`/reviews/${id}/unhide`),

        // Review queues
        changeRequests: (status) => apiFetch(`${B}/change-requests${qs({ status })}`),
        reviewChange: (id, approve, note) => post(`/change-requests/${id}/review`, { approve, note }),
        services: (params) => apiFetch(`${B}/services${qs(params)}`),
        reviewService: (id, approve, note) => post(`/services/${id}/review`, { approve, note }),
        setServiceEnabled: (id, isEnabled) => apiFetch(`${B}/services/${id}/enabled`, body('PATCH', { isEnabled })),

        // Bookings
        bookings: (params) => apiFetch(`${B}/bookings${qs(params)}`),
        booking: (id) => apiFetch(`${B}/bookings/${id}`),
        cancelBooking: (id, reason, refundAmount) => post(`/bookings/${id}/cancel`, { reason, refundAmount }),
        refundBooking: (id, amount, reason) => post(`/bookings/${id}/refund`, { amount, reason }),
        confirmBooking: (id) => post(`/bookings/${id}/confirm`),

        // Complaints and announcements
        complaints: (params) => apiFetch(`${B}/complaints${qs(params)}`),
        updateComplaint: (id, payload) => apiFetch(`${B}/complaints/${id}`, body('PATCH', payload)),
        announcements: () => apiFetch(`${B}/announcements`),
        announce: (payload) => post('/announcements', payload),

        // Payouts
        payoutSummary: () => apiFetch(`${B}/payouts/summary`),
        balances: (params) => apiFetch(`${B}/payouts/balances${qs(params)}`),
        runs: (params) => apiFetch(`${B}/payouts/runs${qs(params)}`),
        run: (id) => apiFetch(`${B}/payouts/runs/${id}`),
        prepareRun: (note) => post('/payouts/runs', { note }),
        approveRun: (id) => post(`/payouts/runs/${id}/approve`),
        cancelRun: (id) => post(`/payouts/runs/${id}/cancel`),
        payouts: (params) => apiFetch(`${B}/payouts${qs(params)}`),
        markPaid: (id, reference) => post(`/payouts/${id}/mark-paid`, { reference }),
        markFailed: (id, reason) => post(`/payouts/${id}/mark-failed`, { reason }),
        checkStatus: (id) => post(`/payouts/${id}/check-status`),

        // Settings, categories, commission
        settings: () => apiFetch(`${B}/settings`),
        saveSettings: (payload) => apiFetch(`${B}/settings`, body('PATCH', payload)),
        categories: () => apiFetch(`${B}/categories`),
        addCategory: (payload) => post('/categories', payload),
        saveCategory: (id, payload) => apiFetch(`${B}/categories/${id}`, body('PUT', payload)),
        commissionRules: () => apiFetch(`${B}/commission-rules`),
        saveRule: (payload) => post('/commission-rules', payload),
        deleteRule: (id) => apiFetch(`${B}/commission-rules/${id}`, { method: 'DELETE' }),
    };
})();

/** Shared formatting for the partner pages. */
const PartnerUI = (function () {
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    const STATUS = {
        DRAFT: { label: 'Still registering', cls: 'bg-secondary-lt' },
        PENDING_REVIEW: { label: 'Waiting for review', cls: 'bg-yellow-lt' },
        UNDER_REVIEW: { label: 'Under review', cls: 'bg-blue-lt' },
        CHANGES_REQUESTED: { label: 'Changes requested', cls: 'bg-orange-lt' },
        APPROVED: { label: 'Approved, not active', cls: 'bg-teal-lt' },
        ACTIVE: { label: 'Active', cls: 'bg-green-lt' },
        SUSPENDED: { label: 'Suspended', cls: 'bg-red' },
        REJECTED: { label: 'Rejected', cls: 'bg-red-lt' },
    };
    const BOOKING = {
        NEW: { label: 'New: waiting for partner', cls: 'bg-yellow-lt' },
        ACCEPTED: { label: 'Accepted', cls: 'bg-blue-lt' },
        CONFIRMED: { label: 'Checked in', cls: 'bg-cyan-lt' },
        IN_PROGRESS: { label: 'In progress', cls: 'bg-indigo-lt' },
        COMPLETED: { label: 'Completed', cls: 'bg-green-lt' },
        REJECTED: { label: 'Rejected by partner', cls: 'bg-red-lt' },
        CANCELLED: { label: 'Cancelled', cls: 'bg-secondary-lt' },
        NO_SHOW: { label: 'No-show', cls: 'bg-orange-lt' },
    };
    function badge(map, key) {
        const m = map[key] || { label: String(key || '-').toLowerCase().replace(/_/g, ' '), cls: 'bg-secondary-lt' };
        return '<span class="badge ' + m.cls + '">' + esc(m.label) + '</span>';
    }
    function naira(n) { return n == null ? '-' : '₦' + Number(n).toLocaleString('en-NG', { maximumFractionDigits: 2 }); }
    function date(v) { return v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'; }
    function dateTime(v) { return v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'; }
    function alertBox(el, msg, type) {
        el.innerHTML = msg ? '<div class="alert alert-' + (type || 'danger') + ' alert-dismissible">' + esc(msg) + '<a class="btn-close" data-bs-dismiss="alert"></a></div>' : '';
    }
    function stars(n) {
        const r = Math.round(Number(n) || 0);
        return '<span class="text-yellow" title="' + r + ' of 5">' + '★'.repeat(r) + '</span><span class="text-secondary">' + '★'.repeat(5 - r) + '</span>';
    }
    function rating(r) {
        return r && r.count ? '<span class="text-yellow">★</span> ' + Number(r.average).toFixed(2) + ' <span class="text-secondary small">(' + r.count + ')</span>' : '<span class="text-secondary small">No reviews</span>';
    }
    const CERTIFIED = '<span class="badge bg-green-lt" title="Hairlux Certified">✓ Certified</span>';
    return { esc, STATUS, BOOKING, badge, naira, date, dateTime, alertBox, stars, rating, CERTIFIED };
})();
