import test from "node:test";
import assert from "node:assert/strict";
import { createDataAccess } from "../web/js/data.js";
import { SYNCED_COLLECTIONS, createWorkspaceSync } from "../web/js/workspace-sync.mjs";
import { createFakeFirestore } from "./support/fake-firestore.mjs";

const ACTOR = { uid: "u1", email: "moderator01@analitycmanager.local" };
const seed = () => ({
  groups: { g1: { name: "Відділ А", createdAt: "T0", updatedAt: "T0" } },
  aliases: { a1: { name: "Night", groupId: "g1", createdAt: "T0", updatedAt: "T0" } },
  identifiers: {},
  aliasIdentifierLinks: {},
  auditEvents: {}
});

// data.js + workspace-sync.mjs wired together the way app.js does it.
async function setup() {
  const fake = createFakeFirestore(seed());
  const access = createDataAccess(true, async () => fake.firestore, async () => ({ db: {}, auth: { currentUser: ACTOR } }));
  const changes = [];
  const errors = [];
  const sync = createWorkspaceSync({
    subscribe: access.subscribeToCollection,
    onChange: (name) => changes.push(name),
    onError: (name, error) => errors.push([name, error.code])
  });
  sync.start();
  assert.equal(await sync.waitFor(() => sync.isReady(SYNCED_COLLECTIONS), 1000), true, "initial snapshots");
  return { fake, access, sync, changes, errors };
}

const until = (sync, predicate) => sync.waitFor(predicate, 1000);

test("after subscribing, the initial data of every collection is available", async () => {
  const { fake, sync } = await setup();
  assert.deepEqual(sync.get("groups"), [{ id: "g1", name: "Відділ А", createdAt: "T0", updatedAt: "T0" }]);
  assert.deepEqual(sync.get("aliases").map((alias) => alias.name), ["Night"]);
  assert.deepEqual(fake.activeListenerNames(), [...SYNCED_COLLECTIONS].sort());
  assert.ok(fake.snapshotDataOptions.every((options) => options?.serverTimestamps === "estimate"));
  assert.equal(fake.getDocsCalls(), 0, "no getDocs reads for the listing");
});

test("a change by another user arrives without reloading", async () => {
  const { fake, sync } = await setup();
  fake.externalSet("aliases", "a2", { name: "Wolf", groupId: "g1", createdAt: "T1", updatedAt: "T1" });
  assert.equal(await until(sync, () => sync.get("aliases").some((alias) => alias.name === "Wolf")), true);
  fake.externalSet("groups", "g1", { name: "Відділ А (новий)", createdAt: "T0", updatedAt: "T2" });
  assert.equal(await until(sync, () => sync.get("groups")[0].name === "Відділ А (новий)"), true);
  fake.externalSet("auditEvents", "e1", { actionType: "created", occurredAt: "T3" });
  assert.equal(await until(sync, () => sync.get("auditEvents").length === 1), true);
});

test("local operations arrive through the listeners once, without duplicates or reloads", async () => {
  const { fake, access, sync } = await setup();
  const readsBefore = fake.getDocsCalls();

  const { id: groupId } = await access.createGroup("Відділ Б");
  assert.equal(await until(sync, () => sync.get("groups").some((group) => group.id === groupId)), true);

  await access.updateAlias("a1", "Night Owl", groupId);
  assert.equal(await until(sync, () => sync.get("aliases")[0].name === "Night Owl"), true);
  assert.equal(sync.get("aliases")[0].groupId, groupId);

  const { linkId, identifierId } = await access.addIdentifierToAlias("a1", "007");
  assert.equal(await until(sync, () => sync.get("aliasIdentifierLinks").length === 1), true);
  assert.deepEqual(sync.get("identifiers").map((identifier) => identifier.value), ["007"]);

  await access.removeIdentifierFromAlias(linkId);
  assert.equal(await until(sync, () => sync.get("aliasIdentifierLinks").length === 0), true);
  assert.ok(sync.get("identifiers").some((identifier) => identifier.id === identifierId), "identifier kept");

  await until(sync, () => sync.get("auditEvents").length === 6);
  assert.deepEqual(sync.get("auditEvents").map((event) => event.actionType).sort(),
    ["added", "created", "created", "moved", "removed", "renamed"]);
  assert.equal(sync.get("groups").length, 2, "no duplicated records");
  assert.equal(fake.activeListenerCount(), 5, "still one listener per collection");
  // Only the validation reads that operations already did before (groups/aliases), no full reload.
  assert.ok(fake.getDocsCalls() - readsBefore <= 4);
});

test("logout closes every Firestore listener", async () => {
  const { fake, sync } = await setup();
  assert.equal(fake.activeListenerCount(), 5);
  sync.stop();
  assert.equal(fake.activeListenerCount(), 0);
  fake.externalSet("groups", "g9", { name: "Після виходу" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sync.get("groups"), []);
});

test("signing in again does not leave duplicate Firestore listeners", async () => {
  const { fake, sync } = await setup();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  sync.start();
  await settle();
  sync.start();
  await settle();
  assert.equal(sync.isReady(SYNCED_COLLECTIONS), true);
  assert.equal(sync.activeSubscriptionCount(), 5);
  assert.equal(fake.activeListenerCount(), 5);
  assert.deepEqual(fake.activeListenerNames(), [...SYNCED_COLLECTIONS].sort());
});

test("a listener error is reported and the other collections keep syncing", async () => {
  const { fake, sync, errors } = await setup();
  fake.failListeners("auditEvents", { code: "permission-denied" });
  assert.deepEqual(errors, [["auditEvents", "permission-denied"]]);
  fake.externalSet("groups", "g2", { name: "Відділ В" });
  assert.equal(await until(sync, () => sync.get("groups").length === 2), true);
  sync.stop();
  assert.equal(fake.activeListenerCount(), 0);
});

// --- Optimisation checks -------------------------------------------------------------------

import { buildAliasViewResults, buildIdentifierViewResults } from "../web/js/search.mjs";
import { sortAuditEventsNewestFirst } from "../web/js/view-model.mjs";

// As app.js wires it: validation reads use the live data while a listener is running.
async function setupWithLiveValidation() {
  const context = await setup();
  context.access.setLiveCollections((name) => (context.sync.isLive(name) ? context.sync.get(name) : null));
  return context;
}

test("own operations do not read collections again: zero getDocs while listeners are live", async () => {
  const { fake, access, sync } = await setupWithLiveValidation();
  const { id: groupId } = await access.createGroup("Відділ Б");
  await until(sync, () => sync.get("groups").some((group) => group.id === groupId));
  await access.updateGroup(groupId, "Відділ Б2");
  const { id: aliasId } = await access.createAlias("Wolf", groupId);
  await until(sync, () => sync.get("aliases").some((alias) => alias.id === aliasId));
  await access.updateAlias(aliasId, "Wolf Prime", "g1");
  const { linkId } = await access.addIdentifierToAlias(aliasId, "305");
  await access.removeIdentifierFromAlias(linkId);
  assert.equal(fake.getDocsCalls(), 0);
  await until(sync, () => sync.get("aliases").some((alias) => alias.name === "Wolf Prime"));
  assert.equal(sync.get("groups").find((group) => group.id === groupId).name, "Відділ Б2");
});

test("validation on live data still rejects duplicates and missing groups", async () => {
  const { fake, access } = await setupWithLiveValidation();
  await assert.rejects(access.createGroup("відділ а"), { code: "data/duplicate-group-name" });
  await assert.rejects(access.createAlias("NIGHT", "g1"), { code: "data/duplicate-alias-name" });
  await assert.rejects(access.createAlias("Lynx", "no-such-group"), { code: "data/group-not-found" });
  assert.equal(fake.getDocsCalls(), 0);
});

test("validation falls back to reading Firestore when a listener has failed", async () => {
  const { fake, access, sync } = await setupWithLiveValidation();
  fake.failListeners("groups", { code: "unavailable" });
  assert.equal(sync.isLive("groups"), false);
  await access.createGroup("Відділ В");
  assert.equal(fake.getDocsCalls(), 1, "groups read once because its live data may be stale");
});

test("after one document changes, both views are correct and keep the search and group filter", async () => {
  const { fake, access, sync } = await setupWithLiveValidation();
  await access.createGroup("Відділ Б");
  await until(sync, () => sync.get("groups").length === 2);
  const groupB = sync.get("groups").find((group) => group.name === "Відділ Б").id;
  fake.externalSet("aliases", "a2", { name: "Nightingale", groupId: groupB, createdAt: "T1", updatedAt: "T1" });
  await access.addIdentifierToAlias("a1", "101");
  await until(sync, () => sync.get("aliases").length === 2 && sync.get("aliasIdentifierLinks").length === 1);
  const view = (filters) => ({
    groups: sync.get("groups"), aliases: sync.get("aliases"), identifiers: sync.get("identifiers"),
    links: sync.get("aliasIdentifierLinks"), ...filters
  });
  const filters = { query: "night", groupId: "g1" };
  assert.deepEqual(buildAliasViewResults(view(filters)).flatMap((group) => group.aliases.map((alias) => alias.name)), ["Night"]);

  // One document changes (another user renames the alias): same filters, updated result.
  fake.externalSet("aliases", "a1", { name: "Night Owl", groupId: "g1", createdAt: "T0", updatedAt: "T2" });
  await until(sync, () => sync.get("aliases").some((alias) => alias.name === "Night Owl"));
  assert.deepEqual(buildAliasViewResults(view(filters)).flatMap((group) => group.aliases.map((alias) => alias.name)), ["Night Owl"]);
  assert.deepEqual(buildIdentifierViewResults(view(filters)).map((identifier) => [identifier.value, identifier.aliases.map((alias) => alias.name)]),
    [["101", ["Night Owl"]]]);
  // The other group is still excluded by the group filter, and included without it.
  assert.equal(buildAliasViewResults(view({ query: "night", groupId: "" })).flatMap((group) => group.aliases).length, 2);
});

test("operations, searches, mode and group changes create no extra subscriptions", async () => {
  const { fake, access, sync } = await setupWithLiveValidation();
  assert.equal(fake.onSnapshotCalls(), 5);
  await access.createGroup("Відділ Б");
  await access.addIdentifierToAlias("a1", "101");
  await until(sync, () => sync.get("aliasIdentifierLinks").length === 1);
  for (const query of ["", "n", "ni", "night"]) {
    for (const groupId of ["", "g1"]) {
      const options = { groups: sync.get("groups"), aliases: sync.get("aliases"), identifiers: sync.get("identifiers"), links: sync.get("aliasIdentifierLinks"), query, groupId };
      buildAliasViewResults(options);
      buildIdentifierViewResults(options);
    }
  }
  assert.equal(fake.onSnapshotCalls(), 5);
  assert.equal(fake.activeListenerCount(), 5);
  assert.equal(sync.activeSubscriptionCount(), 5);
});

test("the change history receives new events and lists them newest first", async () => {
  const { fake, access, sync } = await setupWithLiveValidation();
  const at = (iso) => new Date(iso);
  fake.externalSet("auditEvents", "old", { actionType: "created", entityType: "group", occurredAt: at("2026-11-01T00:00:00Z") });
  await until(sync, () => sync.get("auditEvents").length === 1);
  fake.externalSet("auditEvents", "new", { actionType: "renamed", entityType: "group", occurredAt: at("2026-12-01T00:00:00Z") });
  await until(sync, () => sync.get("auditEvents").length === 2);
  assert.deepEqual(sortAuditEventsNewestFirst(sync.get("auditEvents")).map((event) => event.id), ["new", "old"]);
  await access.createGroup("Відділ Б");
  await until(sync, () => sync.get("auditEvents").length === 3);
  assert.equal(sync.get("auditEvents").filter((event) => event.actionType === "created" && event.entityType === "group").length, 2);
});
