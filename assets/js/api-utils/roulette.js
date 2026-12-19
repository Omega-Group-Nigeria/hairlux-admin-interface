/**
 * Prize wheel (roulette) API helper: /admin/roulette/*
 * Customers with an access code spin to win the code's prize in the app.
 * Requires: auth.js (Auth.fetch)
 */
const Roulette = (function () {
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
            q.set(k, v);
        });
        const s = q.toString();
        return s ? '?' + s : '';
    }
    const B = '/admin/roulette';
    return {
        summary: () => apiFetch(`${B}/summary`),
        settings: () => apiFetch(`${B}/settings`),
        saveSettings: (p) => apiFetch(`${B}/settings`, body('PUT', p)),
        prizes: () => apiFetch(`${B}/prizes`),
        addPrize: (p) => apiFetch(`${B}/prizes`, body('POST', p)),
        savePrize: (id, p) => apiFetch(`${B}/prizes/${id}`, body('PUT', p)),
        deletePrize: (id) => apiFetch(`${B}/prizes/${id}`, { method: 'DELETE' }),
        generate: (p) => apiFetch(`${B}/codes/generate`, body('POST', p)),
        codes: (params) => apiFetch(`${B}/codes${qs(params)}`),
        code: (id) => apiFetch(`${B}/codes/${id}`),
        batches: () => apiFetch(`${B}/batches`),
        revoke: (id, reason) => apiFetch(`${B}/codes/${id}/revoke`, body('POST', { reason })),
        revokeBatch: (batchLabel, reason) => apiFetch(`${B}/batches/revoke`, body('POST', { batchLabel, reason })),
        fulfil: (id, note) => apiFetch(`${B}/codes/${id}/fulfil`, body('POST', { note })),
        campaigns: () => apiFetch(`${B}/campaigns`),
        addCampaign: (p) => apiFetch(`${B}/campaigns`, body('POST', p)),
        saveCampaign: (id, p) => apiFetch(`${B}/campaigns/${id}`, body('PUT', p)),
        deleteCampaign: (id) => apiFetch(`${B}/campaigns/${id}`, { method: 'DELETE' }),
        /** Uploads a prize picture; resolves { url }. */
        uploadImage: async (file) => {
            const fd = new FormData();
            fd.append('file', file);
            const res = await fetch((window.API_BASE || '').replace(/\/$/, '') + B + '/prize-image', {
                method: 'POST', headers: { Authorization: 'Bearer ' + Auth.getToken() }, body: fd,
            });
            const raw = await res.json().catch(() => ({}));
            if (res.status === 413) throw new Error('The image must be 5MB or smaller.');
            if (!res.ok) throw new Error((Array.isArray(raw.message) ? raw.message.join('. ') : raw.message) || `Upload failed (${res.status})`);
            return raw.data;
        },
    };
})();
