// In-memory stand-in for the Firestore functions the app uses, including onSnapshot.
// Like the real SDK, snapshots are delivered asynchronously: once on subscribe and after every commit.
export function createFakeFirestore(seed = {}) {
  const store = new Map(Object.entries(seed).map(([name, docs]) => [name, new Map(Object.entries(docs))]));
  const listeners = new Map();
  const snapshotDataOptions = [];
  let autoId = 0;
  let getDocsCalls = 0;
  let onSnapshotCalls = 0;
  const collectionOf = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  };
  const snapshotOf = (name) => ({
    docs: [...collectionOf(name)].map(([id, data]) => ({
      id,
      data: (options) => { snapshotDataOptions.push(options); return structuredClone(data); }
    }))
  });
  const notify = (name) => {
    for (const listener of listeners.get(name) ?? []) queueMicrotask(() => listener.active && listener.next(snapshotOf(name)));
  };

  const firestore = {
    collection: (db, name) => ({ name }),
    doc: (parent, name, id) => (name === undefined ? { col: parent.name, id: `auto-${++autoId}` } : { col: name, id }),
    serverTimestamp: () => "SERVER_TIME",
    getDocs: async ({ name }) => { getDocsCalls++; return snapshotOf(name); },
    onSnapshot: ({ name }, next, error) => {
      onSnapshotCalls++;
      const listener = { next, error, active: true };
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(listener);
      queueMicrotask(() => listener.active && next(snapshotOf(name)));
      return () => { listener.active = false; listeners.get(name)?.delete(listener); };
    },
    runTransaction: async (db, callback) => {
      const pending = [];
      const transaction = {
        get: async ({ col, id }) => {
          const data = collectionOf(col).get(id);
          return { exists: () => data !== undefined, data: () => structuredClone(data) };
        },
        set: (ref, data) => { pending.push(["set", ref, data]); return transaction; },
        update: (ref, data) => { pending.push(["update", ref, data]); return transaction; },
        delete: (ref) => { pending.push(["delete", ref]); return transaction; }
      };
      const result = callback(transaction);
      if (typeof result?.then !== "function") throw new Error("Transaction callback must return a Promise");
      const value = await result;
      const touched = new Set();
      for (const [op, { col, id }, data] of pending) {
        const docs = collectionOf(col);
        if (op === "set") docs.set(id, structuredClone(data));
        else if (op === "update") docs.set(id, { ...docs.get(id), ...structuredClone(data) });
        else docs.delete(id);
        touched.add(col);
      }
      for (const col of touched) notify(col);
      return value;
    }
  };

  return {
    firestore,
    // A change made by another user/session.
    externalSet(name, id, data) { collectionOf(name).set(id, structuredClone(data)); notify(name); },
    externalDelete(name, id) { collectionOf(name).delete(id); notify(name); },
    // Firestore reports a listener error once and then removes that listener.
    failListeners(name, error) {
      for (const listener of [...(listeners.get(name) ?? [])]) {
        listener.active = false;
        listeners.get(name).delete(listener);
        listener.error(error);
      }
    },
    activeListenerCount: () => [...listeners.values()].reduce((total, set) => total + set.size, 0),
    activeListenerNames: () => [...listeners].flatMap(([name, set]) => [...set].map(() => name)).sort(),
    snapshotDataOptions,
    getDocsCalls: () => getDocsCalls,
    onSnapshotCalls: () => onSnapshotCalls,
    docs: (name) => [...collectionOf(name)].map(([id, data]) => ({ id, ...data }))
  };
}
