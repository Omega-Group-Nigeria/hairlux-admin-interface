/**
 * shop/api.js: wrappers around Shop.* for the shop admin page
 */
(function (global) {
    'use strict';

    var SP = (global.ShopPage = global.ShopPage || {});

    SP.Api = {
        // Products
        getProducts: function (params) { return Shop.getProducts(params); },
        getProductStats: function (params) { return Shop.getProductStats(params); },
        getProduct: function (id) { return Shop.getProduct(id); },
        createProduct: function (formData) { return Shop.createProduct(formData); },
        updateProduct: function (id, formData) { return Shop.updateProduct(id, formData); },
        updateProductStatus: function (id, status) { return Shop.updateProductStatus(id, status); },
        deleteProduct: function (id) { return Shop.deleteProduct(id); },

        // Categories
        getCategories: function () { return Shop.getCategories(); },
        createCategory: function (payload) { return Shop.createCategory(payload); },
        updateCategory: function (id, payload) { return Shop.updateCategory(id, payload); },
        deleteCategory: function (id) { return Shop.deleteCategory(id); },

        // Delivery
        getDeliveryRegions: function () { return Shop.getDeliveryRegions(); },
        createDeliveryRegion: function (payload) { return Shop.createDeliveryRegion(payload); },
        updateDeliveryRegion: function (id, payload) { return Shop.updateDeliveryRegion(id, payload); },
        deleteDeliveryRegion: function (id) { return Shop.deleteDeliveryRegion(id); },

        // Orders
        getOrders: function (params) { return Shop.getOrders(params); },
        getOrder: function (id) { return Shop.getOrder(id); },
        updateOrderStatus: function (id, status, notes, extra) { return Shop.updateOrderStatus(id, status, notes, extra); },
        recordOrderBalance: function (id, method, reference) { return Shop.recordOrderBalance(id, method, reference); },
        fezBook: function (id) { return Shop.fezBook(id); },
        getDispatch: function (id) { return Shop.getDispatch(id); },
        setDispatch: function (id, payload) { return Shop.setDispatch(id, payload); },
        fezTrack: function (id) { return Shop.fezTrack(id); },
        fezSync: function (id) { return Shop.fezSync(id); },
    };
})(window);
