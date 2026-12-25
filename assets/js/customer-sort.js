/**
 * Customer list ordering, shared by Users and Customer Contacts: the "Sort by"
 * dropdown (#filter-sort) and the clickable Visits / Total Spend headings
 * (th[data-sort]) always show the same choice.
 */
const CustomerSort = (function () {
    var select, onChange;

    function params() {
        var parts = select.value.split(':');
        return { sortBy: parts[0], sortOrder: parts[1] };
    }

    function paint() {
        var now = params();
        document.querySelectorAll('th[data-sort]').forEach(function (th) {
            var active = th.dataset.sort === now.sortBy;
            th.querySelector('.sort-arrow').textContent = !active ? '↕' : now.sortOrder === 'asc' ? '↑' : '↓';
            th.setAttribute('aria-sort', !active ? 'none' : now.sortOrder === 'asc' ? 'ascending' : 'descending');
        });
    }

    function init(callback) {
        select = document.getElementById('filter-sort');
        onChange = callback;
        select.addEventListener('change', function () { paint(); onChange(); });
        document.querySelectorAll('th[data-sort]').forEach(function (th) {
            var label = th.textContent.trim();
            th.innerHTML = '<button type="button" class="btn-sort" title="Sort by ' + label.toLowerCase() + '">' + label + ' <span class="sort-arrow" aria-hidden="true"></span></button>';
            // First click: highest first. Click again: lowest first.
            th.firstChild.addEventListener('click', function () {
                var now = params();
                select.value = th.dataset.sort + ':' + (now.sortBy === th.dataset.sort && now.sortOrder === 'desc' ? 'asc' : 'desc');
                paint();
                onChange();
            });
        });
        var style = document.createElement('style');
        style.textContent = '.btn-sort{background:none;border:0;padding:0;font:inherit;color:inherit;letter-spacing:inherit;text-transform:inherit;cursor:pointer}.btn-sort:hover{text-decoration:underline}';
        document.head.appendChild(style);
        paint();
    }

    function reset() { select.value = ''; paint(); }

    return { init: init, params: params, reset: reset };
})();
