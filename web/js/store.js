// The only module that reads and writes notebook data in Firestore (PROJECT_PROMPT.md §5, §6).
// One listener on workspace/main, one on userLayouts/{uid}. Every data change is one write batch:
// field-path update of workspace/main + version increment, meta/state, and its audit events.
// Batches (not transactions) also work offline: the SDK queues them.
import { getFirebaseServices } from "./firebase.js";
import { normalizeLayout } from "./layout.mjs";
import { workspaceToModel } from "./model.mjs";

const LAYOUT_SAVE_DELAY_MS = 800;

export const SYNC_STATES = Object.freeze({
  synced: "Синхронізовано",
  saving: "Збереження…",
  offlineQueued: "Офлайн, зміни в черзі",
  offline: "Офлайн"
});

export function createStore() {
  let services = null;
  let session = null; // { uid, email, role, handlers }
  let unsubscribers = [];
  let layoutTimer = null;
  let pendingLayout = null;
  let lastMetadata = { hasPendingWrites: false, fromCache: true };
  let bootstrapping = false;

  const online = () => globalThis.navigator?.onLine !== false;

  function syncState() {
    if (!online()) return lastMetadata.hasPendingWrites ? "offlineQueued" : "offline";
    return lastMetadata.hasPendingWrites ? "saving" : "synced";
  }

  function reportSyncState() {
    session?.handlers.onSyncState(syncState());
  }

  async function bootstrapWorkspace() {
    // Only an editor creates the document, and only after the server confirmed it does not exist.
    if (bootstrapping || session?.role !== "editor") return;
    bootstrapping = true;
    const { db, firestoreSdk: fs } = services;
    const workspaceRef = fs.doc(db, "workspace", "main");
    const metaRef = fs.doc(db, "meta", "state");
    try {
      await fs.runTransaction(db, async (transaction) => {
        const current = await transaction.get(workspaceRef);
        if (current.exists()) return;
        transaction.set(workspaceRef, { schemaVersion: 1, version: 1, updatedAt: fs.serverTimestamp(), updatedBy: session.email, notebooks: {} });
        transaction.set(metaRef, { version: 1, updatedAt: fs.serverTimestamp() });
      });
    } catch (error) {
      session?.handlers.onError("bootstrap", error);
    } finally {
      bootstrapping = false;
    }
  }

  async function start({ uid, email, role, handlers }) {
    stop();
    session = { uid, email, role, handlers };
    const current = session;
    services = await getFirebaseServices();
    if (session !== current) return; // signed out while loading
    const { db, firestoreSdk: fs } = services;

    unsubscribers.push(fs.onSnapshot(
      fs.doc(db, "workspace", "main"),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (session !== current) return;
        lastMetadata = { hasPendingWrites: snapshot.metadata.hasPendingWrites, fromCache: snapshot.metadata.fromCache };
        const data = snapshot.exists() ? snapshot.data({ serverTimestamps: "estimate" }) : null;
        handlers.onWorkspace(workspaceToModel(data), { fromCache: snapshot.metadata.fromCache });
        reportSyncState();
        if (!data && !snapshot.metadata.fromCache) bootstrapWorkspace();
      },
      (error) => handlers.onError("workspace", error)
    ));

    unsubscribers.push(fs.onSnapshot(
      fs.doc(db, "userLayouts", uid),
      (snapshot) => {
        if (session !== current) return;
        handlers.onLayout(normalizeLayout(snapshot.exists() ? snapshot.data() : null));
      },
      (error) => handlers.onError("layout", error)
    ));

    globalThis.addEventListener?.("online", reportSyncState);
    globalThis.addEventListener?.("offline", reportSyncState);
  }

  function stop() {
    flushLayout();
    for (const unsubscribe of unsubscribers) unsubscribe();
    unsubscribers = [];
    globalThis.removeEventListener?.("online", reportSyncState);
    globalThis.removeEventListener?.("offline", reportSyncState);
    session = null;
    lastMetadata = { hasPendingWrites: false, fromCache: true };
  }

  function fieldValues() {
    const fs = services.firestoreSdk;
    return { now: () => fs.serverTimestamp(), remove: () => fs.deleteField() };
  }

  // op: { updates, audits } from ops.mjs. Resolves when the server accepted the batch; while offline
  // it stays pending and the change is already visible locally.
  function commit(op) {
    if (!session || !services) return Promise.reject(Object.assign(new Error("Немає активного сеансу."), { code: "unauthenticated" }));
    const { db, firestoreSdk: fs } = services;
    const batch = fs.writeBatch(db);
    batch.update(fs.doc(db, "workspace", "main"), {
      ...op.updates,
      version: fs.increment(1),
      updatedAt: fs.serverTimestamp(),
      updatedBy: session.email
    });
    batch.set(fs.doc(db, "meta", "state"), { version: fs.increment(1), updatedAt: fs.serverTimestamp() }, { merge: true });
    for (const audit of op.audits) {
      batch.set(fs.doc(fs.collection(db, "auditEvents")), {
        ...audit,
        occurredAt: fs.serverTimestamp(),
        actorUid: session.uid,
        actorEmail: session.email
      });
    }
    const result = batch.commit();
    reportSyncState();
    return result;
  }

  // Personal layout: debounced so a series of drags gives one write (§5.4).
  function saveLayout(layout) {
    pendingLayout = layout;
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(flushLayout, LAYOUT_SAVE_DELAY_MS);
  }

  function flushLayout() {
    clearTimeout(layoutTimer);
    layoutTimer = null;
    if (!pendingLayout || !session || !services) return;
    const layout = pendingLayout;
    pendingLayout = null;
    const { db, firestoreSdk: fs } = services;
    const handlers = session.handlers;
    fs.setDoc(fs.doc(db, "userLayouts", session.uid), { order: layout.order, pinned: layout.pinned, updatedAt: fs.serverTimestamp() })
      .catch((error) => handlers.onError("layout-save", error));
  }

  return { start, stop, commit, saveLayout, fieldValues, syncState };
}
