/**
 * Spin & Win API helper: /admin/spin-win/*
 * Requires: auth.js (Auth.fetch)
 */
const SpinWin = (function () {
    async function apiFetch(path, options = {}) {
        const res = await Auth.fetch(path, options);
        if (!res) throw new Error('Your session has ended. Please sign in again.');
        const raw = await res.json().catch(() => ({}));
        if (!res.ok) {
            const msg = Array.isArray(raw.message) ? raw.message.join(' ') : raw.message;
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
            q.set(k, v);
        });
        const s = q.toString();
        return s ? '?' + s : '';
    }
    const B = '/admin/spin-win';
    return {
        campaigns: () => apiFetch(`${B}/campaigns`),
        options: () => apiFetch(`${B}/options`),
        campaign: (id) => apiFetch(`${B}/campaigns/${id}`),
        create: (p) => apiFetch(`${B}/campaigns`, body('POST', p)),
        save: (id, p) => apiFetch(`${B}/campaigns/${id}`, body('PUT', p)),
        remove: (id) => apiFetch(`${B}/campaigns/${id}`, { method: 'DELETE' }),
        setStatus: (id, status) => apiFetch(`${B}/campaigns/${id}/status`, body('POST', { status })),
        duplicate: (id, p) => apiFetch(`${B}/campaigns/${id}/duplicate`, body('POST', p)),
        eligible: (id) => apiFetch(`${B}/campaigns/${id}/eligible`),
        report: (id) => apiFetch(`${B}/campaigns/${id}/report`),
        players: (id, params) => apiFetch(`${B}/campaigns/${id}/players${qs(params)}`),
        player: (id) => apiFetch(`${B}/players/${id}`),
        block: (id, reason) => apiFetch(`${B}/players/${id}/block`, body('POST', { reason })),
        unblock: (id) => apiFetch(`${B}/players/${id}/unblock`, body('POST', {})),
        wins: (params) => apiFetch(`${B}/wins${qs(params)}`),
        win: (id) => apiFetch(`${B}/wins/${id}`),
        lookup: (code) => apiFetch(`${B}/wins/lookup${qs({ code })}`),
        redeem: (p) => apiFetch(`${B}/wins/redeem`, body('POST', p)),
        advance: (id, p) => apiFetch(`${B}/wins/${id}/status`, body('POST', p)),
        cancel: (id, reason) => apiFetch(`${B}/wins/${id}/cancel`, body('POST', { reason })),
        /** Uploads a banner or prize picture; resolves { url }. */
        uploadImage: async (file) => {
            const fd = new FormData();
            fd.append('file', file);
            const res = await fetch((window.API_BASE || '').replace(/\/$/, '') + B + '/image', {
                method: 'POST', headers: { Authorization: 'Bearer ' + Auth.getToken() }, body: fd,
            });
            const raw = await res.json().catch(() => ({}));
            if (res.status === 413) throw new Error('The image must be 5MB or smaller.');
            if (!res.ok) throw new Error((Array.isArray(raw.message) ? raw.message.join(' ') : raw.message) || `Upload failed (${res.status})`);
            return raw.data;
        },
    };
})();
