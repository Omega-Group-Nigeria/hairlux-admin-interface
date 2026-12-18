/**
 * Mart (physical store) API helper: /mart/* and /mart/till/*
 * Requires: auth.js (Auth.fetch)
 */
const Mart = (function () {
    async function apiFetch(path, options = {}, whole) {
        const res = await Auth.fetch(path, options);
        if (!res) throw new Error('Your session has ended. Please sign in again.');
        const raw = await res.json().catch(() => ({}));
        if (!res.ok) {
            const msg = Array.isArray(raw.message) ? raw.message.join('. ') : raw.message;
            throw new Error(msg || `Request failed (${res.status})`);
        }
        if (whole) return raw; // { data, meta }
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
    const B = '/mart';
    return {
        // overview & reports
        overview: () => apiFetch(`${B}/overview`),
        reorder: () => apiFetch(`${B}/reports/reorder`),
        expiry: (days) => apiFetch(`${B}/reports/expiry${qs({ days })}`),
        stockValue: () => apiFetch(`${B}/reports/stock-value`),
        salesReport: (p) => apiFetch(`${B}/reports/sales${qs(p)}`),
        movements: (p) => apiFetch(`${B}/movements${qs(p)}`, {}, true),
        // products
        products: (p) => apiFetch(`${B}/products${qs(p)}`, {}, true),
        product: (id) => apiFetch(`${B}/products/${id}`),
        productByCode: (code) => apiFetch(`${B}/products/code/${encodeURIComponent(code)}`),
        addProduct: (p) => apiFetch(`${B}/products`, body('POST', p)),
        saveProduct: (id, p) => apiFetch(`${B}/products/${id}`, body('PATCH', p)),
        deleteProduct: (id) => apiFetch(`${B}/products/${id}`, { method: 'DELETE' }),
        adjust: (id, p) => apiFetch(`${B}/products/${id}/adjust`, body('POST', p)),
        uploadImage: (file) => {
            const fd = new FormData();
            fd.append('file', file);
            return apiFetch(`${B}/product-image`, { method: 'POST', body: fd });
        },
        // suppliers
        suppliers: () => apiFetch(`${B}/suppliers`),
        addSupplier: (p) => apiFetch(`${B}/suppliers`, body('POST', p)),
        saveSupplier: (id, p) => apiFetch(`${B}/suppliers/${id}`, body('PUT', p)),
        // restocks
        restocks: (p) => apiFetch(`${B}/restocks${qs(p)}`, {}, true),
        restock: (id) => apiFetch(`${B}/restocks/${id}`),
        receive: (p) => apiFetch(`${B}/restocks`, body('POST', p)),
        // sales
        sales: (p) => apiFetch(`${B}/sales${qs(p)}`, {}, true),
        sale: (id) => apiFetch(`${B}/sales/${id}`),
        voidSale: (id, reason) => apiFetch(`${B}/sales/${id}/void`, body('POST', { reason })),
        // stock counts
        counts: () => apiFetch(`${B}/counts`),
        count: (id) => apiFetch(`${B}/counts/${id}`),
        startCount: (p) => apiFetch(`${B}/counts`, body('POST', p)),
        recordCount: (id, entries) => apiFetch(`${B}/counts/${id}/lines`, body('PUT', { entries })),
        scanCount: (id, code, add) => apiFetch(`${B}/counts/${id}/scan`, body('POST', { code, add })),
        completeCount: (id) => apiFetch(`${B}/counts/${id}/complete`, body('POST', {})),
        cancelCount: (id) => apiFetch(`${B}/counts/${id}/cancel`, body('POST', {})),
        // till
        till: {
            byCode: (code) => apiFetch(`${B}/till/code/${encodeURIComponent(code)}`),
            search: (search) => apiFetch(`${B}/till/products${qs({ search })}`),
            sell: (p) => apiFetch(`${B}/till/sales`, body('POST', p)),
            mySales: (p) => apiFetch(`${B}/till/sales${qs(p)}`, {}, true),
            receipt: (id) => apiFetch(`${B}/till/sales/${id}`),
        },
    };
})();

/**
 * Barcodes drawn as SVG for labels and receipts: EAN-13 for 13-digit codes
 * (manufacturer or our in-store ones), Code 128 for anything else.
 */
const MartBarcode = (function () {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
    const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
    const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

    function eanBits(code) {
        const first = Number(code[0]);
        let bits = '101';
        for (let i = 1; i <= 6; i++) bits += (PARITY[first][i - 1] === 'L' ? L : G)[Number(code[i])];
        bits += '01010';
        for (let i = 7; i <= 12; i++) bits += R[Number(code[i])];
        return bits + '101';
    }

    // Code 128 set B patterns (bar/space widths) for values 0..106.
    const C128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
    function c128Bits(text) {
        const vals = [104]; // Start B
        for (const ch of text) {
            const v = ch.charCodeAt(0) - 32;
            if (v < 0 || v > 94) throw new Error('Unsupported character in barcode');
            vals.push(v);
        }
        let sum = vals[0];
        for (let i = 1; i < vals.length; i++) sum += vals[i] * i;
        vals.push(sum % 103, 106);
        let bits = '';
        for (const v of vals) {
            const w = C128[v];
            for (let i = 0; i < w.length; i++) bits += (i % 2 === 0 ? '1' : '0').repeat(Number(w[i]));
        }
        return bits;
    }

    /** SVG markup for `code`, `height` px tall bars, with the digits under it. */
    function svg(code, opts) {
        const o = Object.assign({ height: 50, module: 2, text: true }, opts || {});
        const isEan = /^\d{13}$/.test(code);
        let bits;
        try { bits = isEan ? eanBits(code) : c128Bits(code); } catch (_) { return '<span class="font-monospace">' + code + '</span>'; }
        const quiet = 10 * o.module;
        const width = bits.length * o.module + quiet * 2;
        const textH = o.text ? 14 : 0;
        let rects = '';
        for (let i = 0; i < bits.length;) {
            if (bits[i] === '1') {
                let j = i;
                while (j < bits.length && bits[j] === '1') j++;
                rects += '<rect x="' + (quiet + i * o.module) + '" y="0" width="' + ((j - i) * o.module) + '" height="' + o.height + '"/>';
                i = j;
            } else i++;
        }
        const label = o.text ? '<text x="' + width / 2 + '" y="' + (o.height + 12) + '" text-anchor="middle" font-family="monospace" font-size="12">' + code + '</text>' : '';
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + (o.height + textH) + '" viewBox="0 0 ' + width + ' ' + (o.height + textH) + '"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">' + rects + '</g>' + label + '</svg>';
    }
    return { svg };
})();
