// Fractional ordering of rows within a notebook (PROJECT_PROMPT.md §5.2).
export const ORDER_STEP = 1;
const MIN_GAP = 1e-6;

// Order value for an item placed between two neighbours (either may be missing).
export function orderBetween(before, after) {
  if (before == null && after == null) return ORDER_STEP;
  if (before == null) return after - ORDER_STEP;
  if (after == null) return before + ORDER_STEP;
  return (before + after) / 2;
}

// True when the new value is too close to a neighbour to keep splitting.
export function needsRebalance(before, value, after) {
  return (before != null && Math.abs(value - before) < MIN_GAP) || (after != null && Math.abs(after - value) < MIN_GAP);
}

// Evenly spaced orders for ids in their current sequence: [{ id, order }].
export function rebalance(ids) {
  return ids.map((id, index) => ({ id, order: (index + 1) * ORDER_STEP }));
}

// Orders for `count` new items inserted after `before` and before `after`.
export function ordersBetween(before, after, count) {
  if (count <= 0) return [];
  if (after == null) return Array.from({ length: count }, (_, i) => (before ?? 0) + (i + 1) * ORDER_STEP);
  const start = before ?? after - (count + 1) * ORDER_STEP;
  const step = (after - start) / (count + 1);
  return Array.from({ length: count }, (_, i) => start + (i + 1) * step);
}
