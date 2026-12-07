import test from "node:test";
import assert from "node:assert/strict";
import { createAuthSession } from "../web/js/auth-session.mjs";

const USER_A = { uid: "u-a", email: "a@analyticmanager.local" };
const USER_B = { uid: "u-b", email: "b@analyticmanager.local" };

function setup() {
  const log = [];
  let active = false;
  const sync = {
    start: () => { active = true; log.push("start"); },
    stop: () => { active = false; log.push("stop"); },
    isActive: () => active
  };
  const session = createAuthSession({ sync, onStart: () => log.push("onStart"), clearLocalState: () => log.push("clear") });
  return { session, sync, log };
}

test("sign-in starts once; a repeated event for the same user does nothing", () => {
  const { session, log } = setup();
  assert.equal(session.userChanged(USER_A), "started");
  assert.equal(session.userChanged(USER_A), "unchanged");
  assert.deepEqual(log, ["onStart", "start"]);
  assert.equal(session.currentUid(), "u-a");
});

test("switching accounts clears the previous user's state before starting again", () => {
  const { session, log } = setup();
  session.userChanged(USER_A);
  log.length = 0;
  session.userChanged(USER_B);
  assert.deepEqual(log, ["stop", "clear", "onStart", "start"]);
  assert.equal(session.currentUid(), "u-b");
});

test("async results of an ended session are dropped", () => {
  const { session } = setup();
  session.userChanged(USER_A);
  const captured = session.generation();
  assert.equal(session.isCurrent(captured), true);
  session.userChanged(null);
  assert.equal(session.isCurrent(captured), false);
  session.userChanged(USER_A);
  assert.equal(session.isCurrent(captured), false);
});

test("logout stops before signOut and clears after it", async () => {
  const { session, sync, log } = setup();
  session.userChanged(USER_A);
  log.length = 0;
  let activeAtSignOut = null;
  await session.logout(async () => { activeAtSignOut = sync.isActive(); });
  assert.equal(activeAtSignOut, false);
  // stop() runs before signOut and again when the session ends; it must be idempotent.
  assert.deepEqual(log.filter((entry) => entry !== "stop"), ["clear"]);
  assert.equal(log[0], "stop");
  assert.equal(session.currentUid(), null);
  assert.equal(session.userChanged(null), "signed-out");
});

test("a failed logout keeps the session and resumes it", async () => {
  const { session, sync } = setup();
  session.userChanged(USER_A);
  await assert.rejects(session.logout(async () => { throw new Error("offline"); }), /offline/);
  assert.equal(session.currentUid(), "u-a");
  assert.equal(sync.isActive(), true);
});
