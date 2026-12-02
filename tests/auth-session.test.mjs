import test from "node:test";
import assert from "node:assert/strict";
import { createAuthSession } from "../web/js/auth-session.mjs";
import { createDataAccess } from "../web/js/data.js";
import { SYNCED_COLLECTIONS, createWorkspaceSync } from "../web/js/workspace-sync.mjs";
import { createFakeFirestore } from "./support/fake-firestore.mjs";

const USER_A = { uid: "u-a", email: "moderator01@analitycmanager.local" };
const USER_B = { uid: "u-b", email: "moderator02@analitycmanager.local" };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// The session wired the way app.js wires it, with a local state object standing in for the app's
// in-memory data and UI state (search text, selection, open dialog, ...).
function setup() {
  const fake = createFakeFirestore({
    groups: { g1: { name: "Відділ А" } },
    aliases: { a1: { name: "Falcon", groupId: "g1" } },
    identifiers: {}, aliasIdentifierLinks: {}, auditEvents: {}
  });
  let currentUser = null;
  const access = createDataAccess(true, async () => fake.firestore, async () => ({ db: {}, auth: { currentUser } }));
  const log = [];
  const local = { groups: [], aliases: [], search: "", selectedGroupId: "", dialogOpen: false };
  const sync = createWorkspaceSync({
    subscribe: access.subscribeToCollection,
    onChange: (name, docs) => { if (name in local) local[name] = docs; },
    onError: (name, error) => log.push(["error", name, error.code])
  });
  const session = createAuthSession({
    sync,
    onStart: () => log.push(["start", sync.isActive()]),
    clearLocalState: () => {
      log.push(["clear", fake.activeListenerCount()]);
      Object.assign(local, { groups: [], aliases: [], search: "", selectedGroupId: "", dialogOpen: false });
    }
  });
  const signIn = async (user) => { currentUser = user; session.userChanged(user); await settle(); };
  return { fake, sync, session, local, log, signIn, setUser: (user) => { currentUser = user; } };
}

test("sign-in subscribes once; a repeated auth event for the same user does not resubscribe", async () => {
  const { fake, sync, session, signIn } = setup();
  await signIn(USER_A);
  assert.equal(fake.activeListenerCount(), 5);
  assert.equal(session.userChanged(USER_A), "unchanged");
  await settle();
  assert.equal(fake.onSnapshotCalls(), 5);
  assert.equal(sync.isReady(SYNCED_COLLECTIONS), true);
});

test("logout closes every listener before signOut runs, then clears the local state", async () => {
  const { fake, sync, session, local, log, signIn } = setup();
  await signIn(USER_A);
  Object.assign(local, { search: "fal", selectedGroupId: "g1", dialogOpen: true });
  let listenersAtSignOut = null;
  await session.logout(async () => { listenersAtSignOut = fake.activeListenerCount(); });
  assert.equal(listenersAtSignOut, 0);
  assert.equal(fake.activeListenerCount(), 0);
  assert.equal(sync.isActive(), false);
  assert.deepEqual(local, { groups: [], aliases: [], search: "", selectedGroupId: "", dialogOpen: false });
  assert.deepEqual(log.filter(([kind]) => kind === "clear"), [["clear", 0]], "cleared once, with no listener left");
  assert.equal(session.currentUid(), null);
});

test("Firebase reporting sign-out after logout is harmless (idempotent)", async () => {
  const { fake, session, local, signIn } = setup();
  await signIn(USER_A);
  await session.logout(async () => {});
  assert.equal(session.userChanged(null), "signed-out");
  assert.equal(fake.activeListenerCount(), 0);
  assert.deepEqual(local.groups, []);
});

test("logout during active synchronisation leaves no listener behind", async () => {
  const { fake, session, local } = setup();
  session.userChanged(USER_A); // subscriptions are still being set up
  await session.logout(async () => {});
  await settle();
  assert.equal(fake.activeListenerCount(), 0, "late subscriptions were closed");
  fake.externalSet("groups", "g2", { name: "Після виходу" });
  await settle();
  assert.deepEqual(local.groups, [], "no snapshot reaches the cleared state");
});

test("signing in again as the same user reloads the data with one set of listeners", async () => {
  const { fake, sync, session, local, signIn } = setup();
  await signIn(USER_A);
  await session.logout(async () => {});
  assert.equal(sync.get("groups").length, 0);
  await signIn(USER_A);
  assert.equal(fake.activeListenerCount(), 5);
  assert.equal(fake.onSnapshotCalls(), 10, "fresh subscriptions, not reused ones");
  assert.deepEqual(local.groups.map((group) => group.name), ["Відділ А"]);
});

test("another user after logout starts from a clean state and loads data anew", async () => {
  const { fake, session, local, signIn } = setup();
  await signIn(USER_A);
  Object.assign(local, { search: "fal", selectedGroupId: "g1" });
  await session.logout(async () => {});
  assert.deepEqual([local.search, local.selectedGroupId, local.groups], ["", "", []]);
  await signIn(USER_B);
  assert.equal(session.currentUid(), USER_B.uid);
  assert.equal(fake.activeListenerCount(), 5);
  assert.deepEqual(local.aliases.map((alias) => alias.name), ["Falcon"]);
});

test("a direct switch to another account clears the previous user's state before loading", async () => {
  const { fake, session, local, log, signIn } = setup();
  await signIn(USER_A);
  Object.assign(local, { search: "fal", dialogOpen: true });
  log.length = 0;
  assert.equal(session.userChanged(USER_B), "started");
  assert.deepEqual(log[0], ["clear", 0], "cleared with listeners already closed");
  assert.deepEqual(log[1], ["start", false], "then the next session starts");
  await settle();
  assert.equal(fake.activeListenerCount(), 5);
  assert.equal(local.search, "");
  assert.equal(local.dialogOpen, false);
});

test("a failed logout keeps the session, its local state and resumes the listeners", async () => {
  const { fake, sync, session, local, log, signIn } = setup();
  await signIn(USER_A);
  Object.assign(local, { search: "fal", selectedGroupId: "g1" });
  const before = session.generation();
  log.length = 0;
  await assert.rejects(session.logout(async () => { throw Object.assign(new Error("offline"), { code: "auth/network-request-failed" }); }),
    { code: "auth/network-request-failed" });
  assert.equal(session.currentUid(), USER_A.uid);
  assert.equal(session.isCurrent(before), true, "operations of the current session stay valid");
  assert.deepEqual(log.filter(([kind]) => kind === "clear"), [], "local state not cleared");
  assert.equal(local.search, "fal");
  assert.equal(local.selectedGroupId, "g1");
  await settle();
  assert.equal(fake.activeListenerCount(), 5, "listeners resumed");
  assert.equal(sync.isActive(), true);
  fake.externalSet("groups", "g2", { name: "Відділ Б" });
  await settle();
  assert.equal(local.groups.length, 2, "updates arrive again");
});

test("an operation that finishes after logout is recognised as belonging to the old session", async () => {
  const { session, signIn } = setup();
  await signIn(USER_A);
  const captured = session.generation();
  await session.logout(async () => {});
  assert.equal(session.isCurrent(captured), false);
  await signIn(USER_A);
  assert.equal(session.isCurrent(captured), false, "not even for the same user signing in again");
  assert.equal(session.isCurrent(session.generation()), true);
});
