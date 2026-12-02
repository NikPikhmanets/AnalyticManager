// Live synchronisation of the workspace collections through Firestore onSnapshot.
// Independent of Firebase: `subscribe(name, onNext, onError)` must return (a promise of) an unsubscribe function.
export const SYNCED_COLLECTIONS = Object.freeze(["groups", "aliases", "identifiers", "aliasIdentifierLinks", "auditEvents"]);
// The main view can render once these have delivered their first snapshot; auditEvents only feeds the history.
export const REQUIRED_COLLECTIONS = Object.freeze(["groups", "aliases", "identifiers", "aliasIdentifierLinks"]);

export function createWorkspaceSync({ subscribe, onChange, onError, collections = SYNCED_COLLECTIONS }) {
  let session = 0;
  let active = false;
  let unsubscribers = [];
  let data = new Map();
  let failed = new Set();
  let waiters = [];

  function settleWaiters(force = null) {
    waiters = waiters.filter((waiter) => {
      const done = force !== null ? true : waiter.predicate();
      if (!done) return true;
      clearTimeout(waiter.timer);
      waiter.resolve(force ?? true);
      return false;
    });
  }

  // Starts listening to every collection. Calling it again first stops the previous session,
  // so re-initialisation or a repeated sign-in never leaves duplicate listeners behind.
  function start() {
    stop();
    const current = ++session;
    active = true;
    for (const name of collections) {
      const isCurrent = () => current === session;
      Promise.resolve()
        .then(() => subscribe(name, (documents) => {
          if (!isCurrent()) return;
          data.set(name, documents);
          onChange(name, documents);
          settleWaiters();
        }, (error) => {
          if (!isCurrent()) return;
          failed.add(name);
          onError(name, error);
        }))
        .then((unsubscribe) => {
          // A subscription that finished after stop()/start() belongs to an old session: close it at once.
          if (isCurrent()) unsubscribers.push(unsubscribe);
          else unsubscribe();
        }, (error) => {
          if (!isCurrent()) return;
          failed.add(name);
          onError(name, error);
        });
    }
  }

  function stop() {
    session++;
    active = false;
    for (const unsubscribe of unsubscribers.splice(0)) {
      try { unsubscribe(); } catch (error) { console.error("Не вдалося відписатися від оновлень", error); }
    }
    data = new Map();
    failed = new Set();
    settleWaiters(false);
  }

  // Resolves true once predicate() holds after a snapshot, or false on timeout / stop().
  function waitFor(predicate, timeoutMs = 5000) {
    if (!active) return Promise.resolve(false);
    if (predicate()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const waiter = { predicate, resolve };
      waiter.timer = setTimeout(() => {
        waiters = waiters.filter((item) => item !== waiter);
        resolve(false);
      }, timeoutMs);
      waiters.push(waiter);
    });
  }

  return {
    start,
    stop,
    waitFor,
    isActive: () => active,
    hasReceived: (name) => data.has(name),
    // Received and the listener is still running (a failed listener no longer receives changes).
    isLive: (name) => active && data.has(name) && !failed.has(name),
    isReady: (names = REQUIRED_COLLECTIONS) => names.every((name) => data.has(name)),
    get: (name) => data.get(name) ?? [],
    activeSubscriptionCount: () => unsubscribers.length
  };
}
