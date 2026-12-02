// Pure helpers that decide what to re-render and pre-index data for rendering.

// Which collections each part of the page is built from.
const NAVIGATION_SOURCES = ["groups", "aliases"];
const RESULTS_SOURCES = ["groups", "aliases", "identifiers", "aliasIdentifierLinks"];

// Decides which parts of the page must be re-rendered after the given collections changed.
// Hidden pages are skipped: showPage() renders a page when it becomes visible.
// `firstRender` is true when the main collections have just all arrived for the first time.
export function planRender(changed, { ready, firstRender = false, groupsPageVisible, historyPageVisible }) {
  const touches = (sources) => sources.some((name) => changed.has(name));
  return {
    history: historyPageVisible && changed.has("auditEvents"),
    navigation: ready && (firstRender || touches(NAVIGATION_SOURCES)),
    results: ready && groupsPageVisible && (firstRender || touches(RESULTS_SOURCES))
  };
}

// One pass over the links instead of a scan per alias / per identifier.
export function indexLinks(links) {
  const byAliasId = new Map();
  const byPair = new Map();
  for (const link of links) {
    if (!byAliasId.has(link.aliasId)) byAliasId.set(link.aliasId, []);
    byAliasId.get(link.aliasId).push(link);
    byPair.set(`${link.aliasId}\u0000${link.identifierId}`, link);
  }
  return {
    forAlias: (aliasId) => byAliasId.get(aliasId) ?? [],
    find: (aliasId, identifierId) => byPair.get(`${aliasId}\u0000${identifierId}`) ?? null
  };
}

export function timestampMillis(value) {
  if (value?.toMillis) return value.toMillis();
  return value instanceof Date ? value.getTime() : 0;
}

// Newest first; events without a timestamp yet sort last. Returns a new array.
export function sortAuditEventsNewestFirst(events) {
  return [...events].sort((left, right) => timestampMillis(right.occurredAt) - timestampMillis(left.occurredAt));
}
