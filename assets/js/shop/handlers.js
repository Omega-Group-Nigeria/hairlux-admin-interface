/**
 * shop/handlers.js: loaders, CRUD actions, event binding
 */
(function (global) {
    'use strict';

    var SP = (global.ShopPage = global.ShopPage || {});
    var State = SP.State;
    var Utils = SP.Utils;
    var UI = SP.UI;
    var Api = SP.Api;
    var bootstrap = global.tabler && global.tabler.bootstrap;

    var setPageAlert = Utils.setPageAlert;
    var flashPageAlert = Utils.flashPageAlert;
    var setTableLoading = Utils.setTableLoading;
    var showSectionTableLoading = Utils.showSectionTableLoading;
    var esc = Utils.esc;
    var escAttr = Utils.escAttr;
    var buildStateSelectOptions = Utils.buildStateSelectOptions;
    var populateStateSelect = Utils.populateStateSelect;
    var regionActiveBadge = Utils.regionActiveBadge;

    var initSectionTabs = UI.initSectionTabs;
    var applySectionFromHash = UI.applySectionFromHash;
    var switchSection = UI.switchSection;
    var initProductRowDropdowns = UI.initProductRowDropdowns;
    var renderProductsTable = UI.renderProductsTable;
    var ensureProductImageManager = UI.ensureProductImageManager;
    var updateOrderStats = UI.updateOrderStats;

    // Server-side paging for the products and orders lists
    // (assets/js/simple-pager.js). A plain loadProducts()/loadOrders() call
    // (filter change, refresh) goes back to page 1; pager clicks keep the page.
    var productsPager = SimplePager.attach("#products-pager", { onChange: function () { loadProducts({ keepPage: true }); } });
    var ordersPager = SimplePager.attach("#orders-pager", { onChange: function () { loadOrders({ keepPage: true }); } });

async function loadNigerianStates() {
    if (State.nigerianStates) return State.nigerianStates;
    var res = await fetch("./assets/data/nigeria-states.json");
    if (!res.ok) throw new Error("Could not load states list");
    var data = await res.json();
    State.nigerianStates = Array.isArray(data) ? data : (data.states || []);
    populateStateSelect(document.getElementById("new-region-state"), "");
    return State.nigerianStates;
}

async function ensureNigerianStates() {
    if (!State.nigerianStates) await loadNigerianStates();
    return State.nigerianStates;
}

function loadActiveSection() {
    if (State.currentSection === "products") {
        return Promise.all([
            loadProducts(),
            loadCategoriesForFilters(),
        ]);
    }
    if (State.currentSection === "categories") return loadCategoriesTable();
    if (State.currentSection === "delivery") return loadDeliveryTable();
    if (State.currentSection === "orders") return loadOrders();
    return Promise.resolve();
}

function refreshCurrentSection() {
    showSectionTableLoading(State.currentSection);
    return loadActiveSection();
}

function initProductEvents() {
    document.getElementById("product-status-tabs").addEventListener("click", function (e) {
        e.preventDefault();
        var tab = e.target.closest("a[data-status]");
        if (!tab) return;
        document.querySelectorAll("#product-status-tabs .nav-link").forEach(function (t) { t.classList.remove("active"); });
        tab.classList.add("active");
        State.product.status = tab.dataset.status;
        State.product.view = tab.dataset.view || "";
        loadProducts({ skipStats: true });
    });
    var searchTimer;
    document.getElementById("product-filter-search").addEventListener("input", function () {
        clearTimeout(searchTimer);
        var val = this.value.trim();
        searchTimer = setTimeout(function () { State.product.search = val; loadProducts(); }, 400);
    });
    document.getElementById("product-filter-category").addEventListener("change", function () {
        State.product.categoryId = this.value;
        loadProducts();
    });
    document.getElementById("btn-product-clear").addEventListener("click", function () {
        document.getElementById("product-filter-search").value = "";
        document.getElementById("product-filter-category").value = "";
        document.querySelectorAll("#product-status-tabs .nav-link").forEach(function (t) { t.classList.remove("active"); });
        document.querySelector("#product-status-tabs .nav-link[data-status='']:not([data-view])").classList.add("active");
        State.product = { status: "", view: "", search: "", categoryId: "" };
        loadProducts();
    });
    document.getElementById("products-tbody").addEventListener("click", function (e) {
        var editBtn = e.target.closest(".btn-edit-product");
        var toggleBtn = e.target.closest(".btn-toggle-product");
        var deleteBtn = e.target.closest(".btn-delete-product");
        if (editBtn) {
            e.preventDefault();
            openProductModal(editBtn.dataset.id);
        }
        if (toggleBtn) {
            e.preventDefault();
            confirmToggleProduct(toggleBtn.dataset.id, toggleBtn.dataset.status, toggleBtn.dataset.name);
        }
        if (deleteBtn) {
            e.preventDefault();
            confirmDeleteProduct(deleteBtn.dataset.id, deleteBtn.dataset.name);
        }
    });
}

function initCategoryEvents() {
    document.getElementById("categories-tbody").addEventListener("click", function (e) {
        var editBtn = e.target.closest(".btn-cat-edit");
        var saveBtn = e.target.closest(".btn-cat-save");
        var cancelBtn = e.target.closest(".btn-cat-cancel");
        var deleteBtn = e.target.closest(".btn-cat-delete");
        if (editBtn) editCategoryInline(editBtn.dataset.id, editBtn.dataset.name, editBtn.dataset.desc);
        if (saveBtn) saveCategoryInline(saveBtn.dataset.id);
        if (cancelBtn) loadCategoriesTable();
        if (deleteBtn) confirmDeleteCategory(deleteBtn.dataset.id, deleteBtn.dataset.name);
    });
}

function initDeliveryEvents() {
    document.getElementById("delivery-tbody").addEventListener("click", function (e) {
        var editBtn = e.target.closest(".btn-region-edit");
        var saveBtn = e.target.closest(".btn-region-save");
        var cancelBtn = e.target.closest(".btn-region-cancel");
        var deleteBtn = e.target.closest(".btn-region-delete");
        if (editBtn) editRegionInline(editBtn.dataset.id, editBtn.dataset.name, editBtn.dataset.state, editBtn.dataset.fee, editBtn.dataset.active === "true");
        if (saveBtn) saveRegionInline(saveBtn.dataset.id);
        if (cancelBtn) loadDeliveryTable();
        if (deleteBtn) confirmDeleteRegion(deleteBtn.dataset.id, deleteBtn.dataset.name);
    });
}

function initOrderEvents() {
    var orderSearchTimer;
    document.getElementById("order-status-tabs").addEventListener("click", function (e) {
        e.preventDefault();
        var tab = e.target.closest("a[data-status]");
        if (!tab) return;
        document.querySelectorAll("#order-status-tabs .nav-link").forEach(function (t) { t.classList.remove("active"); });
        tab.classList.add("active");
        State.order.status = tab.dataset.status;
        loadOrders();
    });
    document.getElementById("order-filter-search").addEventListener("input", function () {
        clearTimeout(orderSearchTimer);
        var val = this.value.trim();
        orderSearchTimer = setTimeout(function () { State.order.search = val; loadOrders(); }, 400);
    });
    document.getElementById("order-filter-start").addEventListener("change", function () { State.order.startDate = this.value; loadOrders(); });
    document.getElementById("order-filter-end").addEventListener("change", function () { State.order.endDate = this.value; loadOrders(); });
    document.getElementById("btn-order-clear").addEventListener("click", function () {
        document.getElementById("order-filter-search").value = "";
        document.getElementById("order-filter-start").value = "";
        document.getElementById("order-filter-end").value = "";
        document.querySelector("#order-status-tabs .nav-link[data-status='']").classList.add("active");
        document.querySelectorAll("#order-status-tabs .nav-link:not([data-status=''])").forEach(function (t) { t.classList.remove("active"); });
        State.order = { status: "", startDate: "", endDate: "", search: "" };
        loadOrders();
    });
    document.getElementById("orders-tbody").addEventListener("click", function (e) {
        var row = e.target.closest(".order-row");
        if (row) openOrderDetail(row.dataset.id);
    });
}

function loadProductSection() {
    showSectionTableLoading("products");
    return Promise.all([
        loadProducts(),
        loadCategoriesForFilters(),
    ]);
}

async function loadCategoriesForFilters() {
    try {
        State.categories = await Api.getCategories();
        var sel = document.getElementById("product-filter-category");
        var modalSel = document.getElementById("product-category");
        var opts = '<option value="">All categories</option>' + State.categories.map(function (c) {
            return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
        }).join("");
        sel.innerHTML = opts;
        modalSel.innerHTML = '<option value="">Select…</option>' + State.categories.map(function (c) {
            return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
        }).join("");
        document.getElementById("stat-products-categories").textContent = State.categories.length;
    } catch (e) { console.warn(e); }
}

function listTotal(result) {
    return result.meta && result.meta.total != null ? Number(result.meta.total) : result.items.length;
}

// The cards count over the same search and category as the list (2026-12-20).
var productStatsSeq = 0;
async function loadProductStats() {
    var seq = ++productStatsSeq;
    var ids = ["stat-products-total", "stat-products-active", "stat-products-inactive", "stat-products-out", "stat-products-expired"];
    try {
        var s = await Api.getProductStats({
            search: State.product.search || undefined,
            categoryId: State.product.categoryId || undefined,
        });
        if (seq !== productStatsSeq) return; // a newer filter is loading
        var vals = [s.total, s.active, s.inactive, s.outOfStock, s.expired];
        ids.forEach(function (id, i) { document.getElementById(id).textContent = vals[i] != null ? vals[i] : "-"; });
        var parts = [];
        if (State.product.search) parts.push('"' + State.product.search + '"');
        if (State.product.categoryId) {
            var cat = (State.categories || []).find(function (c) { return c.id === State.product.categoryId; });
            parts.push(cat ? cat.name : "one category");
        }
        document.getElementById("product-filter-note").textContent = parts.length ? "Cards show products matching " + parts.join(" in ") : "";
    } catch (e) { console.warn(e); }
}

async function loadProducts(opts) {
    if (!(opts && opts.keepPage)) productsPager.reset();
    if (!(opts && (opts.keepPage || opts.skipStats))) loadProductStats();
    setTableLoading("products-tbody", 7);
    document.getElementById("products-results-label").textContent = "Loading…";
    var tbody = document.getElementById("products-tbody");
    try {
        var result = await Api.getProducts({
            status: State.product.status || undefined,
            view: State.product.view || undefined,
            search: State.product.search || undefined,
            categoryId: State.product.categoryId || undefined,
            page: productsPager.page,
            limit: productsPager.perPage,
        });
        var rows = result.items;
        var total = listTotal(result);
        productsPager.setTotal(total);
        document.getElementById("products-results-label").textContent = total + " product" + (total !== 1 ? "s" : "");
        document.getElementById("products-pagination").textContent = total + " product" + (total !== 1 ? "s" : "") + " found";
        renderProductsTable(rows);
    } catch (e) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
    }
}

async function openProductModal(id) {
    if (!RBAC.can(Shop.PERMISSIONS.MANAGE_PRODUCTS)) return;
    var images = ensureProductImageManager();
    State.editProductId = id;
    images.reset();
    document.getElementById("modal-product-error").classList.add("d-none");
    document.getElementById("modal-product-title").textContent = id ? "Edit Product" : "Add Product";
    document.getElementById("btn-save-product").textContent = id ? "Save Changes" : "Create Product";
    document.getElementById("product-status-row").style.display = id ? "" : "none";
    document.getElementById("product-name").value = "";
    document.getElementById("product-description").value = "";
    document.getElementById("product-price").value = "";
    document.getElementById("product-stock").value = "";
    document.getElementById("product-expiry").value = "";
    await loadCategoriesForFilters();
    if (id) {
        try {
            var p = await Api.getProduct(id);
            document.getElementById("product-name").value = p.name || "";
            document.getElementById("product-description").value = p.description || "";
            document.getElementById("product-category").value = p.categoryId || "";
            document.getElementById("product-price").value = p.price ?? "";
            document.getElementById("product-stock").value = p.stock ?? "";
            document.getElementById("product-expiry").value = p.expiryDate || "";
            document.getElementById("product-status").value = p.status || "ACTIVE";
            State.editProductStatus = p.status || "ACTIVE";
            images.loadProduct(p);
        } catch (e) {
            document.getElementById("modal-product-error").textContent = e.message;
            document.getElementById("modal-product-error").classList.remove("d-none");
        }
    }
    new bootstrap.Modal(document.getElementById("modal-product")).show();
}

async function saveProduct() {
    var errEl = document.getElementById("modal-product-error");
    errEl.classList.add("d-none");
    var name = document.getElementById("product-name").value.trim();
    var description = document.getElementById("product-description").value.trim();
    var categoryId = document.getElementById("product-category").value;
    var price = parseFloat(document.getElementById("product-price").value);
    var stock = parseInt(document.getElementById("product-stock").value, 10);
    var status = document.getElementById("product-status").value;
    if (!name || !categoryId || isNaN(price) || isNaN(stock)) {
        errEl.textContent = "Please fill in all required fields.";
        errEl.classList.remove("d-none");
        return;
    }
    var images = ensureProductImageManager();
    var imageValidation = images.validate();
    if (!imageValidation.ok) {
        errEl.textContent = imageValidation.message;
        errEl.classList.remove("d-none");
        return;
    }
    var fd = new FormData();
    fd.append("name", name);
    fd.append("description", description);
    fd.append("categoryId", categoryId);
    fd.append("price", price);
    fd.append("stock", stock);
    // Empty clears a date on edit; left out on create when blank.
    var expiry = document.getElementById("product-expiry").value;
    if (expiry || State.editProductId) fd.append("expiryDate", expiry);
    images.appendToFormData(fd);
    var btn = document.getElementById("btn-save-product");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-inline me-1"></span>Saving…';
    try {
        if (State.editProductId) {
            await Api.updateProduct(State.editProductId, fd);
            if (status !== State.editProductStatus) await Api.updateProductStatus(State.editProductId, status);
        } else {
            await Api.createProduct(fd);
        }
        bootstrap.Modal.getInstance(document.getElementById("modal-product")).hide();
        loadProductSection();
        flashPageAlert("success", State.editProductId ? "Product updated successfully." : "Product created successfully.");
    } catch (e) {
        errEl.textContent = e.message || "Failed to save product.";
        errEl.classList.remove("d-none");
    } finally {
        btn.disabled = false;
        btn.textContent = State.editProductId ? "Save Changes" : "Create Product";
    }
}

function confirmToggleProduct(id, status, name) {
    var newStatus = status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    State.pendingOp = { type: "toggleProduct", id: id, newStatus: newStatus };
    document.getElementById("confirm-title").textContent = newStatus === "INACTIVE" ? "Deactivate Product" : "Activate Product";
    document.getElementById("confirm-msg").textContent = 'Change "' + name + '" to ' + newStatus + "?";
    document.getElementById("confirm-notes-wrap").classList.add("d-none");
    document.getElementById("btn-confirm-action").className = "btn btn-warning";
    document.getElementById("btn-confirm-action").textContent = "Confirm";
    new bootstrap.Modal(document.getElementById("modal-confirm")).show();
}

function confirmDeleteProduct(id, name) {
    State.pendingOp = { type: "deleteProduct", id: id };
    document.getElementById("confirm-title").textContent = "Delete Product";
    document.getElementById("confirm-msg").textContent = 'Permanently delete "' + name + '"?';
    document.getElementById("confirm-notes-wrap").classList.add("d-none");
    document.getElementById("btn-confirm-action").className = "btn btn-danger";
    document.getElementById("btn-confirm-action").textContent = "Delete";
    new bootstrap.Modal(document.getElementById("modal-confirm")).show();
}

async function loadCategoriesTable() {
    setTableLoading("categories-tbody", 4, "py-4");
    var tbody = document.getElementById("categories-tbody");
    try {
        var cats = await Api.getCategories();
        if (!cats.length) {
            tbody.innerHTML = '<tr><td colspan="4" class="text-center text-secondary py-4">No categories yet.</td></tr>';
            return;
        }
        tbody.innerHTML = cats.map(function (c) {
            var actions = "";
            if (RBAC.can(Shop.PERMISSIONS.MANAGE_CATEGORIES)) {
                actions = '<div class="d-flex gap-1">' +
                    '<button class="btn btn-sm btn-ghost-primary btn-cat-edit" data-id="' + c.id + '" data-name="' + escAttr(c.name) + '" data-desc="' + escAttr(c.description || "") + '">Edit</button>' +
                    '<button class="btn btn-sm btn-ghost-danger btn-cat-delete" data-id="' + c.id + '" data-name="' + escAttr(c.name) + '">Delete</button></div>';
            }
            return '<tr data-id="' + c.id + '"><td class="fw-semibold">' + esc(c.name) + '</td><td class="text-secondary small">' + esc(c.description || "-") + '</td><td class="text-center">' + (c.productCount || 0) + '</td><td>' + actions + '</td></tr>';
        }).join("");
    } catch (e) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
    }
}

function openCategoryModal() {
    if (!RBAC.can(Shop.PERMISSIONS.MANAGE_CATEGORIES)) return;
    document.getElementById("modal-category-error").classList.add("d-none");
    document.getElementById("new-category-name").value = "";
    document.getElementById("new-category-desc").value = "";
    new bootstrap.Modal(document.getElementById("modal-category")).show();
    setTimeout(function () { document.getElementById("new-category-name").focus(); }, 300);
}

async function addCategory() {
    if (!RBAC.can(Shop.PERMISSIONS.MANAGE_CATEGORIES)) return;
    var errEl = document.getElementById("modal-category-error");
    errEl.classList.add("d-none");
    var nameEl = document.getElementById("new-category-name");
    var descEl = document.getElementById("new-category-desc");
    var name = nameEl.value.trim();
    var desc = descEl.value.trim();
    if (!name) {
        errEl.textContent = "Please enter a category name.";
        errEl.classList.remove("d-none");
        nameEl.classList.add("is-invalid");
        return;
    }
    nameEl.classList.remove("is-invalid");
    var btn = document.getElementById("btn-save-category");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-inline me-1"></span>Adding…';
    try {
        await Api.createCategory({ name: name, description: desc });
        bootstrap.Modal.getInstance(document.getElementById("modal-category")).hide();
        loadCategoriesTable();
        if (State.currentSection === "products") loadCategoriesForFilters();
        flashPageAlert("success", "Category added successfully.");
    } catch (e) {
        errEl.textContent = e.message || "Failed to add category.";
        errEl.classList.remove("d-none");
    } finally {
        btn.disabled = false;
        btn.textContent = "Add Category";
    }
}

function editCategoryInline(id, name, desc) {
    var row = document.querySelector('#categories-tbody tr[data-id="' + id + '"]');
    if (!row) return;
    row.innerHTML =
        '<td><input class="form-control form-control-sm" id="edit-cat-name" value="' + escAttr(name) + '"></td>' +
        '<td><input class="form-control form-control-sm" id="edit-cat-desc" value="' + escAttr(desc) + '"></td><td></td>' +
        '<td><div class="d-flex gap-1"><button class="btn btn-sm btn-success btn-cat-save" data-id="' + id + '">Save</button><button class="btn btn-sm btn-outline-secondary btn-cat-cancel">Cancel</button></div></td>';
}

async function saveCategoryInline(id) {
    var name = document.getElementById("edit-cat-name").value.trim();
    var desc = document.getElementById("edit-cat-desc").value.trim();
    if (!name) return;
    try {
        await Api.updateCategory(id, { name: name, description: desc });
        loadCategoriesTable();
        flashPageAlert("success", "Category updated successfully.");
    } catch (e) { flashPageAlert("danger", e.message || "Failed to update category."); }
}

function confirmDeleteCategory(id, name) {
    State.pendingOp = { type: "deleteCategory", id: id };
    document.getElementById("confirm-title").textContent = "Delete Category";
    document.getElementById("confirm-msg").textContent = 'Delete "' + name + '"? Fails if products are still assigned.';
    document.getElementById("confirm-notes-wrap").classList.add("d-none");
    document.getElementById("btn-confirm-action").className = "btn btn-danger";
    document.getElementById("btn-confirm-action").textContent = "Delete";
    new bootstrap.Modal(document.getElementById("modal-confirm")).show();
}

async function loadDeliveryTable() {
    setTableLoading("delivery-tbody", 5, "py-4");
    var tbody = document.getElementById("delivery-tbody");
    try {
        var regions = await Api.getDeliveryRegions();
        if (!regions.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="text-center text-secondary py-4">No delivery regions configured.</td></tr>';
            return;
        }
        tbody.innerHTML = regions.map(function (r) {
            var fee = r.deliveryFee != null ? r.deliveryFee : r.fee;
            var isActive = r.isActive !== false;
            var actions = "";
            if (RBAC.can(Shop.PERMISSIONS.MANAGE_DELIVERY)) {
                actions = '<div class="d-flex gap-1">' +
                    '<button class="btn btn-sm btn-ghost-primary btn-region-edit" data-id="' + r.id + '" data-name="' + escAttr(r.name) + '" data-state="' + escAttr(r.state) + '" data-fee="' + fee + '" data-active="' + (isActive ? "true" : "false") + '">Edit</button>' +
                    '<button class="btn btn-sm btn-ghost-danger btn-region-delete" data-id="' + r.id + '" data-name="' + escAttr(r.name) + '">Delete</button></div>';
            }
            var cityCell = r.city
                ? esc(r.state) + ' <span class="badge bg-blue-lt ms-1">' + esc(r.city) + '</span>'
                : esc(r.state) + ' <span class="text-secondary small">state-wide</span>';
            return '<tr data-id="' + r.id + '"><td class="fw-semibold">' + esc(r.name) + '</td><td>' + cityCell + '</td><td>' + Shop.formatMoney(fee) + '</td><td>' + regionActiveBadge(isActive) + '</td><td>' + actions + '</td></tr>';
        }).join("");
    } catch (e) {
        tbody.innerHTML = '<tr><td colspan="5" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
    }
}

async function openRegionModal() {
    if (!RBAC.can(Shop.PERMISSIONS.MANAGE_DELIVERY)) return;
    document.getElementById("modal-region-error").classList.add("d-none");
    document.getElementById("new-region-name").value = "";
    document.getElementById("new-region-fee").value = "";
    document.getElementById("new-region-active").checked = true;
    try {
        await ensureNigerianStates();
    } catch (e) {
        flashPageAlert("danger", e.message || "Failed to load states list.");
        return;
    }
    populateRegionStateSelect();
    resetRegionCitySelect();
    toggleRegionNameField();
    bindRegionModalEvents();
    new bootstrap.Modal(document.getElementById("modal-region")).show();
    setTimeout(function () { document.getElementById("new-region-name").focus(); }, 300);
}

/** States for the region modal: same reference data as the settings "Add Service Areas" picker (NG_CITIES), falling back to the states JSON. */
function regionStateList() {
    if (global.NG_CITIES && typeof global.NG_CITIES === "object") {
        return Object.keys(global.NG_CITIES).sort();
    }
    return State.nigerianStates || [];
}

function populateRegionStateSelect() {
    var el = document.getElementById("new-region-state");
    el.innerHTML = '<option value="">Select state…</option>' + regionStateList().map(function (s) {
        return '<option value="' + escAttr(s) + '">' + esc(s) + '</option>';
    }).join("");
}

/** City multiselect state: locked until a state is chosen. */
function resetRegionCitySelect() {
    var el = document.getElementById("new-region-city");
    el.innerHTML = '<option value="">Select a state first…</option>';
    el.disabled = true;
    if (global.MultiSelect) {
        global.MultiSelect.attach("new-region-city");
        global.MultiSelect.refresh("new-region-city");
        global.MultiSelect.clear("new-region-city");
        global.MultiSelect.setLocked("new-region-city", true, {
            message: "Select a state first to load its cities.",
        });
    }
}

function onRegionStateChange() {
    var state = document.getElementById("new-region-state").value;
    var cityEl = document.getElementById("new-region-city");
    var cities = (global.NG_CITIES && global.NG_CITIES[state]) || [];
    if (state && cities.length) {
        cityEl.innerHTML = cities.map(function (c) {
            return '<option value="' + escAttr(c) + '">' + esc(c) + '</option>';
        }).join("");
        cityEl.disabled = false;
        if (global.MultiSelect) {
            global.MultiSelect.refresh("new-region-city");
            global.MultiSelect.clear("new-region-city");
            global.MultiSelect.setLocked("new-region-city", false);
        }
    } else {
        resetRegionCitySelect();
        if (state) {
            flashPageAlert("warning", 'No city list available for "' + state + '": the region will be state-wide.');
        }
    }
    toggleRegionNameField();
}

function selectedRegionCities() {
    var cityEl = document.getElementById("new-region-city");
    return Array.from(cityEl.selectedOptions)
        .map(function (opt) { return (opt.value || "").trim(); })
        .filter(function (v) { return v !== ""; });
}

/**
 * The region name applies to single creates only (0 or 1 city selected).
 * With 2+ cities the bulk `locations` payload names each region after its
 * city, so the field is hidden.
 */
function toggleRegionNameField() {
    var cities = selectedRegionCities();
    var single = cities.length <= 1;
    document.getElementById("new-region-name-group").style.display = single ? "" : "none";
}

var regionModalEventsBound = false;
function bindRegionModalEvents() {
    if (regionModalEventsBound) return;
    regionModalEventsBound = true;
    document.getElementById("new-region-state").addEventListener("change", onRegionStateChange);
    document.getElementById("new-region-city").addEventListener("change", toggleRegionNameField);
}

async function addDeliveryRegion() {
    if (!RBAC.can(Shop.PERMISSIONS.MANAGE_DELIVERY)) return;
    var errEl = document.getElementById("modal-region-error");
    errEl.classList.add("d-none");
    var state = document.getElementById("new-region-state").value.trim();
    var cities = selectedRegionCities();
    var name = document.getElementById("new-region-name").value.trim();
    var deliveryFee = parseFloat(document.getElementById("new-region-fee").value);
    var isActive = document.getElementById("new-region-active").checked;
    if (!state || isNaN(deliveryFee)) {
        errEl.textContent = "Please select a state and enter a delivery fee.";
        errEl.classList.remove("d-none");
        return;
    }
    // Exactly one of: state (single) / locations (bulk). City-less = state-wide default fee.
    var payload;
    if (!cities.length) {
        payload = { name: name || state, state: state, deliveryFee: deliveryFee, isActive: isActive };
    } else if (cities.length === 1) {
        payload = { name: name || cities[0], state: state, city: cities[0], deliveryFee: deliveryFee, isActive: isActive };
    } else {
        payload = {
            locations: cities.map(function (c) { return { state: state, city: c }; }),
            deliveryFee: deliveryFee,
            isActive: isActive,
        };
    }
    var btn = document.getElementById("btn-save-region");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-inline me-1"></span>Adding…';
    try {
        await Api.createDeliveryRegion(payload);
        flashPageAlert("success", cities.length > 1
            ? "Delivery regions created successfully for " + cities.length + " cities in " + state + "."
            : "Delivery region added successfully.");
        bootstrap.Modal.getInstance(document.getElementById("modal-region")).hide();
        loadDeliveryTable();
    } catch (e) {
        errEl.textContent = e.message || "Failed to add region.";
        errEl.classList.remove("d-none");
    } finally {
        btn.disabled = false;
        btn.textContent = "Add Region";
    }
}

async function editRegionInline(id, name, state, fee, isActive) {
    var row = document.querySelector('#delivery-tbody tr[data-id="' + id + '"]');
    if (!row) return;
    try {
        await ensureNigerianStates();
    } catch (e) {
        flashPageAlert("danger", e.message || "Failed to load states list.");
        return;
    }
    var matchedState = (State.nigerianStates || []).find(function (s) {
        return s.toLowerCase() === String(state || "").toLowerCase();
    }) || state;
    var active = isActive !== false;
    row.innerHTML =
        '<td><input class="form-control form-control-sm" id="edit-region-name" value="' + escAttr(name) + '"></td>' +
        '<td><select class="form-select form-select-sm" id="edit-region-state">' + buildStateSelectOptions(matchedState, true) + '</select></td>' +
        '<td><input type="number" class="form-control form-control-sm" id="edit-region-fee" value="' + fee + '" min="0" step="100"></td>' +
        '<td><select class="form-select form-select-sm" id="edit-region-active"><option value="true"' + (active ? " selected" : "") + '>Active</option><option value="false"' + (!active ? " selected" : "") + '>Inactive</option></select></td>' +
        '<td><div class="d-flex gap-1"><button class="btn btn-sm btn-success btn-region-save" data-id="' + id + '">Save</button><button class="btn btn-sm btn-outline-secondary btn-region-cancel">Cancel</button></div></td>';
}

async function saveRegionInline(id) {
    var name = document.getElementById("edit-region-name").value.trim();
    var state = document.getElementById("edit-region-state").value.trim();
    var deliveryFee = parseFloat(document.getElementById("edit-region-fee").value);
    var isActive = document.getElementById("edit-region-active").value === "true";
    if (!name || !state || isNaN(deliveryFee)) return;
    try {
        await Api.updateDeliveryRegion(id, { name: name, state: state, deliveryFee: deliveryFee, isActive: isActive });
        loadDeliveryTable();
        flashPageAlert("success", "Delivery region updated successfully.");
    } catch (e) { flashPageAlert("danger", e.message || "Failed to update delivery region."); }
}

function confirmDeleteRegion(id, name) {
    State.pendingOp = { type: "deleteRegion", id: id };
    document.getElementById("confirm-title").textContent = "Delete Delivery Region";
    document.getElementById("confirm-msg").textContent = 'Delete region "' + name + '"?';
    document.getElementById("confirm-notes-wrap").classList.add("d-none");
    document.getElementById("btn-confirm-action").className = "btn btn-danger";
    document.getElementById("btn-confirm-action").textContent = "Delete";
    new bootstrap.Modal(document.getElementById("modal-confirm")).show();
}

/** Order stat cards: counted server-side (one limit=1 query per status,
 * reading meta.total) so they cover every matching order, not just the
 * current page. Uses the date/search filters but not the status tab. */
async function loadOrderStats() {
    var base = {
        startDate: State.order.startDate || undefined,
        endDate: State.order.endDate || undefined,
        search: State.order.search || undefined,
        limit: 1,
    };
    function count(status) {
        return Api.getOrders(Object.assign({}, base, { status: status })).then(listTotal);
    }
    try {
        var c = await Promise.all([count(undefined), count("CONFIRMED"), count("PROCESSING"), count("SHIPPED"), count("DELIVERED")]);
        updateOrderStats({ total: c[0], pending: c[1] + c[2], shipped: c[3], delivered: c[4] });
    } catch (e) { console.warn(e); }
}

async function loadOrders(opts) {
    if (!(opts && opts.keepPage)) ordersPager.reset();
    setTableLoading("orders-tbody", 6);
    document.getElementById("orders-results-label").textContent = "Loading…";
    var tbody = document.getElementById("orders-tbody");
    try {
        var result = await Api.getOrders({
            status: State.order.status || undefined,
            startDate: State.order.startDate || undefined,
            endDate: State.order.endDate || undefined,
            search: State.order.search || undefined,
            page: ordersPager.page,
            limit: ordersPager.perPage,
        });
        var rows = result.items;
        var total = listTotal(result);
        ordersPager.setTotal(total);
        loadOrderStats();
        document.getElementById("orders-results-label").textContent = total + " order" + (total !== 1 ? "s" : "");
        if (typeof Layout !== "undefined" && Layout.refreshShopOrderBadge) Layout.refreshShopOrderBadge();
        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="text-center text-secondary py-5">No orders found.</td></tr>';
            return;
        }
        tbody.innerHTML = rows.map(function (o) {
            var itemCount = (o.items || []).reduce(function (sum, i) { return sum + (i.quantity || 1); }, 0);
            var customer = (o.user && (o.user.firstName || o.user.email)) ? [o.user.firstName, o.user.lastName].filter(Boolean).join(" ") || o.user.email : (o.userId ? o.userId.slice(0, 8) + "…" : "-");
            return '<tr class="order-row" data-id="' + o.id + '">' +
                '<td><span class="fw-semibold">' + esc(Shop.orderRef(o)) + '</span></td>' +
                '<td class="small">' + esc(customer) + '</td>' +
                '<td class="small">' + itemCount + ' item' + (itemCount !== 1 ? "s" : "") + '</td>' +
                '<td class="fw-semibold">' + Shop.formatMoney(o.totalAmount) +
                    (o.paymentMethod === "PAY_ON_DELIVERY" ? '<div class="small fw-normal ' + (o.balanceDue > 0 ? 'text-warning' : 'text-secondary') + '">Pay on Delivery' + (o.balanceDue > 0 ? ': ' + Shop.formatMoney(o.balanceDue) + ' due' : ', paid') + '</div>' : '') + '</td>' +
                '<td>' + Shop.statusBadge(o.status) + '</td>' +
                '<td class="text-secondary small">' + Shop.formatDateTime(o.createdAt) + '</td></tr>';
        }).join("");
    } catch (e) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">' + esc(e.message) + '</td></tr>';
    }
}

/** Marketplace Phase 2: how the order is paid, and any Pay on Delivery balance. */
function paymentHtml(o) {
    var pod = o.paymentMethod === "PAY_ON_DELIVERY";
    var BAL = { WALLET: "Wallet", TRANSFER: "Bank transfer", CASH: "Cash", POS: "POS", COURIER: "Fez rider (cash on delivery)" };
    var rows =
        '<div class="d-flex justify-content-between"><span>Method</span><span>' + (pod ? "Pay on Delivery" : "Wallet") + (o.channel === "web" ? ' <span class="badge bg-secondary-lt">Web</span>' : "") + '</span></div>' +
        (o.podHandlingFee > 0 ? '<div class="d-flex justify-content-between"><span>Pay on Delivery handling fee</span><span>' + Shop.formatMoney(o.podHandlingFee) + '</span></div>' : "") +
        '<div class="d-flex justify-content-between"><span>Received</span><span>' + Shop.formatMoney(o.amountPaid) + '</span></div>' +
        (o.refundedAmount > 0 ? '<div class="d-flex justify-content-between"><span>Refunded</span><span>' + Shop.formatMoney(o.refundedAmount) + '</span></div>' : "") +
        (pod ? '<div class="d-flex justify-content-between fw-semibold"><span>Balance due</span><span class="' + (o.balanceDue > 0 ? "text-warning" : "") + '">' + Shop.formatMoney(o.balanceDue) + '</span></div>' : "") +
        (o.balancePaidAt ? '<div class="text-secondary mt-1">Balance paid ' + Shop.formatDateTime(o.balancePaidAt) + ' by ' + esc(BAL[o.balancePaymentMethod] || o.balancePaymentMethod || "-") + (o.balanceReference ? " (" + esc(o.balanceReference) + ")" : "") + '</div>' : "");
    var form = "";
    if (pod && o.balanceDue > 0 && o.courierCollects && o.status !== "CANCELLED") {
        form = '<div class="mt-3 p-2 rounded bg-azure-lt small">Booked with Fez as cash on delivery: the rider collects ' + Shop.formatMoney(o.courierCollects) +
            '. It is recorded as paid when Fez marks the order delivered, and Fez pays it to Hairlux.</div>';
    } else if (pod && o.balanceDue > 0 && o.status !== "CANCELLED" && RBAC.can(Shop.PERMISSIONS.RECORD_PAYMENTS)) {
        form = '<div class="mt-3 p-2 rounded bg-warning-lt"><div class="small mb-2">The customer\'s delivery code is released once the balance is paid. If they paid Hairlux outside the wallet, record it here.</div>' +
            '<div class="row g-2"><div class="col-5"><select class="form-select form-select-sm" id="bal-method"><option value="TRANSFER">Bank transfer</option><option value="CASH">Cash</option><option value="POS">POS</option></select></div>' +
            '<div class="col-7"><input class="form-control form-control-sm" id="bal-ref" maxlength="120" placeholder="Reference or receipt no."></div></div>' +
            '<button class="btn btn-sm btn-warning mt-2 w-100" id="btn-record-balance">Record ' + Shop.formatMoney(o.balanceDue) + ' received</button></div>';
    }
    return '<div class="p-3 border-bottom small"><div class="subheader mb-2">Payment</div>' + rows + form + '</div>';
}

var STAGE_LABEL = { PICKING: "Picking", QUALITY_CHECK: "Quality check", READY_FOR_DISPATCH: "Ready for dispatch" };

/** Marketplace Phase 4: what to pick, and from where (Hairlux stock or a vendor's stock at the Receiving Center). */
function pickListHtml(o) {
    var list = o.pickList || [];
    if (!list.some(function (i) { return i.source === "RECEIVING_CENTER"; })) return "";
    return '<div class="p-3 border-bottom"><div class="subheader mb-2">Pick list</div><table class="table table-sm mb-0"><thead><tr><th>Item</th><th class="text-end">Qty</th><th>From</th></tr></thead><tbody>' +
        list.map(function (i) {
            return '<tr class="' + (i.cancelled ? "text-secondary text-decoration-line-through" : "") + '"><td>' + esc(i.name) + '</td><td class="text-end">' + i.quantity + '</td><td class="small">' +
                (i.source === "RECEIVING_CENTER" ? "Receiving Center, " + esc(i.vendor && i.vendor.name || "vendor") : "Hairlux stock") + '</td></tr>';
        }).join("") + '</tbody></table></div>';
}

/**
 * Next Hairlux steps for an order. Orders with vendor items go through the
 * Receiving Center steps. Hairlux-only orders still pass Ready for dispatch
 * before Out for delivery: that step books the courier (Fez), so skipping it
 * meant Fez was never asked to collect.
 */
function orderSteps(o) {
    var hasVendor = (o.vendorShipments || []).length > 0;
    var steps = [];
    if (!hasVendor) {
        if (o.status === "CONFIRMED") steps = [{ status: "PROCESSING", stage: "PICKING", label: "Start processing" }];
        else if (o.status === "PROCESSING" && o.fulfilmentStage !== "READY_FOR_DISPATCH") steps = [{ status: "PROCESSING", stage: "READY_FOR_DISPATCH", label: "Packed: ready for dispatch" }];
        else if (o.status === "PROCESSING") steps = [{ status: "SHIPPED", label: "Out for delivery" }];
        else if (o.status === "SHIPPED") steps = [{ status: "DELIVERED", label: "Delivered" }];
    } else if (o.status === "CONFIRMED") steps = [{ status: "PROCESSING", stage: "PICKING", label: "Start picking" }];
    else if (o.status === "PROCESSING" && (o.fulfilmentStage || "PICKING") === "PICKING") steps = [{ status: "PROCESSING", stage: "QUALITY_CHECK", label: "Picked: quality check" }];
    else if (o.status === "PROCESSING" && o.fulfilmentStage === "QUALITY_CHECK") steps = [{ status: "PROCESSING", stage: "READY_FOR_DISPATCH", label: "Passed: ready for dispatch" }];
    else if (o.status === "PROCESSING") steps = [{ status: "SHIPPED", label: "Out for delivery" }];
    else if (o.status === "SHIPPED") steps = [{ status: "DELIVERED", label: "Delivered" }];
    steps = steps.filter(function (s) { return !(s.status === "DELIVERED" && o.balanceDue > 0); });
    if (o.status !== "DELIVERED" && o.status !== "CANCELLED") steps.push({ status: "CANCELLED", label: "Cancel" });
    return steps;
}

/** Vendors' parts of this order (admins see the vendor; customers never do). */
function shipmentsHtml(o) {
    var list = o.vendorShipments || [];
    if (!list.length) return "";
    return '<div class="p-3 border-bottom"><div class="subheader mb-2">Vendor parts</div><div class="small text-secondary mb-2">Cancel one vendor\'s part (for example, it failed quality check) from Vendor Orders.</div>' + list.map(function (s) {
        return '<a class="d-flex justify-content-between align-items-center small py-1 text-reset" href="marketplace-orders.html?id=' + encodeURIComponent(s.id) + '">' +
            '<span><span class="fw-semibold">' + esc(s.code) + '</span><span class="text-secondary"> &middot; ' + esc(s.seller ? s.seller.name : "-") + '</span></span>' +
            '<span class="badge bg-secondary-lt">' + esc(String(s.status).replace(/_/g, " ").toLowerCase()) + '</span></a>';
    }).join("") + '</div>';
}

/**
 * Fez Delivery: booked automatically at Ready for dispatch. Shows the Fez
 * order number and status, a failed booking's reason with Retry, and lets
 * staff check Fez now (which also applies Out for delivery / Delivered).
 */
function fezHtml(o) {
    var f = o.fez || {};
    var canAct = RBAC.can(Shop.PERMISSIONS.UPDATE_STATUS);
    var open = o.status !== "CANCELLED" && o.status !== "DELIVERED";
    var readyForFez = o.status === "PROCESSING" && o.fulfilmentStage === "READY_FOR_DISPATCH";
    if (!f.orderNo && !f.bookingError && !readyForFez) return "";
    var body;
    if (f.orderNo) {
        body = '<div class="d-flex justify-content-between"><span>Fez order</span><span class="fw-semibold">' + esc(f.orderNo) + '</span></div>' +
            '<div class="d-flex justify-content-between"><span>Fez status</span><span>' + esc(f.status || "-") + '</span></div>' +
            (f.statusAt ? '<div class="text-secondary">Updated ' + Shop.formatDateTime(f.statusAt) + '</div>' : "") +
            (f.note ? '<div class="text-danger mt-1">' + esc(f.note) + '</div>' : "") +
            '<div id="fez-history" class="mt-2"></div>' +
            '<div class="d-flex gap-2 mt-2"><button class="btn btn-sm" id="btn-fez-track">Show tracking</button>' +
            (canAct && open ? '<button class="btn btn-sm" id="btn-fez-sync">Check Fez now</button>' : "") + '</div>';
    } else if (f.bookingError) {
        body = '<div class="text-danger">Booking failed: ' + esc(f.bookingError) + '</div>' +
            (canAct && open ? '<button class="btn btn-sm btn-primary mt-2 w-100" id="btn-fez-book">Retry Fez booking</button>' : "");
    } else {
        body = '<div class="text-secondary">Not booked with Fez yet.</div>' +
            (canAct && open ? '<button class="btn btn-sm btn-primary mt-2 w-100" id="btn-fez-book">Book with Fez</button>' : "");
    }
    return '<div class="p-3 border-bottom small" id="fez-box"><div class="subheader mb-2">Fez Delivery</div>' + body + '</div>';
}

/**
 * Courier and pickup Receiving Center for this order. Admins can change them
 * while the order is being prepared, before it is booked with the courier or
 * goes out for delivery. Loaded on its own so the order opens at once.
 */
async function loadDispatch(o) {
    var box = document.getElementById("dispatch-box");
    if (!box) return;
    var d;
    try { d = await Api.getDispatch(o.id); } catch (e) { box.innerHTML = '<div class="subheader mb-2">Delivery</div><div class="text-danger small">' + esc(e.message) + '</div>'; return; }
    // Hide the Fez card when this order is not going with Fez and was never booked with it.
    var fezBox = document.getElementById("fez-box");
    if (fezBox && d.courier !== "FEZ" && !(o.fez && o.fez.orderNo)) fezBox.hidden = true;

    var centerLine = esc(d.center.name) + (d.center.address ? '<div class="text-secondary">' + esc(d.center.address) + (d.center.state ? ", " + esc(d.center.state) : "") + '</div>' : "");
    var edit = d.canChange && RBAC.can(Shop.PERMISSIONS.UPDATE_STATUS);
    if (!edit) {
        box.innerHTML = '<div class="subheader mb-2">Delivery</div><div class="small">' +
            '<div class="d-flex justify-content-between"><span>Courier</span><span class="fw-semibold">' + esc(d.courierName) + '</span></div>' +
            '<div class="d-flex justify-content-between mt-1"><span>Picked up from</span><span class="text-end">' + centerLine + '</span></div>' +
            (d.lockedReason && o.status !== "DELIVERED" && o.status !== "CANCELLED" ? '<div class="text-secondary mt-1">Can no longer change: ' + esc(d.lockedReason) + '</div>' : "") + '</div>';
        return;
    }
    var courierOpts = d.couriers.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === d.courier ? " selected" : "") + (c.available ? "" : " disabled") + '>' +
            esc(c.name) + (c.id === d.defaultCourier ? " (shop default)" : "") + (c.available ? "" : " - " + esc(c.note || "not available")) + '</option>';
    }).join("");
    var centerOpts = d.centers.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === d.center.id || (d.center.isDefault && c.isDispatch) ? " selected" : "") + '>' +
            esc(c.name) + (c.isDispatch ? " (main dispatch)" : "") + (c.state ? " - " + esc(c.state) : "") + '</option>';
    }).join("");
    box.innerHTML = '<div class="subheader mb-2">Delivery</div>' +
        '<div class="mb-2"><label class="form-label small mb-1">Courier</label><select class="form-select form-select-sm" id="dispatch-courier">' + courierOpts + '</select></div>' +
        '<div class="mb-2"><label class="form-label small mb-1">Picked up from (Receiving Center)</label>' +
        (d.centers.length ? '<select class="form-select form-select-sm" id="dispatch-center">' + centerOpts + '</select>' : '<div class="small">' + centerLine + '</div>') + '</div>' +
        '<div class="small text-secondary mb-2">You can change these until the order is booked with the courier or goes out for delivery. The delivery fee the customer paid stays the same.</div>' +
        '<button class="btn btn-sm btn-outline-primary w-100" id="btn-save-dispatch" disabled>Save delivery details</button>';
    var save = document.getElementById("btn-save-dispatch");
    var courierSel = document.getElementById("dispatch-courier");
    var centerSel = document.getElementById("dispatch-center");
    var start = courierSel.value + "|" + (centerSel ? centerSel.value : "");
    var changed = function () { save.disabled = courierSel.value + "|" + (centerSel ? centerSel.value : "") === start; };
    courierSel.addEventListener("change", changed);
    if (centerSel) centerSel.addEventListener("change", changed);
    save.addEventListener("click", async function () {
        save.disabled = true;
        var payload = { courier: courierSel.value === d.defaultCourier ? null : courierSel.value };
        if (centerSel) {
            var main = d.centers.find(function (c) { return c.isDispatch; });
            payload.receivingCenterId = main && centerSel.value === main.id ? null : centerSel.value;
        }
        try {
            await Api.setDispatch(o.id, payload);
            flashPageAlert("success", "Delivery details saved for order " + Shop.orderRef(o) + ".");
            openOrderDetail(o.id);
        } catch (e) {
            flashPageAlert("danger", e.message || "Could not save the delivery details.");
            save.disabled = false;
        }
    });
}

function wireFez(o) {
    var book = document.getElementById("btn-fez-book");
    if (book) book.addEventListener("click", async function () {
        book.disabled = true;
        try {
            var r = await Api.fezBook(o.id);
            flashPageAlert(r.success ? "success" : "danger", r.message);
            loadOrders({ keepPage: true });
            openOrderDetail(o.id);
        } catch (e) {
            flashPageAlert("danger", e.message || "Could not book with Fez.");
            book.disabled = false;
        }
    });
    var sync = document.getElementById("btn-fez-sync");
    if (sync) sync.addEventListener("click", async function () {
        sync.disabled = true;
        try {
            var r = await Api.fezSync(o.id);
            flashPageAlert("success", "Fez says: " + (r.status || "no status yet"));
            loadOrders({ keepPage: true });
            openOrderDetail(o.id);
        } catch (e) {
            flashPageAlert("danger", e.message || "Could not reach Fez.");
            sync.disabled = false;
        }
    });
    var track = document.getElementById("btn-fez-track");
    if (track) track.addEventListener("click", async function () {
        var box = document.getElementById("fez-history");
        track.disabled = true;
        box.innerHTML = '<div class="spinner-border spinner-border-sm"></div>';
        try {
            var t = await Api.fezTrack(o.id);
            var h = t.history || [];
            // Fez's own record of the order: cash on delivery, its charge, delivery date.
            var d = t.details;
            var facts = d ? '<div class="mb-2 small">' +
                '<div>Cash on delivery: ' + (d.isCod ? '<strong>' + Shop.formatMoney(d.codAmount || 0) + '</strong> collected by the rider' : 'no') + '</div>' +
                (d.cost !== null && d.cost !== undefined ? '<div>Fez charge: ' + Shop.formatMoney(d.cost) + '</div>' : '') +
                (d.deliveryDate ? '<div>Delivered (Fez): ' + esc(d.deliveryDate) + '</div>' : '') +
                (o.courierCollects && (!d.isCod || Math.abs((d.codAmount || 0) - o.courierCollects) >= 0.01)
                    ? '<div class="text-danger">Fez\'s record does not match the ' + Shop.formatMoney(o.courierCollects) + ' it was asked to collect. Check with Fez before the rider goes out.</div>' : '') +
                '</div>' : '';
            box.innerHTML = facts + (h.length ? '<ul class="list-unstyled mb-0">' + h.map(function (x) {
                return '<li class="py-1 border-top"><span class="fw-semibold">' + esc(x.status) + '</span>' + (x.at ? ' <span class="text-secondary">' + esc(x.at) + '</span>' : "") +
                    (x.description ? '<div class="text-secondary">' + esc(x.description) + '</div>' : "") + '</li>';
            }).join("") + '</ul>' : '<div class="text-secondary">No tracking events yet.</div>');
        } catch (e) {
            box.innerHTML = '<div class="text-danger">' + esc(e.message) + '</div>';
        } finally {
            track.disabled = false;
        }
    });
}

function wireRecordBalance(o) {
    var btn = document.getElementById("btn-record-balance");
    if (!btn) return;
    btn.addEventListener("click", async function () {
        var method = document.getElementById("bal-method").value;
        var ref = document.getElementById("bal-ref").value.trim();
        if (method === "TRANSFER" && !ref) { flashPageAlert("danger", "Enter the transfer reference."); return; }
        if (!confirm("Record " + Shop.formatMoney(o.balanceDue) + " received for order " + Shop.orderRef(o) + "? This releases the customer's delivery code.")) return;
        btn.disabled = true;
        try {
            await Api.recordOrderBalance(o.id, method, ref);
            flashPageAlert("success", "Balance recorded.");
            loadOrders({ keepPage: true });
            openOrderDetail(o.id);
        } catch (e) {
            flashPageAlert("danger", e.message || "Could not record the balance.");
            btn.disabled = false;
        }
    });
}

async function openOrderDetail(id) {
    var body = document.getElementById("offcanvas-order-body");
    var actions = document.getElementById("offcanvas-order-actions");
    body.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
    actions.innerHTML = '<button class="btn btn-link link-secondary me-auto" data-bs-dismiss="offcanvas">Close</button>';
    new bootstrap.Offcanvas(document.getElementById("offcanvas-order")).show();
    try {
        var o = await Api.getOrder(id);
        document.querySelector("#offcanvas-order .offcanvas-title").textContent = "Order " + Shop.orderRef(o);
        var itemsHtml = (o.items || []).map(function (i) {
            return '<tr><td>' + esc(i.name) + '</td><td class="text-end">' + (i.quantity || 1) + '</td><td class="text-end">' + Shop.formatMoney(i.price) + '</td></tr>';
        }).join("");
        var addr = o.deliveryAddress || {};
        body.innerHTML =
            '<div class="p-3 border-bottom"><div class="text-secondary small">Order Code</div><div class="fw-semibold">' + esc(Shop.orderRef(o)) + '</div></div>' +
            '<div class="p-3 border-bottom"><div class="d-flex justify-content-between"><span>Status</span><span>' + Shop.statusBadge(o.status) +
            (o.status === "PROCESSING" && o.fulfilmentStage ? ' <span class="badge bg-azure-lt">' + esc(STAGE_LABEL[o.fulfilmentStage] || o.fulfilmentStage) + '</span>' : "") + '</span></div>' +
            '<div class="mt-2 text-secondary small">Placed ' + Shop.formatDateTime(o.createdAt) + '</div></div>' +
            '<div class="p-3 border-bottom"><div class="subheader mb-2">Delivery Address</div><div class="small">' + esc(addr.fullAddress || [addr.streetAddress, addr.city, addr.state].filter(Boolean).join(", ") || "-") + '</div></div>' +
            '<div class="p-3 border-bottom"><table class="table table-sm mb-0"><thead><tr><th>Item</th><th class="text-end">Qty</th><th class="text-end">Price</th></tr></thead><tbody>' + itemsHtml + '</tbody></table>' +
            '<div class="mt-3 small"><div class="d-flex justify-content-between"><span>Subtotal</span><span>' + Shop.formatMoney(o.subtotal) + '</span></div>' +
            '<div class="d-flex justify-content-between"><span>Delivery</span><span>' + Shop.formatMoney(o.deliveryFee) + '</span></div>' +
            '<div class="d-flex justify-content-between fw-semibold mt-1"><span>Total</span><span>' + Shop.formatMoney(o.totalAmount) + '</span></div></div></div>' +
            pickListHtml(o) + '<div class="p-3 border-bottom" id="dispatch-box"><div class="subheader mb-2">Delivery</div><div class="spinner-border spinner-border-sm text-secondary"></div></div>' +
            fezHtml(o) + paymentHtml(o) + shipmentsHtml(o) +
            (o.notes ? '<div class="p-3"><div class="subheader mb-1">Notes</div><div class="small text-secondary">' + esc(o.notes) + '</div></div>' : "");
        wireRecordBalance(o);
        wireFez(o);
        loadDispatch(o);
        // Marketplace Phase 4: Hairlux fulfils every order, vendor items included (picked at the Receiving Center).
        if (RBAC.can(Shop.PERMISSIONS.UPDATE_STATUS)) {
            orderSteps(o).forEach(function (s) {
                var col = s.status === "CANCELLED" ? "outline-danger" : "primary";
                actions.innerHTML += '<button class="btn btn-' + col + ' btn-order-status" data-id="' + o.id + '" data-status="' + s.status + '" data-stage="' + (s.stage || "") + '" data-label="' + esc(s.label) + '">' + esc(s.label) + '</button>';
            });
            actions.querySelectorAll(".btn-order-status").forEach(function (btn) {
                btn.addEventListener("click", function () {
                    confirmOrderStatus(btn.dataset.id, btn.dataset.status, o.status, Shop.orderRef(o), {
                        stage: btn.dataset.stage || undefined,
                        label: btn.dataset.label,
                        needsCode: btn.dataset.status === "DELIVERED" && !!o.deliveryCodeRequired,
                    });
                });
            });
        }
    } catch (e) {
        body.innerHTML = '<div class="alert alert-danger m-3">' + esc(e.message) + '</div>';
    }
}

function confirmOrderStatus(id, newStatus, currentStatus, orderLabel, opts) {
    opts = opts || {};
    State.pendingOp = { type: "orderStatus", id: id, newStatus: newStatus, stage: opts.stage, needsCode: !!opts.needsCode };
    document.getElementById("confirm-title").textContent = "Update Order Status";
    document.getElementById("confirm-msg").textContent = newStatus === "CANCELLED"
        ? "Cancel order " + (orderLabel || "") + "? The customer is refunded and stock goes back."
        : "Order " + (orderLabel || "") + ": " + (opts.label || newStatus.replace(/_/g, " ")) + "?";
    var notesWrap = document.getElementById("confirm-notes-wrap");
    notesWrap.classList.toggle("d-none", newStatus !== "CANCELLED");
    document.getElementById("confirm-notes").value = "";
    document.getElementById("confirm-code-wrap").classList.toggle("d-none", !opts.needsCode);
    document.getElementById("confirm-code").value = "";
    document.getElementById("btn-confirm-action").className = "btn " + (newStatus === "CANCELLED" ? "btn-danger" : "btn-primary");
    document.getElementById("btn-confirm-action").textContent = newStatus === "CANCELLED" ? "Cancel Order" : "Update";
    new bootstrap.Modal(document.getElementById("modal-confirm")).show();
}

async function executeConfirmedOp() {
    if (!State.pendingOp) return;
    var btn = document.getElementById("btn-confirm-action");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-inline"></span>';
    try {
        if (State.pendingOp.type === "toggleProduct") {
            await Api.updateProductStatus(State.pendingOp.id, State.pendingOp.newStatus);
            loadProductSection();
            flashPageAlert("success", State.pendingOp.newStatus === "ACTIVE" ? "Product activated." : "Product deactivated.");
        } else if (State.pendingOp.type === "deleteProduct") {
            await Api.deleteProduct(State.pendingOp.id);
            loadProductSection();
            flashPageAlert("success", "Product deleted successfully.");
        } else if (State.pendingOp.type === "deleteCategory") {
            await Api.deleteCategory(State.pendingOp.id);
            loadCategoriesTable();
            flashPageAlert("success", "Category deleted successfully.");
        } else if (State.pendingOp.type === "deleteRegion") {
            await Api.deleteDeliveryRegion(State.pendingOp.id);
            loadDeliveryTable();
            flashPageAlert("success", "Delivery region deleted successfully.");
        } else if (State.pendingOp.type === "orderStatus") {
            var orderId = State.pendingOp.id;
            var newStatus = State.pendingOp.newStatus;
            var notes = newStatus === "CANCELLED" ? document.getElementById("confirm-notes").value.trim() : "";
            var extra = {};
            if (State.pendingOp.stage) extra.stage = State.pendingOp.stage;
            if (State.pendingOp.needsCode) {
                var code = document.getElementById("confirm-code").value.replace(/\D/g, "");
                if (code.length !== 6) {
                    document.getElementById("confirm-code").classList.add("is-invalid");
                    btn.disabled = false;
                    btn.textContent = "Update";
                    return;
                }
                document.getElementById("confirm-code").classList.remove("is-invalid");
                extra.deliveryCode = code;
            }
            await Api.updateOrderStatus(orderId, newStatus, notes || undefined, extra);
            bootstrap.Modal.getInstance(document.getElementById("modal-confirm")).hide();
            if (typeof Layout !== "undefined" && Layout.refreshShopOrderBadge) Layout.refreshShopOrderBadge();
            loadOrders({ keepPage: true });
            openOrderDetail(orderId);
            flashPageAlert("success", newStatus === "CANCELLED"
                ? "Order cancelled successfully."
                : "Order updated: " + (State.pendingOp.stage ? STAGE_LABEL[State.pendingOp.stage] : newStatus.replace(/_/g, " ")).toLowerCase() + ".");
            State.pendingOp = null;
            btn.disabled = false;
            btn.textContent = "Confirm";
            return;
        }
        bootstrap.Modal.getInstance(document.getElementById("modal-confirm")).hide();
    } catch (e) {
        flashPageAlert("danger", e.message || "Operation failed.");
    } finally {
        btn.disabled = false;
        btn.textContent = "Confirm";
        State.pendingOp = null;
    }
}

async function init() {

    RBAC.fetchMe().then(function () {
        RBAC.applyPageGuardForCurrentPage();
        RBAC.applyNavVisibility();
    });
initSectionTabs();
    initProductEvents();
    initCategoryEvents();
    initDeliveryEvents();
    initOrderEvents();

    document.getElementById("btn-refresh").addEventListener("click", function () {
        var btn = this;
        if (btn.disabled) return;
        var origHtml = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status"></span>Refresh';
        showSectionTableLoading(State.currentSection);
        loadActiveSection().finally(function () {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        });
    });
    document.getElementById("btn-header-action").addEventListener("click", function () {
        if (State.currentSection === "products") openProductModal(null);
        else if (State.currentSection === "categories") openCategoryModal();
        else if (State.currentSection === "delivery") openRegionModal();
    });
    document.getElementById("btn-save-product").addEventListener("click", saveProduct);
    document.getElementById("btn-save-category").addEventListener("click", addCategory);
    document.getElementById("btn-save-region").addEventListener("click", addDeliveryRegion);
    document.getElementById("btn-confirm-action").addEventListener("click", executeConfirmedOp);

    applySectionFromHash();
    loadNigerianStates().catch(function (e) { console.warn("Failed to load Nigerian states:", e); });
}


    SP.Handlers = {
        loadNigerianStates: loadNigerianStates,
        ensureNigerianStates: ensureNigerianStates,
        loadActiveSection: loadActiveSection,
        refreshCurrentSection: refreshCurrentSection,
        initProductEvents: initProductEvents,
        initCategoryEvents: initCategoryEvents,
        initDeliveryEvents: initDeliveryEvents,
        initOrderEvents: initOrderEvents,
        loadProductSection: loadProductSection,
        loadCategoriesForFilters: loadCategoriesForFilters,
        loadProductStats: loadProductStats,
        loadProducts: loadProducts,
        openProductModal: openProductModal,
        saveProduct: saveProduct,
        confirmToggleProduct: confirmToggleProduct,
        confirmDeleteProduct: confirmDeleteProduct,
        loadCategoriesTable: loadCategoriesTable,
        openCategoryModal: openCategoryModal,
        addCategory: addCategory,
        editCategoryInline: editCategoryInline,
        saveCategoryInline: saveCategoryInline,
        confirmDeleteCategory: confirmDeleteCategory,
        loadDeliveryTable: loadDeliveryTable,
        openRegionModal: openRegionModal,
        addDeliveryRegion: addDeliveryRegion,
        toggleRegionNameField: toggleRegionNameField,
        editRegionInline: editRegionInline,
        saveRegionInline: saveRegionInline,
        confirmDeleteRegion: confirmDeleteRegion,
        loadOrders: loadOrders,
        openOrderDetail: openOrderDetail,
        confirmOrderStatus: confirmOrderStatus,
        executeConfirmedOp: executeConfirmedOp,
        init: init,
    };
})(window);
