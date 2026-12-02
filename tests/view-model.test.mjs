import test from "node:test";
import assert from "node:assert/strict";
import { indexLinks, planRender, sortAuditEventsNewestFirst, timestampMillis } from "../web/js/view-model.mjs";
import { formatDateTime } from "../web/js/format.mjs";

const visible = { ready: true, groupsPageVisible: true, historyPageVisible: false };
const plan = (names, options = {}) => planRender(new Set(names), { ...visible, ...options });

test("an audit event alone does not re-render the list or the sidebar", () => {
  assert.deepEqual(plan(["auditEvents"]), { history: false, navigation: false, results: false });
  assert.deepEqual(plan(["auditEvents"], { groupsPageVisible: false, historyPageVisible: true }),
    { history: true, navigation: false, results: false });
});

test("a link or identifier change re-renders the list but not the sidebar counts", () => {
  assert.deepEqual(plan(["aliasIdentifierLinks"]), { history: false, navigation: false, results: true });
  assert.deepEqual(plan(["identifiers"]), { history: false, navigation: false, results: true });
});

test("group and alias changes re-render the sidebar and the list", () => {
  assert.deepEqual(plan(["groups"]), { history: false, navigation: true, results: true });
  assert.deepEqual(plan(["aliases", "auditEvents"]), { history: false, navigation: true, results: true });
});

test("hidden pages are not rendered; showPage renders them when opened", () => {
  assert.deepEqual(plan(["aliases", "auditEvents"], { groupsPageVisible: false, historyPageVisible: true }),
    { history: true, navigation: true, results: false });
});

test("nothing from the main data is rendered before all main collections arrived", () => {
  assert.deepEqual(plan(["groups"], { ready: false }), { history: false, navigation: false, results: false });
  assert.deepEqual(plan(["auditEvents"], { ready: false, groupsPageVisible: false, historyPageVisible: true }),
    { history: true, navigation: false, results: false });
});

test("the first complete data set renders the sidebar and the list", () => {
  assert.deepEqual(plan(["auditEvents"], { firstRender: true }), { history: false, navigation: true, results: true });
});

test("indexLinks groups links by alias and finds a link by alias and identifier", () => {
  const links = [
    { id: "l1", aliasId: "a1", identifierId: "i1" },
    { id: "l2", aliasId: "a1", identifierId: "i2" },
    { id: "l3", aliasId: "a2", identifierId: "i1" }
  ];
  const index = indexLinks(links);
  assert.deepEqual(index.forAlias("a1").map((link) => link.id), ["l1", "l2"]);
  assert.deepEqual(index.forAlias("a2").map((link) => link.id), ["l3"]);
  assert.deepEqual(index.forAlias("missing"), []);
  assert.equal(index.find("a2", "i1").id, "l3");
  assert.equal(index.find("a2", "i2"), null);
  // Same answers as the previous per-row scans.
  for (const aliasId of ["a1", "a2", "x"]) {
    assert.deepEqual(index.forAlias(aliasId), links.filter((link) => link.aliasId === aliasId));
  }
});

test("audit events are sorted newest first without mutating the snapshot", () => {
  const at = (iso) => ({ toMillis: () => Date.parse(iso) });
  const events = [
    { id: "old", occurredAt: at("2026-11-01T10:00:00Z") },
    { id: "pending", occurredAt: null },
    { id: "new", occurredAt: at("2026-12-01T10:00:00Z") },
    { id: "date", occurredAt: new Date("2026-11-15T10:00:00Z") }
  ];
  const original = events.map((event) => event.id);
  assert.deepEqual(sortAuditEventsNewestFirst(events).map((event) => event.id), ["new", "date", "old", "pending"]);
  assert.deepEqual(events.map((event) => event.id), original);
  assert.equal(timestampMillis(undefined), 0);
});

test("the shared date formatter gives the same text as before", () => {
  const date = new Date("2026-11-28T10:00:00Z");
  const expected = new Intl.DateTimeFormat("uk-UA", { dateStyle: "medium", timeStyle: "short" }).format(date);
  assert.equal(formatDateTime(date), expected);
  assert.equal(formatDateTime({ toDate: () => date }), expected);
  assert.equal(formatDateTime(null, "Щойно"), "Щойно");
  assert.equal(formatDateTime(undefined), "");
});
