// Runs inside the Firestore emulator: npm run test:rules
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import firebase from "firebase/compat/app";
import "firebase/compat/firestore";

const PROJECT_ID = "demo-analyticmanager";
const EDITOR = "editor@analyticmanager.local";
const VIEWER = "viewer@analyticmanager.local";
const STRANGER = "stranger@analyticmanager.local";
const { FieldValue } = firebase.firestore;

let env;

const asUser = (uid, email) => env.authenticatedContext(uid, { email }).firestore();
const asEditor = () => asUser("u-editor", EDITOR);
const asViewer = () => asUser("u-viewer", VIEWER);
const asStranger = () => asUser("u-stranger", STRANGER);
const asAnonymous = () => env.unauthenticatedContext().firestore();

function auditEvent(overrides = {}) {
  return {
    occurredAt: FieldValue.serverTimestamp(),
    actorUid: "u-editor",
    actorEmail: EDITOR,
    action: "row.updated",
    notebookId: "n1",
    notebookTitle: "Північ",
    rowId: "r1",
    fromNotebookId: null,
    before: { ids: "9" },
    after: { ids: "9/30" },
    summary: "Змінено «Черкес»",
    ...overrides
  };
}

// The batch the app sends for every data change (store.js commit).
function changeBatch(db, { updates = { "notebooks.n1.rows.r1.ids": "9/30" }, workspace = {}, meta = true, audits = [auditEvent()] } = {}) {
  const batch = db.batch();
  batch.update(db.doc("workspace/main"), {
    ...updates,
    version: FieldValue.increment(1),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: EDITOR,
    ...workspace
  });
  if (meta) batch.set(db.doc("meta/state"), { version: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  for (const audit of audits) batch.set(db.collection("auditEvents").doc(), audit);
  return batch.commit();
}

async function seedWorkspace() {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc("workspace/main").set({
      schemaVersion: 1, version: 5, updatedAt: new Date(), updatedBy: EDITOR,
      notebooks: { n1: { title: "Північ", freqs: "", color: "def", createdAt: new Date(), rows: { r1: { callsign: "Черкес", ids: "9", note: "", order: 1, createdAt: new Date() } } } }
    });
    await db.doc("meta/state").set({ version: 5, updatedAt: new Date() });
  });
}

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

// ---------- config/access ----------

test("config/access: any signed-in user can read it, anonymous cannot", async () => {
  await assertSucceeds(asEditor().doc("config/access").get());
  await assertSucceeds(asStranger().doc("config/access").get());
  await assertFails(asAnonymous().doc("config/access").get());
});

test("config/access: nobody can write it from a client, editors included", async () => {
  await assertFails(asEditor().doc("config/access").set({ editors: [EDITOR, STRANGER], viewers: [] }));
  await assertFails(asEditor().doc("config/access").update({ viewers: [STRANGER] }));
  await assertFails(asEditor().doc("config/access").delete());
  await assertFails(asEditor().collection("config").get());
});

// ---------- workspace/main and meta/state ----------

test("bootstrap: an editor creates workspace/main and meta/state together, version 1", async () => {
  const db = asEditor();
  const batch = db.batch();
  batch.set(db.doc("workspace/main"), { schemaVersion: 1, version: 1, updatedAt: FieldValue.serverTimestamp(), updatedBy: EDITOR, notebooks: {} });
  batch.set(db.doc("meta/state"), { version: 1, updatedAt: FieldValue.serverTimestamp() });
  await assertSucceeds(batch.commit());
});

test("bootstrap: a viewer cannot create the workspace; an editor cannot create it without meta/state", async () => {
  const viewer = asViewer();
  const batch = viewer.batch();
  batch.set(viewer.doc("workspace/main"), { schemaVersion: 1, version: 1, updatedAt: FieldValue.serverTimestamp(), updatedBy: VIEWER, notebooks: {} });
  batch.set(viewer.doc("meta/state"), { version: 1, updatedAt: FieldValue.serverTimestamp() });
  await assertFails(batch.commit());
  await assertFails(asEditor().doc("workspace/main").set({ schemaVersion: 1, version: 1, updatedAt: FieldValue.serverTimestamp(), updatedBy: EDITOR, notebooks: {} }));
});

test("reading the workspace: editor and viewer yes; no role and anonymous no", async () => {
  await seedWorkspace();
  await assertSucceeds(asEditor().doc("workspace/main").get());
  await assertSucceeds(asViewer().doc("workspace/main").get());
  await assertSucceeds(asViewer().doc("meta/state").get());
  await assertFails(asStranger().doc("workspace/main").get());
  await assertFails(asStranger().doc("meta/state").get());
  await assertFails(asAnonymous().doc("workspace/main").get());
  await assertFails(asViewer().collection("workspace").get());
});

test("an editor's change batch (field paths + version + meta + audit) is accepted", async () => {
  await seedWorkspace();
  await assertSucceeds(changeBatch(asEditor()));
  const after = await asEditor().doc("workspace/main").get();
  if (after.data().version !== 6) throw new Error(`version ${after.data().version}`);
});

test("several audit events in one change batch are accepted (paste of many rows)", async () => {
  await seedWorkspace();
  await assertSucceeds(changeBatch(asEditor(), { audits: [auditEvent({ action: "row.created" }), auditEvent({ action: "row.created", rowId: "r2" })] }));
});

test("a viewer cannot write the workspace, even directly with the SDK", async () => {
  await seedWorkspace();
  const viewer = asViewer();
  await assertFails(changeBatch(viewer, { workspace: { updatedBy: VIEWER }, audits: [] }));
  await assertFails(viewer.doc("workspace/main").update({ "notebooks.n1.title": "X" }));
  await assertFails(viewer.doc("workspace/main").delete());
  await assertFails(viewer.doc("meta/state").set({ version: 99, updatedAt: FieldValue.serverTimestamp() }));
});

test("workspace updates must bump version by one, keep meta/state in step and name the editor", async () => {
  await seedWorkspace();
  const editor = asEditor();
  await assertFails(changeBatch(editor, { meta: false, audits: [] }));
  await assertFails(changeBatch(editor, { workspace: { version: 9 }, audits: [] }));
  await assertFails(changeBatch(editor, { workspace: { updatedBy: VIEWER }, audits: [] }));
  await assertFails(changeBatch(editor, { workspace: { extra: true }, audits: [] }));
  await assertFails(changeBatch(editor, { workspace: { schemaVersion: 2 }, audits: [] }));
  await assertFails(editor.doc("workspace/main").delete());
});

// The transaction the app uses for new rows and imports (store.js commitChecked): read, then write.
function changeTransaction(db, { updates, audits }) {
  return db.runTransaction(async (transaction) => {
    const workspace = db.doc("workspace/main");
    await transaction.get(workspace);
    transaction.update(workspace, { ...updates, version: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp(), updatedBy: EDITOR });
    transaction.set(db.doc("meta/state"), { version: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    for (const audit of audits) transaction.set(db.collection("auditEvents").doc(), audit);
  });
}

test("new rows and an import in a transaction are accepted for an editor", async () => {
  await seedWorkspace();
  const row = { callsign: "Лис", ids: "4", note: "", order: 2, createdAt: FieldValue.serverTimestamp(), createdBy: EDITOR, updatedAt: FieldValue.serverTimestamp(), updatedBy: EDITOR };
  await assertSucceeds(changeTransaction(asEditor(), {
    updates: { "notebooks.n1.rows.r2": row },
    audits: [auditEvent({ action: "row.created", rowId: "r2", before: null, after: { callsign: "Лис", ids: "4", note: "" } })]
  }));
  await assertSucceeds(changeTransaction(asEditor(), {
    updates: { "notebooks.n2": { title: "Імпорт", freqs: "", color: "def", createdAt: FieldValue.serverTimestamp(), rows: { r3: row } } },
    audits: [auditEvent({ action: "import", notebookId: "n2", rowId: null, before: null, after: { created: 1 }, summary: "Імпорт нового блокнота" })]
  }));
  const after = await asEditor().doc("workspace/main").get();
  if (after.data().version !== 7) throw new Error(`version ${after.data().version}`);
});

test("a user without a role and an anonymous user cannot write anything", async () => {
  await seedWorkspace();
  for (const db of [asStranger(), asAnonymous()]) {
    await assertFails(changeBatch(db, { audits: [] }));
    await assertFails(db.doc("workspace/main").update({ "notebooks.n1.title": "X" }));
    await assertFails(db.doc("meta/state").set({ version: 6, updatedAt: FieldValue.serverTimestamp() }));
    await assertFails(db.collection("auditEvents").add(auditEvent()));
  }
});

// ---------- auditEvents ----------

test("audit events cannot be written without a workspace change, nor changed or deleted", async () => {
  await seedWorkspace();
  const editor = asEditor();
  await assertFails(editor.collection("auditEvents").add(auditEvent()));
  await env.withSecurityRulesDisabled(async (context) => {
    await context.firestore().doc("auditEvents/e1").set({ ...auditEvent(), occurredAt: new Date() });
  });
  await assertFails(editor.doc("auditEvents/e1").update({ summary: "підправлено" }));
  await assertFails(editor.doc("auditEvents/e1").delete());
  await assertSucceeds(asViewer().collection("auditEvents").orderBy("occurredAt", "desc").limit(50).get());
  await assertFails(asStranger().collection("auditEvents").get());
});

test("audit events must name the real actor and a known action", async () => {
  await seedWorkspace();
  await assertFails(changeBatch(asEditor(), { audits: [auditEvent({ actorUid: "someone-else" })] }));
  await assertFails(changeBatch(asEditor(), { audits: [auditEvent({ actorEmail: VIEWER })] }));
  await assertFails(changeBatch(asEditor(), { audits: [auditEvent({ action: "row.hacked" })] }));
  await assertFails(changeBatch(asEditor(), { audits: [auditEvent({ extra: 1 })] }));
  await assertFails(changeBatch(asEditor(), { audits: [auditEvent({ occurredAt: new Date(0) })] }));
});

// ---------- userLayouts ----------

const layout = (overrides = {}) => ({ order: ["n1"], pinned: [], updatedAt: FieldValue.serverTimestamp(), ...overrides });

test("userLayouts: viewers and editors write only their own document", async () => {
  await assertSucceeds(asViewer().doc("userLayouts/u-viewer").set(layout()));
  await assertSucceeds(asViewer().doc("userLayouts/u-viewer").get());
  await assertSucceeds(asEditor().doc("userLayouts/u-editor").set(layout({ pinned: ["n1"] })));
  await assertFails(asViewer().doc("userLayouts/u-editor").get());
  await assertFails(asViewer().doc("userLayouts/u-editor").set(layout()));
  await assertFails(asStranger().doc("userLayouts/u-stranger").set(layout()));
  await assertFails(asViewer().collection("userLayouts").get());
});

test("userLayouts: only order, pinned and updatedAt", async () => {
  await assertFails(asViewer().doc("userLayouts/u-viewer").set(layout({ role: "editor" })));
  await assertFails(asViewer().doc("userLayouts/u-viewer").set({ order: ["n1"], updatedAt: FieldValue.serverTimestamp() }));
  await assertFails(asViewer().doc("userLayouts/u-viewer").set(layout({ order: "n1" })));
});

test("everything else is denied", async () => {
  for (const db of [asEditor(), asViewer(), asStranger(), asAnonymous()]) {
    await assertFails(db.doc("groups/g1").get());
    await assertFails(db.doc("other/x").set({ a: 1 }));
  }
});
