/**
 * Event Tickets API helper: /admin/tickets
 * Events (showtimes, ticket types), orders, refunds and door check-in.
 * Requires: auth.js (Auth.fetch)
 */
const TicketsApi = (function () {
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
    const base = '/admin/tickets';
    return {
        events: (params) => apiFetch(base + '/events' + qs(params)),
        event: (id) => apiFetch(`${base}/events/${id}`),
        createEvent: (p) => apiFetch(base + '/events', jsonBody('POST', p)),
        updateEvent: (id, p) => apiFetch(`${base}/events/${id}`, jsonBody('PUT', p)),
        setStatus: (id, status) => apiFetch(`${base}/events/${id}/status`, jsonBody('PATCH', { status })),
        cancelEvent: (id, reason) => apiFetch(`${base}/events/${id}/cancel`, jsonBody('POST', { reason })),
        deleteEvent: (id) => apiFetch(`${base}/events/${id}`, { method: 'DELETE' }),
        // Multipart: Auth.fetch always sends JSON, so this goes direct (as the push image upload does).
        uploadImage: async (file) => {
            const fd = new FormData();
            fd.append('image', file);
            const apiBase = (window.API_BASE || '').replace(/\/$/, '');
            const res = await fetch(apiBase + base + '/image', { method: 'POST', headers: { Authorization: 'Bearer ' + Auth.getToken() }, body: fd });
            const raw = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error((Array.isArray(raw.message) ? raw.message.join(' ') : raw.message) || 'The image could not be uploaded.');
            return raw.data !== undefined ? raw.data : raw;
        },
        addShowtime: (eventId, p) => apiFetch(`${base}/events/${eventId}/showtimes`, jsonBody('POST', p)),
        updateShowtime: (id, p) => apiFetch(`${base}/showtimes/${id}`, jsonBody('PUT', p)),
        cancelShowtime: (id, reason) => apiFetch(`${base}/showtimes/${id}/cancel`, jsonBody('POST', { reason })),
        deleteShowtime: (id) => apiFetch(`${base}/showtimes/${id}`, { method: 'DELETE' }),
        addType: (eventId, p) => apiFetch(`${base}/events/${eventId}/ticket-types`, jsonBody('POST', p)),
        updateType: (id, p) => apiFetch(`${base}/ticket-types/${id}`, jsonBody('PUT', p)),
        deleteType: (id) => apiFetch(`${base}/ticket-types/${id}`, { method: 'DELETE' }),
        orders: (params) => apiFetch(base + '/orders' + qs(params)),
        cancelOrder: (id, reason) => apiFetch(`${base}/orders/${id}/cancel`, jsonBody('POST', { reason })),
        lookup: (code) => apiFetch(`${base}/lookup/${encodeURIComponent(code)}`),
        checkIn: (code) => apiFetch(base + '/check-in', jsonBody('POST', { code })),
    };
})();
