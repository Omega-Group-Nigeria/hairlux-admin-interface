/**
 * Sale events (Black Friday etc.) and regional beautician prices API helper.
 *   /admin/sale-events      free shop delivery + booking flash sales
 *   /admin/regional-prices  mobile service prices per state / city
 * Requires: auth.js (Auth.fetch)
 */
const SaleEventsApi = (function () {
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
    function jsonBody(method, payload) {
        return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {}) };
    }
    function qs(params) {
        const q = new URLSearchParams();
        Object.keys(params || {}).forEach(function (k) {
            if (params[k] !== undefined && params[k] !== null && params[k] !== '') q.set(k, params[k]);
        });
        const s = q.toString();
        return s ? '?' + s : '';
    }
    const base = '/admin/sale-events';
    return {
        list: (params) => apiFetch(base + qs(params)),
        get: (id) => apiFetch(`${base}/${id}`),
        create: (p) => apiFetch(base, jsonBody('POST', p)),
        update: (id, p) => apiFetch(`${base}/${id}`, jsonBody('PUT', p)),
        setActive: (id, isActive) => apiFetch(`${base}/${id}/active`, jsonBody('PATCH', { isActive })),
        remove: (id) => apiFetch(`${base}/${id}`, { method: 'DELETE' }),
        claims: (id, params) => apiFetch(`${base}/${id}/claims` + qs(params)),
        addFlash: (id, p) => apiFetch(`${base}/${id}/flash-sales`, jsonBody('POST', p)),
        updateFlash: (flashId, p) => apiFetch(`${base}/flash-sales/${flashId}`, jsonBody('PUT', p)),
        setFlashActive: (flashId, isActive) => apiFetch(`${base}/flash-sales/${flashId}/active`, jsonBody('PATCH', { isActive })),
        removeFlash: (flashId) => apiFetch(`${base}/flash-sales/${flashId}`, { method: 'DELETE' }),
        /** Uploads a banner picture to S3 (through the API); resolves { url }. */
        uploadBanner: async (file) => {
            const fd = new FormData();
            fd.append('file', file);
            // Not Auth.fetch: it forces a JSON content type, multipart needs its own boundary.
            const res = await fetch((window.API_BASE || '').replace(/\/$/, '') + base + '/banner-image', {
                method: 'POST', headers: { Authorization: 'Bearer ' + Auth.getToken() }, body: fd,
            });
            const raw = await res.json().catch(() => ({}));
            if (res.status === 413) throw new Error('The image must be 5MB or smaller.');
            if (!res.ok) throw new Error((Array.isArray(raw.message) ? raw.message.join('. ') : raw.message) || `Upload failed (${res.status})`);
            return raw.data;
        },
        // Services (the public catalogue: active services with their default price)
        services: () => apiFetch('/services?status=ACTIVE'),
        // Regional prices
        prices: (params) => apiFetch('/admin/regional-prices' + qs(params)),
        addPrice: (p) => apiFetch('/admin/regional-prices', jsonBody('POST', p)),
        updatePrice: (id, p) => apiFetch(`/admin/regional-prices/${id}`, jsonBody('PATCH', p)),
        removePrice: (id) => apiFetch(`/admin/regional-prices/${id}`, { method: 'DELETE' }),
    };
})();
window.SaleEventsApi = SaleEventsApi;
