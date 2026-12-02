import test from "node:test";
import assert from "node:assert/strict";
import { REQUIRED_COLLECTIONS, SYNCED_COLLECTIONS, createWorkspaceSync } from "../web/js/workspace-sync.mjs";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// Fake subscribe(): records listeners and lets the test push snapshots or errors.
function createFakeSource({ delay = null } = {}) {
  const subscriptions = [];
  const subscribe = (name, onNext, onError) => {
    const subscription = { name, onNext, onError, unsubscribed: false };
    subscriptions.push(subscription);
    const unsubscribe = () => { subscription.unsubscribed = true; };
    return delay ? delay.then(() => unsubscribe) : unsubscribe;
  };
  const live = () => subscriptions.filter((item) => !item.unsubscribed);
  return {
    subscribe,
    subscriptions,
    live,
    emit: (name, docs) => subscriptions.filter((item) => item.name === name).forEach((item) => item.onNext(docs)),
    fail: (name, error) => subscriptions.filter((item) => item.name === name).forEach((item) => item.onError(error))
  };
}

function setup(options) {
  const source = createFakeSource(options);
  const changes = [];
  const errors = [];
  const sync = createWorkspaceSync({
    subscribe: source.subscribe,
    onChange: (name, docs) => changes.push([name, docs]),
    onError: (name, error) => errors.push([name, error.code])
  });
  return { source, changes, errors, sync };
}

const emitAll = (source) => {
  for (const name of SYNCED_COLLECTIONS) source.emit(name, [{ id: `${name}-1` }]);
};

test("start subscribes once to each synced collection", async () => {
  const { source, sync } = setup();
  sync.start();
  await tick();
  assert.deepEqual(source.live().map((item) => item.name), [...SYNCED_COLLECTIONS]);
  assert.equal(sync.activeSubscriptionCount(), 5);
  assert.equal(sync.isActive(), true);
});

test("initial snapshots are delivered and the workspace becomes ready", async () => {
  const { source, sync, changes } = setup();
  sync.start();
  await tick();
  assert.equal(sync.isReady(), false);
  for (const name of REQUIRED_COLLECTIONS) source.emit(name, [{ id: `${name}-1` }]);
  assert.equal(sync.isReady(), true);
  assert.equal(sync.hasReceived("auditEvents"), false);
  source.emit("auditEvents", [{ id: "e1" }]);
  assert.deepEqual(changes.map(([name]) => name), [...REQUIRED_COLLECTIONS, "auditEvents"]);
  assert.deepEqual(sync.get("groups"), [{ id: "groups-1" }]);
});

test("a later snapshot (external change) replaces the collection data", async () => {
  const { source, sync, changes } = setup();
  sync.start();
  await tick();
  emitAll(source);
  source.emit("aliases", [{ id: "a1", name: "Night" }, { id: "a2", name: "Wolf" }]);
  assert.deepEqual(sync.get("aliases"), [{ id: "a1", name: "Night" }, { id: "a2", name: "Wolf" }]);
  assert.deepEqual(changes.at(-1), ["aliases", [{ id: "a1", name: "Night" }, { id: "a2", name: "Wolf" }]]);
});

test("starting again closes the previous listeners instead of duplicating them", async () => {
  const { source, sync, changes } = setup();
  sync.start();
  await tick();
  const first = [...source.subscriptions];
  sync.start();
  await tick();
  assert.ok(first.every((item) => item.unsubscribed), "old listeners unsubscribed");
  assert.equal(source.live().length, 5);
  assert.equal(sync.activeSubscriptionCount(), 5);
  changes.length = 0;
  first[0].onNext([{ id: "stale" }]);
  assert.deepEqual(changes, [], "snapshots from the old session are ignored");
});

test("stop (logout) unsubscribes every listener and ignores later snapshots", async () => {
  const { source, sync, changes } = setup();
  sync.start();
  await tick();
  emitAll(source);
  sync.stop();
  assert.equal(source.live().length, 0);
  assert.equal(sync.activeSubscriptionCount(), 0);
  assert.equal(sync.isActive(), false);
  assert.deepEqual(sync.get("groups"), []);
  changes.length = 0;
  source.emit("groups", [{ id: "after-logout" }]);
  assert.deepEqual(changes, []);
});

test("a subscription that completes after stop is closed immediately", async () => {
  let release;
  const delay = new Promise((resolve) => { release = resolve; });
  const { source, sync } = setup({ delay });
  sync.start();
  await tick();
  sync.stop();
  release();
  await tick();
  assert.equal(source.subscriptions.length, 5);
  assert.equal(source.live().length, 0);
  assert.equal(sync.activeSubscriptionCount(), 0);
});

test("listener errors are reported per collection; other collections keep updating", async () => {
  const { source, sync, errors } = setup();
  sync.start();
  await tick();
  emitAll(source);
  source.fail("auditEvents", { code: "permission-denied" });
  source.fail("groups", { code: "unavailable" });
  assert.deepEqual(errors, [["auditEvents", "permission-denied"], ["groups", "unavailable"]]);
  source.emit("aliases", [{ id: "a9" }]);
  assert.deepEqual(sync.get("aliases"), [{ id: "a9" }]);
});

test("a failing subscribe call is reported and errors from an old session are ignored", async () => {
  const errors = [];
  let attempt = 0;
  const pending = [];
  const sync = createWorkspaceSync({
    subscribe: (name, onNext, onError) => {
      pending.push(onError);
      attempt++;
      if (name === "identifiers" && attempt <= 5) throw Object.assign(new Error("config"), { code: "firebase/not-configured" });
      return () => {};
    },
    onChange: () => {},
    onError: (name, error) => errors.push([name, error.code])
  });
  sync.start();
  await tick();
  assert.deepEqual(errors, [["identifiers", "firebase/not-configured"]]);
  sync.start();
  await tick();
  pending[0]({ code: "permission-denied" });
  assert.deepEqual(errors, [["identifiers", "firebase/not-configured"]]);
});

test("waitFor resolves when the data arrives, and false on timeout or stop", async () => {
  const { source, sync } = setup();
  sync.start();
  await tick();
  const arrived = sync.waitFor(() => sync.get("groups").some((group) => group.id === "g-new"), 1000);
  source.emit("groups", [{ id: "g-new" }]);
  assert.equal(await arrived, true);
  assert.equal(await sync.waitFor(() => false, 10), false);
  const cancelled = sync.waitFor(() => false, 1000);
  sync.stop();
  assert.equal(await cancelled, false);
  assert.equal(await sync.waitFor(() => true), false, "inactive sync never waits");
});

test("a collection is live while its listener runs, and not after an error or stop", async () => {
  const { source, sync } = setup();
  sync.start();
  await tick();
  assert.equal(sync.isLive("groups"), false, "nothing received yet");
  emitAll(source);
  assert.equal(sync.isLive("groups"), true);
  source.fail("groups", { code: "unavailable" });
  assert.equal(sync.isLive("groups"), false);
  assert.equal(sync.isLive("aliases"), true);
  sync.stop();
  assert.equal(sync.isLive("aliases"), false);
  sync.start();
  await tick();
  emitAll(source);
  assert.equal(sync.isLive("groups"), true, "a new session starts without the old failure");
});
