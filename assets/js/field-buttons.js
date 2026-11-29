/**
 * FieldButtons: "insert a field" buttons for message editors.
 *
 *   FieldButtons.attach(containerEl, fields, targets)
 *     fields:  [{ key: 'firstName', label: 'First name' }, ...]
 *     targets: the boxes the fields can go into, by id or element: inputs,
 *              textareas, or textareas turned into rich text editors with
 *              RichTextEditor.attach (the field goes into the editor).
 *
 * A button inserts {{key}} at the cursor of the box used last (the first
 * box when none was used yet), so the subject, the email and an SMS can all
 * share one row of buttons.
 */
var FieldButtons = window.FieldButtons || (function () {
    function resolve(t) { return typeof t === 'string' ? document.getElementById(t) : t; }

    function attach(container, fields, targets) {
        container = resolve(container);
        if (!container) return null;
        var boxes = (targets || []).map(resolve).filter(Boolean);
        var last = boxes[0] || null;

        boxes.forEach(function (box) {
            box.addEventListener('focus', function () { last = box; });
            if (box._rte) box._rte.on('selection-change', function (range) { if (range) last = box; });
        });

        function insert(box, text) {
            if (!box || box.disabled) return;
            if (box._rte) {
                var q = box._rte;
                var range = q.getSelection(true);
                var at = range ? range.index : Math.max(0, q.getLength() - 1);
                q.insertText(at, text, 'user');
                q.setSelection(at + text.length, 0, 'user');
                return;
            }
            var start = typeof box.selectionStart === 'number' ? box.selectionStart : box.value.length;
            var end = typeof box.selectionEnd === 'number' ? box.selectionEnd : start;
            box.value = box.value.slice(0, start) + text + box.value.slice(end);
            box.focus();
            box.setSelectionRange(start + text.length, start + text.length);
            box.dispatchEvent(new Event('input', { bubbles: true })); // counters and previews update
        }

        function render(list) {
            container.innerHTML = '';
            (list || []).forEach(function (f) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'btn btn-sm btn-outline-secondary me-1 mb-1';
                b.textContent = '+ ' + f.label;
                b.title = 'Insert {{' + f.key + '}}';
                // Keep the cursor where it is in a plain box.
                b.addEventListener('mousedown', function (e) { e.preventDefault(); });
                b.addEventListener('click', function () { insert(last, '{{' + f.key + '}}'); });
                container.appendChild(b);
            });
        }

        render(fields);
        return { setFields: render };
    }

    return { attach: attach };
})();
window.FieldButtons = FieldButtons;
