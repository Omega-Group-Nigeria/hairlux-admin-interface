/**
 * Staff Portal: My Certificates and Health Declaration.
 * Depends on auth.js, doc-files.js and staff-portal-app.js (escapeHtml, StaffSelf).
 */
const StaffRecords = (function () {
  let certificates = [];
  let health = null;

  const $ = (id) => document.getElementById(id);
  const STATUS = {
    PENDING: ['b-amber', 'Pending'],
    VERIFIED: ['b-green', 'Verified'],
    REJECTED: ['b-red', 'Rejected'],
  };
  const TYPE = { ACADEMIC: 'Academic', PROFESSIONAL: 'Professional' };

  async function api(path, options = {}) {
    const res = await Auth.fetch('/staff/me' + path, options);
    const raw = await res.json().catch(() => ({}));
    if (res.status === 413) throw new Error('The file is too large. It can be at most 10 MB.');
    if (!res.ok) throw new Error(Array.isArray(raw.message) ? raw.message.join(' ') : raw.message || 'Something went wrong. Please try again.');
    return raw.data;
  }
  const info = (text) => '<div style="color:var(--muted);font-size:13px;text-align:center;padding:12px">' + text + '</div>';

  // ── Certificates ─────────────────────────────────────────────────────────

  async function loadCertificates() {
    const list = $('my-certificates-list');
    try {
      certificates = await api('/certificates');
    } catch (err) {
      list.innerHTML = info('Could not load your certificates. Please try again later.');
      return;
    }
    const rejected = certificates.filter((c) => c.status === 'REJECTED').length;
    const badge = $('cert-nav-badge');
    badge.textContent = String(rejected);
    badge.style.display = rejected ? '' : 'none';

    list.innerHTML = certificates.length ? certificates.map((c) => {
      const [cls, label] = STATUS[c.status];
      const expired = c.expiresAt && c.expiresAt.slice(0, 10) < new Date().toISOString().slice(0, 10);
      const meta = [
        TYPE[c.type], c.institution, c.yearObtained,
        c.certificateNumber ? 'No. ' + c.certificateNumber : '',
        c.expiresAt ? (expired ? 'expired ' : 'expires ') + StaffSelf.formatDate(c.expiresAt) : '',
      ].filter(Boolean).map(escapeHtml).join(' &middot; ');
      return '<div class="cert-row">' +
        '<div class="cert-main"><div style="font-size:13px;font-weight:600">' + escapeHtml(c.title) + '</div>' +
        '<div style="font-size:12px;color:var(--muted)">' + meta + '</div>' +
        (c.status === 'REJECTED' ? '<div style="font-size:12px;color:var(--red);margin-top:4px">HR: ' + escapeHtml(c.rejectionReason.replace(/[.\s]+$/, '')) + '. Correct it and send it again.</div>' : '') +
        '</div><span class="badge ' + cls + '">' + label + '</span><div class="cert-actions">' +
        (c.file ? '<button type="button" class="btn btn-dark btn-sm" data-cert-view="' + c.id + '">View</button>' : '') +
        (c.status !== 'VERIFIED'
          ? '<button type="button" class="btn btn-dark btn-sm" data-cert-edit="' + c.id + '">' + (c.status === 'REJECTED' ? 'Correct' : 'Edit') + '</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-cert-remove="' + c.id + '">Remove</button>'
          : '') +
        '</div></div>';
    }).join('') : info('You have not added any certificates yet.');
  }

  function certificateForm(c) {
    closeForm();
    const v = (x) => escapeHtml(x == null ? '' : x).replace(/"/g, '&quot;');
    const field = (label, required, html) => '<div class="form-group"><label class="label">' + label + (required ? ' <span class="req">*</span>' : '') + '</label>' + html + '</div>';
    const wrap = document.createElement('div');
    wrap.className = 'oc-modal-overlay';
    wrap.id = 'cert-modal';
    wrap.innerHTML = '<form class="oc-modal-box" role="dialog" aria-label="Certificate" novalidate>' +
      '<h3>' + (c ? 'Edit certificate' : 'Add a certificate') + '</h3>' +
      '<div class="oc-modal-sub">HR will check it, and may contact the school or body that issued it.</div>' +
      field('Type', true, '<select class="input" name="type"><option value="ACADEMIC">Academic (school, polytechnic, university)</option><option value="PROFESSIONAL">Professional (training, licence, membership)</option></select>') +
      field('Certificate', true, '<input class="input" name="title" maxlength="150" placeholder="e.g. BSc Accounting" value="' + v(c && c.title) + '">') +
      field('School or body that issued it', true, '<input class="input" name="institution" maxlength="200" placeholder="e.g. University of Lagos" value="' + v(c && c.institution) + '">') +
      '<div class="g2">' +
      field('Year obtained', true, '<input class="input" name="yearObtained" type="number" inputmode="numeric" min="1950" max="' + new Date().getFullYear() + '" value="' + v(c && c.yearObtained) + '">') +
      field('Expiry date', false, '<input class="input" name="expiresAt" type="date" value="' + v(c && c.expiresAt && c.expiresAt.slice(0, 10)) + '"><div class="helper">Only if it expires</div>') +
      '</div>' +
      field('Certificate number', false, '<input class="input" name="certificateNumber" maxlength="100" value="' + v(c && c.certificateNumber) + '">') +
      field(c ? 'Replace the file' : 'Certificate file', !c, '<input class="input" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png"><div class="helper">' +
        (c && c.file ? 'Current file: ' + escapeHtml(c.file.fileName) + '. Leave empty to keep it. ' : '') + 'PDF, JPG or PNG, up to 10 MB</div>') +
      '<div data-error role="alert" style="color:var(--red);font-size:12px;margin-bottom:10px"></div>' +
      '<div class="oc-modal-actions"><button type="button" class="btn btn-ghost btn-sm" data-cancel>Cancel</button><button type="submit" class="btn btn-gold btn-sm">Send to HR</button></div></form>';
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form');
    if (c) form.elements.type.value = c.type;
    wrap.querySelector('[data-cancel]').addEventListener('click', closeForm);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = form.elements;
      const file = f.file.files[0];
      const error = form.querySelector('[data-error]');
      const problem = !f.title.value.trim() ? 'Enter the name of the certificate.'
        : !f.institution.value.trim() ? 'Enter the school or body that issued it.'
          : !f.yearObtained.value ? 'Enter the year you obtained it.'
            : !c && !file ? 'Attach a clear copy of the certificate.'
              : file && file.size > DocFiles.MAX_BYTES ? 'The file is too large. It can be at most 10 MB.' : '';
      error.textContent = problem;
      if (problem) return;
      const body = new FormData();
      ['type', 'title', 'institution', 'yearObtained'].forEach((k) => body.append(k, f[k].value.trim()));
      // Sent empty when editing, so a removed number or date is cleared.
      ['certificateNumber', 'expiresAt'].forEach((k) => { if (c || f[k].value) body.append(k, f[k].value.trim()); });
      if (file) body.append('file', file);
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Sending…';
      try {
        await api('/certificates' + (c ? '/' + c.id : ''), { method: c ? 'PATCH' : 'POST', body });
        closeForm();
        await loadCertificates();
      } catch (err) {
        error.textContent = err.message;
        btn.disabled = false;
        btn.textContent = 'Send to HR';
      }
    });
    form.elements.title.focus();
  }

  function closeForm() { const m = $('cert-modal'); if (m) m.remove(); }

  async function removeCertificate(id, btn) {
    const c = certificates.find((x) => x.id === id);
    if (!confirm('Remove "' + c.title + '"?')) return;
    btn.disabled = true;
    try {
      await api('/certificates/' + id, { method: 'DELETE' });
    } catch (err) { alert(err.message); }
    loadCertificates();
  }

  // ── Health declaration ───────────────────────────────────────────────────

  async function loadHealth() {
    try {
      health = await api('/health-declaration');
    } catch (err) {
      $('health-status').textContent = 'Could not load your declaration. Please try again later.';
      $('health-form').style.display = 'none';
      return;
    }
    const form = $('health-form');
    form.style.display = '';
    form.reset();
    if (health) {
      form.elements.hasConditions.value = String(health.hasConditions);
      form.elements.conditions.value = health.conditions || '';
      form.elements.supportNeeded.value = health.supportNeeded || '';
      form.elements.emergencyNotes.value = health.emergencyNotes || '';
    }
    $('health-status').textContent = health ? 'Last saved ' + StaffSelf.formatDate(health.updatedAt) : 'You have not made a declaration. This is voluntary.';
    $('health-withdraw').style.display = health ? '' : 'none';
    toggleHealthDetails();
  }

  function toggleHealthDetails() {
    $('health-details').style.display = $('health-form').elements.hasConditions.value === 'true' ? '' : 'none';
  }

  function healthMessage(text, bad) {
    const el = $('health-message');
    el.textContent = text;
    el.style.color = bad ? 'var(--red)' : 'var(--green)';
  }

  async function saveHealth(e) {
    e.preventDefault();
    const f = e.target.elements;
    const choice = f.hasConditions.value;
    if (!choice) return healthMessage('Choose one of the two options.', true);
    const has = choice === 'true';
    if (has && !f.conditions.value.trim()) return healthMessage('Describe the condition or challenge.', true);
    if (!has && health && health.hasConditions && !confirm('This will delete the details you declared before. Continue?')) return;
    const btn = $('health-save');
    btn.disabled = true;
    try {
      await api('/health-declaration', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(has
          ? { hasConditions: true, conditions: f.conditions.value, supportNeeded: f.supportNeeded.value, emergencyNotes: f.emergencyNotes.value }
          : { hasConditions: false }),
      });
      await loadHealth();
      healthMessage('Saved.');
    } catch (err) { healthMessage(err.message, true); }
    btn.disabled = false;
  }

  async function withdrawHealth() {
    if (!confirm('Withdraw your health declaration? It will be deleted.')) return;
    try {
      await api('/health-declaration', { method: 'DELETE' });
      await loadHealth();
      healthMessage('Your declaration has been deleted.');
    } catch (err) { healthMessage(err.message, true); }
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('cert-add').addEventListener('click', () => certificateForm(null));
    $('my-certificates-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const find = (id) => certificates.find((c) => c.id === id);
      if (btn.dataset.certView) DocFiles.openViewer(find(btn.dataset.certView).file);
      if (btn.dataset.certEdit) certificateForm(find(btn.dataset.certEdit));
      if (btn.dataset.certRemove) removeCertificate(btn.dataset.certRemove, btn);
    });
    $('health-form').addEventListener('submit', saveHealth);
    $('health-form').addEventListener('change', (e) => { if (e.target.name === 'hasConditions') { toggleHealthDetails(); healthMessage(''); } });
    $('health-withdraw').addEventListener('click', withdrawHealth);
    loadCertificates(); // fills the sidebar badge
  });

  return {
    /** Called by show(id) each time one of these screens opens. */
    open(id) {
      if (id === 'certificates') loadCertificates();
      if (id === 'health') { healthMessage(''); loadHealth(); }
    },
  };
})();
