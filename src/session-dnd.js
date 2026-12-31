// Rows and y share tree-content coordinates, independent of the scroll offset.
export function resolveDrop(kind, rows, y) {
  if (!rows.length || y < rows[0].top) return null;
  const index = rows.findIndex(row => y < row.bottom);
  const row = rows[index];
  if (kind === 'connection') {
    if (!row || row.kind === 'group') {
      return { index, indicator: row ? 'drop-into' : 'drop-ungrouped',
        target: { type: 'group', groupId: row?.groupId ?? null, position: 'end' } };
    }
    const position = y < (row.top + row.bottom) / 2 ? 'before' : 'after';
    return { index, indicator: `drop-${position}`, target: { type: 'connection', id: row.connectionId, position } };
  }

  // A group and all its visible children form one indivisible block.
  let first = row?.groupId ? index : rows.length - 1;
  while (first >= 0 && rows[first].kind !== 'group') first--;
  if (first < 0) return null;
  let last = first;
  const groupId = rows[first].groupId;
  while (rows[last + 1]?.groupId === groupId) last++;
  const before = y < (rows[first].top + rows[last].bottom) / 2;
  return { index: before ? first : last, indicator: before ? 'drop-before' : 'drop-after',
    target: { type: 'group', groupId, position: before ? 'before' : 'after' } };
}

export function installSessionDrag(tree, { enabled, onStart, drop }) {
  let drag, marker, frame, suppressClick = false;

  function clearMarker() {
    marker?.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-ungrouped');
    marker = null;
  }

  function update() {
    const { x, y, rows, row } = drag;
    const bounds = tree.getBoundingClientRect();
    clearMarker();
    if (x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return;
    const result = resolveDrop(row.dataset.kind, rows, y - bounds.top + tree.scrollTop);
    if (!result) return;
    marker = rows[result.index]?.node ?? tree;
    marker.classList.add(result.indicator);
    return result.target;
  }

  function scroll() {
    const { x, y } = drag;
    const bounds = tree.getBoundingClientRect();
    const edge = Math.min(28, bounds.height / 2);
    const distance = Math.min(y - bounds.top, bounds.bottom - y);
    if (x < bounds.left || x >= bounds.right || distance < 0 || distance >= edge) return;
    const previous = tree.scrollTop;
    const direction = y < bounds.top + edge ? -1 : 1;
    tree.scrollTop += direction * Math.ceil((edge - distance) / 3);
    if (tree.scrollTop === previous) return;
    update();
    frame = requestAnimationFrame(scroll);
  }

  function cancel() {
    if (!drag) return;
    const { id, row, ghost } = drag;
    drag = null;
    if (!ghost) return;
    cancelAnimationFrame(frame);
    if (tree.hasPointerCapture(id)) tree.releasePointerCapture(id);
    clearMarker();
    ghost.remove();
    row.classList.remove('is-dragging');
    document.body.classList.remove('tree-dragging');
    suppressClick = true;
  }

  // A new press always starts a fresh click, even when cancellation produced no click.
  document.addEventListener('pointerdown', () => { suppressClick = false; }, true);
  document.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  tree.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0 || !enabled() || event.target.closest('.tree-menu')) return;
    const row = event.target.closest('.tree-row');
    if (row) drag = { id: event.pointerId, x: event.clientX, y: event.clientY, row };
  });
  document.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    if (!enabled()) return cancel();
    if (!drag.ghost) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      onStart?.();
      tree.setPointerCapture(drag.id);
      const origin = tree.getBoundingClientRect().top - tree.scrollTop;
      drag.rows = [...tree.children].map(node => {
        const rect = node.getBoundingClientRect();
        return { node, ...node.dataset, top: rect.top - origin, bottom: rect.bottom - origin };
      });
      drag.ghost = document.createElement('div');
      drag.ghost.className = 'tree-drag-ghost';
      drag.ghost.textContent = drag.row.dataset.name;
      document.body.append(drag.ghost);
      drag.width = drag.ghost.offsetWidth;
      document.body.classList.add('tree-dragging');
      drag.row.classList.add('is-dragging');
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    const left = drag.x + drag.width + 12 < innerWidth ? drag.x + 12 : drag.x - drag.width - 12;
    drag.ghost.style.transform = `translate(${left}px, ${drag.y + 10}px)`;
    update();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(scroll);
  });
  document.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.ghost || !enabled()) return cancel();
    const { row } = drag;
    drag.x = event.clientX;
    drag.y = event.clientY;
    const target = update();
    cancel();
    if (target) drop(row.dataset, target);
  });
  document.addEventListener('pointercancel', event => { if (event.pointerId === drag?.id) cancel(); });
  tree.addEventListener('lostpointercapture', event => {
    if (event.target === tree && event.pointerId === drag?.id) cancel();
  });
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !drag) return;
    event.stopPropagation();
    event.preventDefault();
    cancel();
  }, true);
  return cancel;
}
