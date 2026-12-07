// Runs inside the Firestore emulator: npm run test:rules
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";

const PROJECT_ID = "demo-analyticmanager";
const EDITOR = "editor@analyticmanager.local";
const VIEWER = "viewer@analyticmanager.local";
const STRANGER = "stranger@analyticmanager.local";

let env;

const asUser = (uid, email) => env.authenticatedContext(uid, { email }).firestore();
const asEditor = () => asUser("u-editor", EDITOR);
const asViewer = () => asUser("u-viewer", VIEWER);
const asStranger = () => asUser("u-stranger", STRANGER);
const asAnonymous = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    await context.firestore().doc("config/access").set({ editors: [EDITOR], viewers: [VIEWER] });
  });
});

after(async () => {
  await env?.cleanup();
});

test("config/access: any signed-in user can read it, so a user without a role learns that", async () => {
  await assertSucceeds(asEditor().doc("config/access").get());
  await assertSucceeds(asViewer().doc("config/access").get());
  await assertSucceeds(asStranger().doc("config/access").get());
});

test("config/access: unauthenticated users cannot read it", async () => {
  await assertFails(asAnonymous().doc("config/access").get());
});

test("config/access: nobody can write it from a client, editors included", async () => {
  await assertFails(asEditor().doc("config/access").set({ editors: [EDITOR, STRANGER], viewers: [] }));
  await assertFails(asEditor().doc("config/access").update({ viewers: [STRANGER] }));
  await assertFails(asStranger().doc("config/access").set({ editors: [STRANGER] }));
  await assertFails(asEditor().doc("config/access").delete());
  await assertFails(asEditor().doc("config/other").set({ a: 1 }));
});

test("config: the collection cannot be listed", async () => {
  await assertFails(asEditor().collection("config").get());
});

test("everything else is denied for now (workspace rules arrive in stage 2)", async () => {
  for (const db of [asEditor(), asViewer(), asStranger(), asAnonymous()]) {
    await assertFails(db.doc("workspace/main").get());
    await assertFails(db.doc("workspace/main").set({ version: 1 }));
    await assertFails(db.doc("groups/g1").get());
    await assertFails(db.collection("auditEvents").get());
  }
});
