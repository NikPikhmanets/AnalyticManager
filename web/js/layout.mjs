// Personal card layout (PROJECT_PROMPT.md §5.4): userLayouts/{uid} = { order, pinned }.
export const EMPTY_LAYOUT = Object.freeze({ order: [], pinned: [] });
export const LAYOUT_LIMIT = 500;

export function normalizeLayout(data) {
  const ids = (value) => (Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);
  return { order: ids(data?.order), pinned: ids(data?.pinned) };
}

// notebookIds: existing notebooks in their natural order (newest first).
// Notebooks missing from `order` (new ones) go to the start of "Інші"; unknown ids are ignored.
export function arrangeNotebooks(notebookIds, layout) {
  const existing = new Set(notebookIds);
  const pinnedSet = new Set(layout.pinned.filter((id) => existing.has(id)));
  const ordered = layout.order.filter((id) => existing.has(id));
  const orderedSet = new Set(ordered);
  const fresh = notebookIds.filter((id) => !orderedSet.has(id));
  return {
    pinned: [...ordered.filter((id) => pinnedSet.has(id)), ...fresh.filter((id) => pinnedSet.has(id))],
    others: [...fresh.filter((id) => !pinnedSet.has(id)), ...ordered.filter((id) => !pinnedSet.has(id))]
  };
}

// Layout after the user dropped cards: the full visible sequence of both groups.
export function layoutFromGroups(pinnedIds, otherIds) {
  return { order: [...pinnedIds, ...otherIds].slice(0, LAYOUT_LIMIT), pinned: pinnedIds.slice(0, LAYOUT_LIMIT) };
}

// Pinning moves a card to the start of "Закріплені"; unpinning to the start of "Інші".
export function togglePinned(arrangement, id) {
  const pinned = arrangement.pinned.filter((x) => x !== id);
  const others = arrangement.others.filter((x) => x !== id);
  return arrangement.pinned.includes(id) ? layoutFromGroups(pinned, [id, ...others]) : layoutFromGroups([id, ...pinned], others);
}

export function sameLayout(a, b) {
  return a.order.join("\n") === b.order.join("\n") && a.pinned.join("\n") === b.pinned.join("\n");
}
