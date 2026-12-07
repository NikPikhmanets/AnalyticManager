import test from "node:test";
import assert from "node:assert/strict";
import { ROLE_LABELS, roleFor } from "../web/js/access.mjs";

const access = {
  editors: ["nick@analyticmanager.local"],
  viewers: ["olha@analyticmanager.local", "nick@analyticmanager.local"]
};

test("editors and viewers get their role; editor wins when listed twice", () => {
  assert.equal(roleFor("nick@analyticmanager.local", access), "editor");
  assert.equal(roleFor("olha@analyticmanager.local", access), "viewer");
});

test("an address in no list, a missing document or missing lists give no role", () => {
  assert.equal(roleFor("ivan@analyticmanager.local", access), null);
  assert.equal(roleFor("nick@analyticmanager.local", null), null);
  assert.equal(roleFor("nick@analyticmanager.local", {}), null);
  assert.equal(roleFor("nick@analyticmanager.local", { editors: "nick@analyticmanager.local" }), null);
  assert.equal(roleFor("", access), null);
  assert.equal(roleFor(undefined, access), null);
});

test("comparison is exact, like in Security Rules", () => {
  assert.equal(roleFor("Nick@analyticmanager.local", access), null);
});

test("role labels are Ukrainian", () => {
  assert.equal(ROLE_LABELS.editor, "Редактор");
  assert.equal(ROLE_LABELS.viewer, "Лише читання");
});
