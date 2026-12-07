import test from "node:test";
import assert from "node:assert/strict";
import { matchNotebook, parseQuery, rowMatches } from "../web/js/search.mjs";
import { arrangeNotebooks, layoutFromGroups, normalizeLayout, sameLayout, togglePinned } from "../web/js/layout.mjs";
import { needsRebalance, orderBetween, ordersBetween, rebalance } from "../web/js/order.mjs";
import { newId, workspaceToModel } from "../web/js/model.mjs";

const row = (id, callsign, ids, note = "") => ({ id, callsign, ids, note });

test("numeric query: substring inside one ID, not across '/'", () => {
  const q = parseQuery("26");
  assert.equal(q.kind, "number");
  assert.equal(rowMatches(row("r", "A", "9/30/265"), q), true);
  assert.equal(rowMatches(row("r", "A", "126"), q), true);
  assert.equal(rowMatches(row("r", "A", "2/6"), q), false);
  assert.equal(rowMatches(row("r", "A", "9/30/265"), parseQuery("302")), false);
  assert.equal(rowMatches(row("r", "A", "105"), parseQuery("05")), true);
  assert.equal(rowMatches(row("r", "Позивний 26", ""), q), false);
});

test("text query: callsign, note, notebook title; not frequencies", () => {
  const q = parseQuery("арх");
  assert.equal(rowMatches(row("r", "Черкес", "9", "АРХІП виходив"), q), true);
  assert.equal(rowMatches(row("r", "Черкес", "9"), parseQuery("черк")), true);
  const notebook = { title: "Північ", freqs: "165.150", rows: [row("r1", "Лис", "7")] };
  assert.deepEqual(matchNotebook(notebook, parseQuery("півн")).visible, true);
  assert.equal(matchNotebook(notebook, parseQuery("165.150")).visible, false);
  assert.equal(matchNotebook(notebook, parseQuery("7")).matchingRowIds.has("r1"), true);
  assert.equal(matchNotebook(notebook, parseQuery("")).visible, true);
});

test("layout: new notebooks first in 'Інші', deleted ones ignored", () => {
  const layout = normalizeLayout({ order: ["b", "gone", "a", "c"], pinned: ["c", "gone"] });
  assert.deepEqual(arrangeNotebooks(["new", "a", "b", "c"], layout), { pinned: ["c"], others: ["new", "b", "a"] });
  assert.deepEqual(arrangeNotebooks(["a", "b"], normalizeLayout(null)), { pinned: [], others: ["a", "b"] });
});

test("layout: pin/unpin moves the card to the start of its group", () => {
  const arrangement = { pinned: ["p"], others: ["a", "b"] };
  assert.deepEqual(togglePinned(arrangement, "b"), { order: ["b", "p", "a"], pinned: ["b", "p"] });
  assert.deepEqual(togglePinned(arrangement, "p"), { order: ["p", "a", "b"], pinned: [] });
  assert.equal(sameLayout(layoutFromGroups(["p"], ["a"]), { order: ["p", "a"], pinned: ["p"] }), true);
});

test("fractional order", () => {
  assert.equal(orderBetween(null, null), 1);
  assert.equal(orderBetween(1, 2), 1.5);
  assert.equal(orderBetween(null, 1), 0);
  assert.equal(orderBetween(3, null), 4);
  assert.equal(needsRebalance(1, 1 + 1e-9, 2), true);
  assert.deepEqual(rebalance(["a", "b"]), [{ id: "a", order: 1 }, { id: "b", order: 2 }]);
  assert.deepEqual(ordersBetween(1, 2, 3), [1.25, 1.5, 1.75]);
  assert.deepEqual(ordersBetween(5, null, 2), [6, 7]);
});

test("model: rows sorted by order; partial fragments skipped", () => {
  const ts = (ms) => ({ toMillis: () => ms });
  const model = workspaceToModel({
    version: 3,
    notebooks: {
      n1: { title: "Старий", createdAt: ts(1), rows: { r2: { callsign: "Б", order: 2, createdAt: ts(1) }, r1: { callsign: "А", order: 1, createdAt: ts(1) }, broken: { note: "x" }, ghost: { callsign: "В", updatedBy: "x" } } },
      n2: { title: "Новий", createdAt: ts(2), color: "weird", rows: {} },
      orphan: { rows: { r9: { note: "offline edit after delete" } } },
      ghost: { title: "renamed after delete", updatedBy: "x" }
    }
  });
  assert.deepEqual(model.notebooks.map((n) => n.id), ["n2", "n1"]);
  assert.deepEqual(model.byId.get("n1").rows.map((r) => r.id), ["r1", "r2"]);
  assert.equal(model.byId.get("n2").color, "def");
  assert.equal(model.version, 3);
  assert.equal(workspaceToModel(null).exists, false);
});

test("generated ids are field-path safe", () => {
  const ids = new Set(Array.from({ length: 200 }, () => newId("r")));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^r[0-9A-Za-z]{12}$/);
});
