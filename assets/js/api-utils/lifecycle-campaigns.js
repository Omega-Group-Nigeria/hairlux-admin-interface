/**
 * Lifecycle Campaign Templates API helper: /admin/lifecycle-campaigns/templates
 * Requires: auth.js (Auth.fetch)
 */
const LifecycleCampaigns = (function () {
    async function apiFetch(path, options = {}) {
        const res = await Auth.fetch(path, options);
        const raw = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(raw.message || `Request failed (${res.status})`);
        return raw.data !== undefined ? raw.data : raw;
    }

    async function getAll() {
        return apiFetch('/admin/lifecycle-campaigns/templates');
    }

    async function getOne(id) {
        return apiFetch(`/admin/lifecycle-campaigns/templates/${id}`);
    }

    async function create(payload) {
        return apiFetch('/admin/lifecycle-campaigns/templates', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
    }

    async function update(id, payload) {
        return apiFetch(`/admin/lifecycle-campaigns/templates/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
    }

    async function remove(id) {
        return apiFetch(`/admin/lifecycle-campaigns/templates/${id}`, { method: 'DELETE' });
    }

    // ── Dev Feedback Round 4, item #9: sequences ──

    async function getAllSequences() {
        return apiFetch('/admin/lifecycle-campaigns/sequences');
    }

    async function getOneSequence(id) {
        return apiFetch(`/admin/lifecycle-campaigns/sequences/${id}`);
    }

    async function createSequence(payload) {
        return apiFetch('/admin/lifecycle-campaigns/sequences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
    }

    async function updateSequence(id, payload) {
        return apiFetch(`/admin/lifecycle-campaigns/sequences/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
    }

    async function removeSequence(id) {
        return apiFetch(`/admin/lifecycle-campaigns/sequences/${id}`, { method: 'DELETE' });
    }

    // "Send to customers already in this stage": preview the count, then queue.
    async function previewExisting(id) {
        return apiFetch(`/admin/lifecycle-campaigns/templates/${id}/existing-audience`);
    }

    async function sendToExisting(id) {
        return apiFetch(`/admin/lifecycle-campaigns/templates/${id}/send-to-existing`, { method: 'POST' });
    }

    async function previewSequenceExisting(id) {
        return apiFetch(`/admin/lifecycle-campaigns/sequences/${id}/existing-audience`);
    }

    async function sendSequenceToExisting(id) {
        return apiFetch(`/admin/lifecycle-campaigns/sequences/${id}/send-to-existing`, { method: 'POST' });
    }

    // Runs lifecycle-change detection + the send pass immediately (normally
    // 01:00 daily / every 15 min). Returns the raw envelope so the page can
    // show the server's summary message.
    async function runNow() {
        const res = await Auth.fetch('/admin/lifecycle-campaigns/run-now', { method: 'POST' });
        const raw = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(raw.message || `Request failed (${res.status})`);
        return raw;
    }

    // ── SMS consent: campaigns only text people who agreed to SMS ──

    async function smsConsentSummary() {
        return apiFetch('/admin/lifecycle-campaigns/sms-consent/summary');
    }

    async function smsConsentLookup(phones) {
        return apiFetch('/admin/lifecycle-campaigns/sms-consent/lookup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phones }),
        });
    }

    /** consent true needs source (how they agreed). Returns the raw envelope for its message. */
    async function setSmsConsent(phones, consent, source) {
        const res = await Auth.fetch('/admin/lifecycle-campaigns/sms-consent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phones, consent, source: source || undefined }),
        });
        const raw = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(Array.isArray(raw.message) ? raw.message.join(' ') : raw.message || `Request failed (${res.status})`);
        return raw;
    }

    /** Sends the template as written in the form to one address (nothing is recorded). */
    async function sendTest(payload) {
        const res = await Auth.fetch('/admin/lifecycle-campaigns/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const raw = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(Array.isArray(raw.message) ? raw.message.join(' ') : raw.message || `Request failed (${res.status})`);
        return raw.data !== undefined ? raw.data : raw;
    }

    return {
        getAll, getOne, create, update, remove, sendTest,
        getAllSequences, getOneSequence, createSequence, updateSequence, removeSequence,
        runNow,
        previewExisting, sendToExisting, previewSequenceExisting, sendSequenceToExisting,
        smsConsentSummary, smsConsentLookup, setSmsConsent,
    };
})();