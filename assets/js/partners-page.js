/**
 * Partners page (partners.html): Partner Network overview, applications and
 * partners by status, the services and profile-change review queues, and a
 * details window with every review action (documents, inspection, CAC check,
 * approve, request changes, reject, suspend, reactivate), commission, premium
 * flag, notes and the earnings ledger.
 * Requires: auth.js, rbac.js, partners.js, tabler.min.js
 */
(function () {
    'use strict';

    var bootstrap = window.tabler.bootstrap;
    var U = PartnerUI;
    var esc = U.esc;
    var P = {
        read: 'partners:read', review: 'partners:review', services: 'partners:manage_services',
        settings: 'partners:manage_settings', approvePayouts: 'partners:approve_payouts',
    };
    var DOC_TYPES = { CAC_CERTIFICATE: 'CAC certificate', OWNER_ID: "Owner's ID", UTILITY_BILL: 'Utility bill', CERTIFICATION: 'Certification', OTHER: 'Other' };
    var DOC_STATUS = { PENDING: 'bg-yellow-lt', ACCEPTED: 'bg-green-lt', REJECTED: 'bg-red-lt' };
    var INSPECTION = {
        NOT_STARTED: { label: 'Not arranged', cls: 'bg-secondary-lt' }, SCHEDULED: { label: 'Visit booked', cls: 'bg-blue-lt' },
        PASSED: { label: 'Passed', cls: 'bg-green-lt' }, FAILED: { label: 'Failed', cls: 'bg-red-lt' }, WAIVED: { label: 'Waived', cls: 'bg-teal-lt' },
    };
    var CAC = {
        NOT_CHECKED: { label: 'Not checked', cls: 'bg-secondary-lt' }, VERIFIED: { label: 'Verified', cls: 'bg-green-lt' },
        NAME_MISMATCH: { label: 'Name differs', cls: 'bg-red-lt' }, INACTIVE: { label: 'Inactive', cls: 'bg-red-lt' },
        NOT_FOUND: { label: 'Not on CAC', cls: 'bg-red-lt' }, ERROR: { label: 'Check failed', cls: 'bg-orange-lt' },
    };
    var SERVICE = { PENDING_REVIEW: { label: 'Waiting for review', cls: 'bg-yellow-lt' }, ACTIVE: { label: 'Approved', cls: 'bg-green-lt' }, REJECTED: { label: 'Rejected', cls: 'bg-red-lt' } };
    var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var FIELD_LABELS = {
        businessName: 'Business name', businessType: 'Business type', categoryId: 'Category', cacNumber: 'CAC number', address: 'Address',
        city: 'City', lga: 'LGA', state: 'State', latitude: 'Latitude', longitude: 'Longitude',
    };

    var _tab = 'PENDING_REVIEW,UNDER_REVIEW';
    var _page = 1;
    var _meta = null;
    var _partner = null;
    var _categories = [];
    var _formAction = null;
    var _searchTimer = null;

    function $(id) { return document.getElementById(id); }
    function can(p) { return RBAC.can(p); }
    function showAlert(msg, type) { U.alertBox($('page-alert'), msg, type); }

    // ── Overview ────────────────────────────────────────────────────────────

    async function loadOverview() {
        try {
            var o = await Partners.overview({ period: $('f-period').value });
            $('kpi-pending').textContent = o.partners.pendingApplications;
            $('kpi-pending-sub').textContent = o.partners.changesRequested + ' sent back for changes, ' + o.partners.drafts + ' still registering';
            $('kpi-active').textContent = o.partners.active;
            $('kpi-active-sub').textContent = o.partners.live + ' live now, ' + o.partners.suspended + ' suspended';
            $('kpi-bookings').textContent = o.bookings.total;
            $('kpi-bookings-sub').textContent = U.naira(o.grossBookingValue) + ' booking value';
            $('kpi-commission').textContent = U.naira(o.commissionRevenue);
            $('kpi-commission-sub').textContent = U.naira(o.partnerEarnings) + ' earned by partners';
            $('top-partners').innerHTML = o.topPartners.length ? o.topPartners.map(function (t) {
                return '<a href="#" class="list-group-item list-group-item-action d-flex" data-open="' + esc(t.partnerId) + '"><span>' + esc(t.businessName) + '</span><span class="ms-auto text-secondary">' + t.bookings + ' bookings · ' + U.naira(t.value) + '</span></a>';
            }).join('') : '<div class="list-group-item text-secondary">No completed bookings in this period.</div>';
            $('top-rated').innerHTML = o.highestRatedPartners.length ? o.highestRatedPartners.map(function (t) {
                return '<a href="#" class="list-group-item list-group-item-action d-flex" data-open="' + esc(t.partnerId) + '"><span>' + esc(t.businessName) + (t.isCertified ? ' ' + U.CERTIFIED : '') + '</span><span class="ms-auto text-secondary">' + U.rating({ average: t.rating, count: t.reviews }) + (t.score != null ? ' · score ' + t.score : '') + '</span></a>';
            }).join('') : '<div class="list-group-item text-secondary">No partner has 3 or more reviews yet.</div>';
            $('kpi-active-sub').textContent = o.partners.live + ' live now, ' + o.partners.suspended + ' suspended, ' + o.partners.certified + ' certified';
            $('top-services').innerHTML = o.mostBookedServices.length ? o.mostBookedServices.map(function (s) {
                return '<div class="list-group-item d-flex"><span>' + esc(s.name) + '</span><span class="ms-auto text-secondary">' + s.bookings + '</span></div>';
            }).join('') : '<div class="list-group-item text-secondary">No completed bookings in this period.</div>';
            setCount('apps', o.partners.pendingApplications);
            setCount('services', o.toDo.servicesToReview);
            setCount('changes', o.toDo.pendingChangeRequests);
        } catch (e) { /* the list still loads */ }
    }
    function setCount(key, n) {
        var el = document.querySelector('[data-count="' + key + '"]');
        if (el) el.textContent = n ? n : '';
    }

    // ── Lists ───────────────────────────────────────────────────────────────

    async function load() {
        var body = $('list-body');
        $('filters').hidden = _tab.charAt(0) === '@';
        body.innerHTML = '<tr><td class="text-center text-secondary py-5">Loading...</td></tr>';
        try {
            if (_tab === '@services') return renderServices(await Partners.services({ status: 'PENDING_REVIEW', page: _page, limit: 50 }));
            if (_tab === '@changes') return renderChanges(await Partners.changeRequests('PENDING'));
            var res = await Partners.list({
                status: _tab || undefined, search: $('f-search').value.trim() || undefined, categoryId: $('f-category').value || undefined,
                isCertified: $('f-certified').value || undefined, sort: $('f-sort').value || undefined, page: _page, limit: 25,
            });
            renderPartners(res);
        } catch (e) {
            body.innerHTML = '<tr><td class="text-center text-danger py-5">' + esc(e.message) + '</td></tr>';
        }
    }

    function pager(meta) {
        _meta = meta;
        $('page-label').textContent = meta && meta.totalPages > 1 ? 'Page ' + meta.page + ' of ' + meta.totalPages : '';
        $('btn-prev').disabled = !meta || meta.page <= 1;
        $('btn-next').disabled = !meta || meta.page >= meta.totalPages;
    }

    function renderPartners(res) {
        pager(res.meta);
        $('results-label').textContent = res.meta.total + ' partner' + (res.meta.total === 1 ? '' : 's');
        $('list-head').innerHTML = '<tr><th>Business</th><th>Owner</th><th>Location</th><th>Status</th><th>Rating &amp; score</th><th>Checks</th><th>Submitted</th><th class="text-end">Bookings</th><th></th></tr>';
        if (!res.data.length) { $('list-body').innerHTML = '<tr><td colspan="9" class="text-center text-secondary py-5">No partners here.</td></tr>'; return; }
        $('list-body').innerHTML = res.data.map(function (p) {
            var live = p.status === 'ACTIVE' ? '<div class="small mt-1 ' + (p.isLive ? 'text-green' : 'text-secondary') + '">' + (p.isLive ? '● Live' : 'Offline') + '</div>' : '';
            return '<tr>' +
                '<td><div class="d-flex align-items-center gap-2">' + (p.coverPhoto ? '<span class="avatar avatar-sm" style="background-image:url(' + esc(p.coverPhoto) + ')"></span>' : '') +
                '<div><div class="fw-semibold">' + esc(p.businessName) + (p.isPremium ? ' <span class="badge bg-purple-lt">Premium</span>' : '') + '</div><div class="small text-secondary">' + esc(p.reference) + ' · ' + esc(p.category || 'No category') + '</div></div></div></td>' +
                '<td><div>' + esc(p.owner.name) + '</div><div class="small text-secondary">' + esc(p.owner.email) + '</div></td>' +
                '<td>' + esc([p.city, p.state].filter(Boolean).join(', ') || '-') + '</td>' +
                '<td>' + U.badge(U.STATUS, p.status) + live + '</td>' +
                '<td><div>' + U.rating(p.rating) + '</div><div class="small text-secondary">' + (p.score != null ? 'Score ' + p.score : 'No score yet') + (p.isCertified ? ' ' + U.CERTIFIED : '') + '</div></td>' +
                '<td><div class="small">Visit: ' + U.badge(INSPECTION, p.inspectionStatus) + '</div><div class="small mt-1">CAC: ' + U.badge(CAC, p.cacStatus) + '</div></td>' +
                '<td>' + (p.submittedAt ? U.date(p.submittedAt) : '<span class="text-secondary">Not yet</span>') + '</td>' +
                '<td class="text-end">' + p.bookings + '</td>' +
                '<td class="text-end"><button class="btn btn-sm btn-primary" data-open="' + esc(p.id) + '">' + ((p.status === 'PENDING_REVIEW' || p.status === 'UNDER_REVIEW') && can(P.review) ? 'Review' : 'View') + '</button></td>' +
                '</tr>';
        }).join('');
    }

    function renderServices(res) {
        pager(res.meta);
        $('list-head').innerHTML = '<tr><th>Service</th><th>Partner</th><th class="text-end">Price</th><th class="text-end">Duration</th><th>Updated</th><th></th></tr>';
        if (!res.data.length) { $('list-body').innerHTML = '<tr><td colspan="6" class="text-center text-secondary py-5">No services waiting for review.</td></tr>'; return; }
        $('list-body').innerHTML = res.data.map(function (s) {
            var actions = can(P.services) ? '<div class="btn-list justify-content-end"><button class="btn btn-sm btn-success" data-svc-approve="' + esc(s.id) + '">Approve</button><button class="btn btn-sm btn-outline-danger" data-svc-reject="' + esc(s.id) + '">Reject</button></div>' : '';
            return '<tr><td><div class="fw-semibold">' + esc(s.name) + '</div><div class="small text-secondary text-wrap" style="max-width:420px">' + esc(s.description || '') + '</div>' +
                (s.images.length ? '<div class="d-flex gap-1 mt-1">' + s.images.map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener"><span class="avatar avatar-sm" style="background-image:url(' + esc(u) + ')"></span></a>'; }).join('') + '</div>' : '') + '</td>' +
                '<td><a href="#" data-open="' + esc(s.partner.id) + '">' + esc(s.partner.businessName) + '</a></td>' +
                '<td class="text-end">' + U.naira(s.price) + '</td><td class="text-end">' + s.durationMinutes + ' min</td><td>' + U.date(s.updatedAt) + '</td><td>' + actions + '</td></tr>';
        }).join('');
    }

    function changesText(changes, previous) {
        return Object.keys(changes || {}).map(function (k) {
            var label = FIELD_LABELS[k] || k;
            var nv = k === 'categoryId' ? categoryName(changes[k]) : changes[k];
            var ov = previous && previous[k] !== undefined ? (k === 'categoryId' ? categoryName(previous[k]) : previous[k]) : null;
            return '<div><span class="text-secondary">' + esc(label) + ':</span> ' + (ov != null && ov !== '' ? '<s class="text-secondary">' + esc(ov) + '</s> → ' : '') + '<strong>' + esc(nv) + '</strong></div>';
        }).join('');
    }
    function categoryName(id) { var c = _categories.find(function (x) { return x.id === id; }); return c ? c.name : id; }

    function renderChanges(rows) {
        pager(null);
        $('list-head').innerHTML = '<tr><th>Partner</th><th>Requested change</th><th>Asked</th><th></th></tr>';
        if (!rows.length) { $('list-body').innerHTML = '<tr><td colspan="4" class="text-center text-secondary py-5">No profile changes waiting.</td></tr>'; return; }
        $('list-body').innerHTML = rows.map(function (c) {
            var actions = can(P.services) ? '<div class="btn-list justify-content-end"><button class="btn btn-sm btn-success" data-chg-approve="' + esc(c.id) + '">Approve</button><button class="btn btn-sm btn-outline-danger" data-chg-reject="' + esc(c.id) + '">Reject</button></div>' : '';
            return '<tr><td><a href="#" data-open="' + esc(c.partner.id) + '">' + esc(c.partner.businessName) + '</a><div class="small text-secondary">' + esc(c.partner.reference) + '</div></td>' +
                '<td>' + changesText(c.changes, c.previous) + '</td><td>' + U.dateTime(c.createdAt) + '</td><td>' + actions + '</td></tr>';
        }).join('');
    }

    // ── Partner details ─────────────────────────────────────────────────────

    async function openPartner(id) {
        $('partner-title').textContent = 'Loading...';
        $('partner-body').innerHTML = '<div class="text-center text-secondary py-5">Loading...</div>';
        $('partner-footer').innerHTML = '';
        bootstrap.Modal.getOrCreateInstance($('modal-partner')).show();
        try {
            _partner = await Partners.get(id);
            renderPartner();
        } catch (e) {
            $('partner-body').innerHTML = '<div class="alert alert-danger">' + esc(e.message) + '</div>';
        }
    }

    function field(label, value) {
        return '<div class="col-sm-6 col-lg-4 mb-3"><div class="text-secondary small">' + esc(label) + '</div><div>' + (value === null || value === undefined || value === '' ? '<span class="text-secondary">-</span>' : value) + '</div></div>';
    }

    function renderPartner() {
        var p = _partner;
        $('partner-title').innerHTML = esc(p.businessName) + ' <span class="text-secondary small">' + esc(p.reference) + '</span> ' + U.badge(U.STATUS, p.status) +
            (p.status === 'ACTIVE' ? ' <span class="badge ' + (p.isLive ? 'bg-green' : 'bg-secondary-lt') + '">' + (p.isLive ? 'Live' : 'Offline') + '</span>' : '') +
            (p.isPremium ? ' <span class="badge bg-purple-lt">Premium</span>' : '') + (p.isCertified ? ' ' + U.CERTIFIED : '');
        var h = [];
        if (p.statusReason && p.status !== 'ACTIVE') h.push('<div class="alert alert-' + (p.status === 'SUSPENDED' || p.status === 'REJECTED' ? 'danger' : 'warning') + '"><strong>Last message to the partner:</strong> ' + esc(p.statusReason) + '</div>');
        if (p.openComplaints) h.push('<div class="alert alert-warning">' + p.openComplaints + ' open complaint' + (p.openComplaints === 1 ? '' : 's') + '. <a href="partner-complaints.html?partnerId=' + esc(p.id) + '">Open complaints</a></div>');

        // Business
        h.push('<h3 class="mb-2">Business</h3><div class="row">' +
            field('Category', esc(p.category ? p.category.name : '')) +
            field('Business type', esc((p.businessType || '').replace(/_/g, ' ').toLowerCase())) +
            field('Phone', esc(p.businessPhone)) + field('Email', esc(p.businessEmail)) +
            field('Address', esc([p.address, p.lga, p.city, p.state].filter(Boolean).join(', '))) +
            field('Map location', p.latitude != null ? '<a target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + p.latitude + ',' + p.longitude + '">' + p.latitude + ', ' + p.longitude + '</a>' : '') +
            field('Website', p.website ? '<a href="' + esc(p.website) + '" target="_blank" rel="noopener">' + esc(p.website) + '</a>' : '') +
            field('Social', Object.keys(p.socialLinks || {}).map(function (k) { return esc(k) + ': ' + esc(p.socialLinks[k]); }).join('<br>')) +
            field('Facilities', esc((p.facilities || []).join(', '))) +
            field('Parking', esc(p.parkingInfo)) + field('Accessibility', esc(p.accessibilityInfo)) +
            field('Serves at once (no staff listed)', String(p.concurrentCapacity)) +
            '</div><div class="mb-3"><div class="text-secondary small">Description</div><div style="white-space:pre-wrap">' + esc(p.description || '-') + '</div></div>');

        // Owner
        h.push('<h3 class="mb-2">Owner</h3><div class="row">' +
            field('Name', esc(p.ownerName || (p.owner.firstName + ' ' + p.owner.lastName))) +
            field('Phone', esc(p.ownerPhone || p.owner.phone) + (p.owner.phoneVerified ? ' <span class="badge bg-green-lt">verified</span>' : '')) +
            field('Email (signs in)', esc(p.owner.email) + (p.owner.emailVerified ? ' <span class="badge bg-green-lt">verified</span>' : '')) +
            field('Account created', U.date(p.owner.createdAt)) + '</div>');

        // Checks
        var insp = p.inspection;
        var cac = p.cacCheck;
        var inspBtns = can(P.review) ? '<div class="btn-list mt-2"><button class="btn btn-sm" data-act="inspection-schedule">Book visit</button><button class="btn btn-sm" data-act="inspection-result">Record result</button></div>' : '';
        var cacBtn = can(P.review) && cac.needed ? '<button class="btn btn-sm mt-2" data-act="verify-cac">Check CAC number</button>' : '';
        h.push('<h3 class="mb-2">Checks</h3><div class="row mb-3">' +
            '<div class="col-md-6"><div class="card card-sm"><div class="card-body"><div class="fw-semibold mb-1">Business inspection ' + U.badge(INSPECTION, insp.status) + '</div>' +
            (insp.scheduledAt ? '<div class="small">Visit: ' + U.dateTime(insp.scheduledAt) + '</div>' : '') +
            (insp.inspectedAt ? '<div class="small">Recorded ' + U.dateTime(insp.inspectedAt) + (insp.by ? ' by ' + esc(insp.by) : '') + '</div>' : '') +
            (insp.notes ? '<div class="small text-secondary mt-1" style="white-space:pre-wrap">' + esc(insp.notes) + '</div>' : '') + inspBtns + '</div></div></div>' +
            '<div class="col-md-6"><div class="card card-sm"><div class="card-body"><div class="fw-semibold mb-1">CAC ' + (cac.needed ? U.badge(CAC, cac.status) : '<span class="badge bg-secondary-lt">Not a registered business</span>') + '</div>' +
            (p.cacNumber ? '<div class="small">Number: <span class="font-monospace">' + esc(p.cacNumber) + '</span></div>' : '') +
            (cac.registeredName ? '<div class="small">CAC name: ' + esc(cac.registeredName) + (cac.companyStatus ? ' (' + esc(cac.companyStatus) + ')' : '') + '</div>' : '') +
            (cac.ownerListed != null ? '<div class="small">Owner listed with CAC: ' + (cac.ownerListed ? 'yes' : '<span class="text-danger">no</span>') + '</div>' : '') +
            (cac.checkedAt ? '<div class="small text-secondary">Checked ' + U.dateTime(cac.checkedAt) + '</div>' : '') + cacBtn + '</div></div></div></div>');

        // Performance (Phase 2): score, rating and Hairlux Certified
        h.push(performanceSection(p.performance, p.id));

        // Documents
        h.push('<h3 class="mb-2">Documents</h3>' + (p.documents.length ? '<div class="table-responsive mb-3"><table class="table table-sm"><tbody>' + p.documents.map(function (d) {
            var btns = '<button class="btn btn-sm" data-doc-view="' + esc(d.id) + '">View</button>' +
                (can(P.review) && d.status !== 'ACCEPTED' ? '<button class="btn btn-sm btn-outline-success" data-doc-accept="' + esc(d.id) + '">Accept</button>' : '') +
                (can(P.review) && d.status !== 'REJECTED' ? '<button class="btn btn-sm btn-outline-danger" data-doc-reject="' + esc(d.id) + '">Reject</button>' : '');
            return '<tr><td>' + esc(DOC_TYPES[d.type] || d.type) + '<div class="small text-secondary">' + esc(d.fileName) + '</div></td><td><span class="badge ' + (DOC_STATUS[d.status] || '') + '">' + esc(d.status.toLowerCase()) + '</span>' +
                (d.reviewNote ? '<div class="small text-secondary">' + esc(d.reviewNote) + '</div>' : '') + '</td><td class="text-secondary small">' + U.date(d.createdAt) + '</td><td class="text-end"><div class="btn-list justify-content-end">' + btns + '</div></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="text-secondary">No documents yet.</p>'));

        // Photos
        if (p.media.length) {
            h.push('<h3 class="mb-2">Photos and videos</h3><div class="d-flex flex-wrap gap-2 mb-3">' + p.media.map(function (m) {
                return m.kind === 'VIDEO'
                    ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener" class="btn btn-sm">Video' + (m.caption ? ': ' + esc(m.caption) : '') + '</a>'
                    : '<a href="' + esc(m.url) + '" target="_blank" rel="noopener" title="' + esc(m.caption || '') + '"><span class="avatar avatar-xl" style="background-image:url(' + esc(m.url) + ')">' + (m.isCover ? '<span class="badge bg-primary badge-notification">cover</span>' : '') + '</span></a>';
            }).join('') + '</div>');
        }

        // Services
        h.push('<h3 class="mb-2">Services</h3>' + (p.services.length ? '<div class="table-responsive mb-3"><table class="table table-sm"><thead><tr><th>Service</th><th class="text-end">Price</th><th class="text-end">Duration</th><th>Status</th><th></th></tr></thead><tbody>' + p.services.map(function (s) {
            var btns = can(P.services) ? (s.status !== 'ACTIVE' ? '<button class="btn btn-sm btn-outline-success" data-svc-approve="' + esc(s.id) + '">Approve</button>' : '') +
                (s.status !== 'REJECTED' ? '<button class="btn btn-sm btn-outline-danger" data-svc-reject="' + esc(s.id) + '">Reject</button>' : '') +
                '<button class="btn btn-sm" data-svc-toggle="' + esc(s.id) + '" data-on="' + (s.isEnabled ? '0' : '1') + '">' + (s.isEnabled ? 'Turn off' : 'Turn on') + '</button>' : '';
            return '<tr><td>' + esc(s.name) + (s.reviewNote ? '<div class="small text-danger">' + esc(s.reviewNote) + '</div>' : '') + '</td><td class="text-end">' + U.naira(s.price) + '</td><td class="text-end">' + s.durationMinutes + (s.bufferMinutes ? ' + ' + s.bufferMinutes : '') + ' min</td>' +
                '<td>' + U.badge(SERVICE, s.status) + (s.isEnabled ? '' : ' <span class="badge bg-secondary-lt">off</span>') + '</td><td class="text-end"><div class="btn-list justify-content-end">' + btns + '</div></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="text-secondary">No services yet.</p>'));

        // Staff and hours
        h.push('<div class="row mb-3"><div class="col-md-6"><h3 class="mb-2">Staff</h3>' + (p.staff.length ? '<ul class="list-unstyled mb-0">' + p.staff.map(function (s) {
            return '<li class="mb-1">' + esc(s.name) + (s.title ? ' <span class="text-secondary">· ' + esc(s.title) + '</span>' : '') + (s.isActive ? '' : ' <span class="badge bg-secondary-lt">inactive</span>') + ' <span class="small text-secondary">(' + s.serviceIds.length + ' services' + (s.ownHours ? ', own hours' : '') + ')</span></li>';
        }).join('') + '</ul>' : '<p class="text-secondary">No staff listed.</p>') + '</div>' +
            '<div class="col-md-6"><h3 class="mb-2">Opening hours</h3>' + (p.openingHours.length ? '<table class="table table-sm mb-0"><tbody>' + DAYS.map(function (d, i) {
                var r = p.openingHours.find(function (x) { return x.dayOfWeek === i; });
                return '<tr><td>' + d + '</td><td>' + (r && !r.isClosed ? esc(r.opensAt) + ' – ' + esc(r.closesAt) : '<span class="text-secondary">Closed</span>') + '</td></tr>';
            }).join('') + '</tbody></table>' : '<p class="text-secondary">Not set.</p>') + '</div></div>');

        // Money
        var eff = p.commission.effective;
        h.push('<h3 class="mb-2">Commission and earnings</h3><div class="row mb-3">' +
            field('Commission on new bookings', eff.percent + '%' + (eff.fixedAmount ? ' + ' + U.naira(eff.fixedAmount) : '') + ' <span class="text-secondary small">(' + esc(eff.scope === 'PARTNER' ? 'this partner' : eff.scope === 'CATEGORY' ? 'category rule' : eff.scope === 'DEFAULT' ? 'default' : 'none set') + ')</span>' +
                (can(P.settings) ? ' <a href="#" data-act="commission">change</a>' : '')) +
            field('Available to pay', U.naira(p.balance.available)) + field('Pending (hold period)', U.naira(p.balance.pending)) +
            field('Earned all time', U.naira(p.balance.earned)) + field('Paid out', U.naira(p.balance.paidOut)) +
            field('Payout account', p.bankAccounts.filter(function (a) { return a.isDefault; }).map(function (a) {
                return esc(a.bankName) + ' ' + esc(a.accountNumber) + '<div class="small text-secondary">' + esc(a.accountName) + (a.nameMatchesBusiness ? '' : ' <span class="text-danger">(name differs from business)</span>') + '</div>';
            }).join('') || '<span class="text-danger">None</span>') +
            '</div><div class="mb-3 btn-list"><a class="btn btn-sm" href="partner-bookings.html?partnerId=' + esc(p.id) + '">Bookings (' + Object.values(p.bookings || {}).reduce(function (a, b) { return a + b; }, 0) + ')</a>' +
            (can(P.approvePayouts) ? '<button class="btn btn-sm" data-act="adjust">Adjust balance</button>' : '') + '</div>');

        // Notes and history
        h.push('<h3 class="mb-2">Internal notes</h3><textarea class="form-control mb-2" id="admin-notes" rows="3" ' + (can(P.settings) ? '' : 'disabled') + ' placeholder="Never shown to the partner">' + esc(p.adminNotes || '') + '</textarea>' +
            (can(P.settings) ? '<div class="btn-list mb-3"><button class="btn btn-sm" data-act="save-notes">Save notes</button><button class="btn btn-sm" data-act="premium">' + (p.isPremium ? 'Remove Premium' : 'Mark as Premium') + '</button></div>' : ''));
        if (p.changeRequests.length) {
            h.push('<h3 class="mb-2">Profile changes</h3><div class="mb-3">' + p.changeRequests.map(function (c) {
                var btns = c.status === 'PENDING' && can(P.services) ? ' <button class="btn btn-sm btn-outline-success" data-chg-approve="' + esc(c.id) + '">Approve</button> <button class="btn btn-sm btn-outline-danger" data-chg-reject="' + esc(c.id) + '">Reject</button>' : '';
                return '<div class="border rounded p-2 mb-2"><div class="small text-secondary">' + U.dateTime(c.createdAt) + ' · ' + esc(c.status.toLowerCase()) + (c.reviewedBy ? ' by ' + esc(c.reviewedBy) : '') + btns + '</div>' + changesText(c.changes, c.previous) + (c.reviewNote ? '<div class="small text-secondary">' + esc(c.reviewNote) + '</div>' : '') + '</div>';
            }).join('') + '</div>');
        }
        h.push('<h3 class="mb-2">History</h3><ul class="list-unstyled small">' + p.history.map(function (e) {
            return '<li class="mb-1"><span class="text-secondary">' + U.dateTime(e.at) + '</span> · ' + (e.from && e.from !== e.to ? esc(U.STATUS[e.from] ? U.STATUS[e.from].label : e.from) + ' → ' : '') + '<strong>' + esc(U.STATUS[e.to] ? U.STATUS[e.to].label : e.to) + '</strong> · ' + esc(e.reason || '') + ' <span class="text-secondary">(' + esc(e.by) + ')</span></li>';
        }).join('') + '</ul>');

        $('partner-body').innerHTML = h.join('');
        renderFooter();
    }

    function performanceSection(perf, partnerId) {
        if (!perf) return '';
        var b = perf.breakdown || {};
        var parts = (b.parts || []).map(function (x) {
            return '<div class="mb-2"><div class="d-flex small"><span>' + esc(x.label) + '</span><span class="ms-auto text-secondary">' + x.points + ' of ' + x.weight + ' points</span></div>' +
                '<div class="progress progress-sm"><div class="progress-bar" style="width:' + Math.max(0, Math.min(100, x.value)) + '%"></div></div></div>';
        }).join('');
        var inp = b.inputs ? '<div class="small text-secondary mt-1">Last ' + b.windowDays + ' days: ' + b.inputs.completed + ' completed, ' + b.inputs.failed + ' of ' + b.inputs.handled + ' rejected, cancelled by the partner or not accepted in time.</div>' : '';
        var checks = (b.checks || []).map(function (c) {
            return '<tr><td>' + (c.met ? '<span class="text-green">✓</span>' : '<span class="text-danger">✗</span>') + ' ' + esc(c.label) + '</td><td class="text-secondary">' + esc(c.required) + '</td><td class="text-end">' + esc(c.current) + '</td></tr>';
        }).join('');
        var cert = perf.isCertified
            ? U.CERTIFIED + ' <span class="small text-secondary">since ' + U.date(perf.certifiedAt) + '</span>'
            : '<span class="badge bg-secondary-lt">Not certified</span>' + (perf.certificationLostAt ? ' <span class="small text-secondary">lost ' + U.date(perf.certificationLostAt) + '</span>' : '');
        return '<h3 class="mb-2">Performance</h3><div class="row mb-3">' +
            '<div class="col-md-6"><div class="card card-sm"><div class="card-body">' +
            '<div class="d-flex align-items-baseline mb-2"><div class="h1 mb-0 me-2">' + (perf.score != null ? perf.score : '-') + '</div><div class="text-secondary">/ 100 partner score</div></div>' +
            parts + inp +
            '<div class="small text-secondary mt-2">' + (perf.scoreUpdatedAt ? 'Updated ' + U.dateTime(perf.scoreUpdatedAt) + ' (hourly and after each review).' : 'Not worked out yet.') + ' <a href="#" data-act="recalc-score">Update now</a></div>' +
            '</div></div></div>' +
            '<div class="col-md-6"><div class="card card-sm"><div class="card-body">' +
            '<div class="fw-semibold mb-1">Rating ' + U.rating(perf.rating) + '</div>' +
            '<div class="mb-2"><a href="partner-reviews.html?partnerId=' + esc(partnerId) + '">Read reviews</a>' + (perf.hiddenReviews ? ' <span class="small text-secondary">(' + perf.hiddenReviews + ' hidden)</span>' : '') + '</div>' +
            '<div class="fw-semibold mb-1">Hairlux Certified ' + cert + '</div>' +
            (checks ? '<table class="table table-sm mb-0"><tbody>' + checks + '</tbody></table>' : '<div class="small text-secondary">Rules not checked yet.</div>') +
            '<div class="small text-secondary mt-1">Given and removed automatically. Change the rules in Partner Settings.</div>' +
            '</div></div></div></div>';
    }

    function renderFooter() {
        var p = _partner;
        var b = [];
        if (can(P.review)) {
            if (p.status === 'PENDING_REVIEW') b.push('<button class="btn" data-act="start-review">Start review</button>');
            if (p.status === 'PENDING_REVIEW' || p.status === 'UNDER_REVIEW') {
                b.push('<button class="btn btn-outline-warning" data-act="request-changes">Request changes</button>');
                b.push('<button class="btn btn-outline-danger" data-act="reject">Reject</button>');
                b.push('<button class="btn btn-success" data-act="approve">Approve</button>');
            }
            if (p.status === 'CHANGES_REQUESTED') b.push('<button class="btn btn-outline-danger" data-act="reject">Reject</button>');
            if (p.status === 'APPROVED') { b.push('<button class="btn btn-outline-danger" data-act="reject">Reject</button>'); b.push('<button class="btn btn-success" data-act="activate">Activate</button>'); }
            if (p.status === 'ACTIVE' || p.status === 'APPROVED') b.push('<button class="btn btn-outline-danger" data-act="suspend">Suspend</button>');
            if (p.status === 'SUSPENDED') b.push('<button class="btn btn-success" data-act="reactivate">Reactivate</button>');
        }
        $('partner-footer').innerHTML = '<button class="btn btn-link link-secondary me-auto" data-bs-dismiss="modal">Close</button>' + b.join('');
    }

    // ── Form modal ──────────────────────────────────────────────────────────

    function openForm(title, help, fieldsHtml, confirmLabel, confirmClass, action) {
        $('form-title').textContent = title;
        $('form-help').innerHTML = help || '';
        $('form-fields').innerHTML = fieldsHtml || '';
        $('form-error').hidden = true;
        var btn = $('btn-form-confirm');
        btn.textContent = confirmLabel || 'Confirm';
        btn.className = 'btn ' + (confirmClass || 'btn-primary');
        btn.disabled = false;
        _formAction = action;
        bootstrap.Modal.getOrCreateInstance($('modal-form')).show();
    }
    function reasonField(label, hint, required) {
        return '<label class="form-label' + (required ? ' required' : '') + '">' + esc(label) + '</label><textarea class="form-control" id="ff-reason" rows="3" maxlength="1000"></textarea>' + (hint ? '<div class="form-hint">' + esc(hint) + '</div>' : '');
    }
    function val(id) { var el = $(id); return el ? el.value.trim() : ''; }

    async function runForm() {
        if (!_formAction) return;
        var btn = $('btn-form-confirm');
        btn.disabled = true;
        $('form-error').hidden = true;
        try {
            await _formAction();
            bootstrap.Modal.getOrCreateInstance($('modal-form')).hide();
        } catch (e) {
            $('form-error').textContent = e.message;
            $('form-error').hidden = false;
        } finally { btn.disabled = false; }
    }

    async function refreshAfter(p) {
        if (p && p.id) { _partner = p; renderPartner(); }
        load(); loadOverview();
    }

    function act(name) {
        var p = _partner;
        if (!p) return;
        var id = p.id;
        var req = function (msg) { var r = val('ff-reason'); if (!r) throw new Error(msg || 'Write a reason.'); return r; };
        switch (name) {
            case 'start-review':
                return openForm('Start review', 'Moves the application to Under review and tells the partner Hairlux is checking it.', '', 'Start review', 'btn-primary', async function () { refreshAfter(await Partners.startReview(id)); });
            case 'request-changes':
                return openForm('Request changes', 'Sends the application back. The partner fixes it in the app and submits again.', reasonField('What should the partner change?', 'The partner sees this.', true), 'Send back', 'btn-warning', async function () { refreshAfter(await Partners.requestChanges(id, req())); });
            case 'reject':
                return openForm('Reject application', 'The partner cannot use the app to take bookings. This is final.', reasonField('Reason', 'The partner sees this.', true), 'Reject', 'btn-danger', async function () { refreshAfter(await Partners.reject(id, req())); });
            case 'approve':
                return openForm('Approve partner', (p.inspection.status === 'PASSED' || p.inspection.status === 'WAIVED') ? 'Approves the business, accepts its submitted documents and approves the services it submitted.' : '<span class="text-danger">Record the business inspection (passed or waived) first.</span>',
                    '<label class="form-check mb-3"><input class="form-check-input" type="checkbox" id="ff-activate" checked><span class="form-check-label">Also activate now, so the partner can go live</span></label>' + reasonField('Note (optional)', 'Kept in the history.'),
                    'Approve', 'btn-success', async function () { refreshAfter(await Partners.approve(id, val('ff-reason') || undefined, $('ff-activate').checked)); });
            case 'activate':
                return openForm('Activate partner', 'The partner can then switch GO LIVE in the app and take bookings.', '', 'Activate', 'btn-success', async function () { refreshAfter(await Partners.activate(id)); });
            case 'suspend':
                return openForm('Suspend partner', 'Hides the business from customers and switches it offline. The partner cannot go live until reactivated.',
                    reasonField('Reason', 'The partner sees this.', true) + '<label class="form-check mt-3"><input class="form-check-input" type="checkbox" id="ff-cancel"><span class="form-check-label">Also cancel upcoming bookings and refund the customers in full</span></label>',
                    'Suspend', 'btn-danger', async function () { var r = await Partners.suspend(id, req(), $('ff-cancel').checked); if (r.cancelledBookings) showAlert(r.cancelledBookings + ' booking(s) cancelled and refunded.', 'success'); refreshAfter(r); });
            case 'reactivate':
                return openForm('Reactivate partner', 'The partner can go live again.', reasonField('Note (optional)'), 'Reactivate', 'btn-success', async function () { refreshAfter(await Partners.reactivate(id, val('ff-reason') || undefined)); });
            case 'inspection-schedule':
                return openForm('Book the business visit', 'The partner is told the date and time in the app.', '<label class="form-label required">Date and time</label><input type="datetime-local" class="form-control mb-3" id="ff-at">' + reasonField('Notes (optional)', 'Internal.'),
                    'Book visit', 'btn-primary', async function () { if (!val('ff-at')) throw new Error('Choose the date and time.'); refreshAfter(await Partners.scheduleInspection(id, new Date(val('ff-at')).toISOString(), val('ff-reason') || undefined)); });
            case 'inspection-result':
                return openForm('Record inspection result', '', '<label class="form-label required">Result</label><select class="form-select mb-3" id="ff-result"><option value="PASSED">Passed</option><option value="FAILED">Failed</option><option value="WAIVED">Waived (no visit needed)</option></select>' + reasonField('What was found', 'Internal.'),
                    'Save', 'btn-primary', async function () { refreshAfter(await Partners.recordInspection(id, val('ff-result'), val('ff-reason') || undefined)); });
            case 'verify-cac':
                return openForm('Check the CAC number', 'Runs a paid Prembly lookup of ' + esc(p.cacNumber || 'the CAC number') + '. You can check again after 10 minutes.', '', 'Check CAC', 'btn-primary', async function () { refreshAfter(await Partners.verifyCac(id)); });
            case 'commission': {
                var pr = p.commission.partnerRule;
                return openForm('Commission for this partner', 'A partner rule wins over the category and default rules. Applies to new bookings.',
                    '<div class="row g-2"><div class="col-6"><label class="form-label">Percent</label><input type="number" min="0" max="100" step="0.01" class="form-control" id="ff-pct" value="' + (pr ? pr.percent : '') + '"></div>' +
                    '<div class="col-6"><label class="form-label">Fixed per booking (₦)</label><input type="number" min="0" step="0.01" class="form-control" id="ff-fixed" value="' + (pr ? pr.fixedAmount : '') + '"></div></div>' +
                    '<label class="form-check mt-3"><input class="form-check-input" type="checkbox" id="ff-clear"><span class="form-check-label">Remove this partner\'s rule (use the category/default rule)</span></label>',
                    'Save', 'btn-primary', async function () {
                        var clear = $('ff-clear').checked;
                        refreshAfter(await Partners.setCommission(id, clear ? { clear: true } : { percent: Number(val('ff-pct') || 0), fixedAmount: Number(val('ff-fixed') || 0) }));
                    });
            }
            case 'adjust':
                return openForm('Adjust balance', 'Positive adds to what Hairlux owes the partner; negative takes off. The partner is told.',
                    '<label class="form-label required">Amount (₦)</label><input type="number" step="0.01" class="form-control mb-3" id="ff-amount">' + reasonField('Why', 'The partner sees this.', true),
                    'Adjust', 'btn-primary', async function () { var a = Number(val('ff-amount')); if (!a) throw new Error('Enter an amount other than 0.'); await Partners.adjust(id, a, req()); refreshAfter(await Partners.get(id)); });
            case 'save-notes':
                return (async function () { try { refreshAfter(await Partners.update(id, { adminNotes: $('admin-notes').value })); showAlert('Notes saved.', 'success'); } catch (e) { showAlert(e.message); } })();
            case 'recalc-score':
                return (async function () { try { await Partners.recalculateScore(id); refreshAfter(await Partners.get(id)); showAlert('Score updated.', 'success'); } catch (e) { showAlert(e.message); } })();
            case 'premium':
                return (async function () { try { refreshAfter(await Partners.update(id, { isPremium: !p.isPremium })); } catch (e) { showAlert(e.message); } })();
        }
    }

    // ── Events ──────────────────────────────────────────────────────────────

    document.addEventListener('click', async function (e) {
        var t = e.target.closest('[data-open],[data-act],[data-doc-view],[data-doc-accept],[data-doc-reject],[data-svc-approve],[data-svc-reject],[data-svc-toggle],[data-chg-approve],[data-chg-reject]');
        if (!t) return;
        e.preventDefault();
        if (t.dataset.open) return openPartner(t.dataset.open);
        if (t.dataset.act) return act(t.dataset.act);
        var pid = _partner && _partner.id;
        try {
            if (t.dataset.docView) { var link = await Partners.documentUrl(pid, t.dataset.docView); window.open(link.url, '_blank', 'noopener'); return; }
            if (t.dataset.docAccept) { await Partners.reviewDocument(pid, t.dataset.docAccept, 'ACCEPTED'); return refreshAfter(await Partners.get(pid)); }
            if (t.dataset.docReject) {
                var docId = t.dataset.docReject;
                return openForm('Reject document', 'The partner is asked to upload a new one.', reasonField('What is wrong with it?', 'The partner sees this.', true), 'Reject', 'btn-danger',
                    async function () { var r = val('ff-reason'); if (!r) throw new Error('Write a reason.'); await Partners.reviewDocument(pid, docId, 'REJECTED', r); refreshAfter(await Partners.get(pid)); });
            }
            if (t.dataset.svcApprove) { await Partners.reviewService(t.dataset.svcApprove, true); showAlert('Service approved.', 'success'); return pid && $('modal-partner').classList.contains('show') ? refreshAfter(await Partners.get(pid)) : refreshAfter(); }
            if (t.dataset.svcReject) {
                var sid = t.dataset.svcReject;
                return openForm('Reject service', 'The partner sees the reason and can edit the service to resubmit it.', reasonField('Reason', '', true), 'Reject', 'btn-danger',
                    async function () { var r = val('ff-reason'); if (!r) throw new Error('Write a reason.'); await Partners.reviewService(sid, false, r); if (pid && $('modal-partner').classList.contains('show')) refreshAfter(await Partners.get(pid)); else refreshAfter(); });
            }
            if (t.dataset.svcToggle) { await Partners.setServiceEnabled(t.dataset.svcToggle, t.dataset.on === '1'); return refreshAfter(await Partners.get(pid)); }
            if (t.dataset.chgApprove) { await Partners.reviewChange(t.dataset.chgApprove, true); showAlert('Change approved.', 'success'); return pid && $('modal-partner').classList.contains('show') ? refreshAfter(await Partners.get(pid)) : refreshAfter(); }
            if (t.dataset.chgReject) {
                var cid = t.dataset.chgReject;
                return openForm('Reject profile change', 'The partner keeps the current details.', reasonField('Reason', 'The partner sees this.', true), 'Reject', 'btn-danger',
                    async function () { var r = val('ff-reason'); if (!r) throw new Error('Write a reason.'); await Partners.reviewChange(cid, false, r); if (pid && $('modal-partner').classList.contains('show')) refreshAfter(await Partners.get(pid)); else refreshAfter(); });
            }
        } catch (err) { showAlert(err.message); }
    });

    $('btn-form-confirm').addEventListener('click', runForm);
    $('status-tabs').addEventListener('click', function (e) {
        var a = e.target.closest('[data-tab]');
        if (!a) return;
        e.preventDefault();
        document.querySelectorAll('#status-tabs .nav-link').forEach(function (n) { n.classList.toggle('active', n === a); });
        _tab = a.dataset.tab;
        _page = 1;
        load();
    });
    $('f-search').addEventListener('input', function () { clearTimeout(_searchTimer); _searchTimer = setTimeout(function () { _page = 1; load(); }, 300); });
    $('f-category').addEventListener('change', function () { _page = 1; load(); });
    $('f-certified').addEventListener('change', function () { _page = 1; load(); });
    $('f-sort').addEventListener('change', function () { _page = 1; load(); });
    $('f-period').addEventListener('change', loadOverview);
    $('btn-prev').addEventListener('click', function () { if (_page > 1) { _page--; load(); } });
    $('btn-next').addEventListener('click', function () { if (_meta && _page < _meta.totalPages) { _page++; load(); } });

    document.addEventListener('DOMContentLoaded', async function () {
        if (!RBAC.applyPageGuard(P.read)) return;
        try {
            _categories = await Partners.categories();
            $('f-category').innerHTML = '<option value="">All categories</option>' + _categories.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('');
        } catch (e) { /* filter stays empty */ }
        loadOverview();
        load();
        var open = new URLSearchParams(location.search).get('id');
        if (open) openPartner(open);
    });
})();
