// Ties the signed-in Firebase user to the workspace listeners and the local (in-memory/DOM) state.
// Independent of Firebase and the DOM so the whole sign-in / sign-out flow can be tested in Node.
//   sync            — createWorkspaceSync() instance (start/stop/isActive)
//   onStart()       — prepares the view for loading (status message etc.)
//   clearLocalState — removes every trace of the previous user's data and UI state
export function createAuthSession({ sync, onStart = () => {}, clearLocalState }) {
  let uid = null;
  // Changes whenever a signed-in session ends or a new one begins. Async work captures it before
  // awaiting and drops its result if the session changed meanwhile (see isCurrent).
  let generation = 0;

  function begin(nextUid) {
    uid = nextUid;
    generation++;
    onStart();
    sync.start();
  }

  // Idempotent: Firebase reports sign-out after logout() has already ended the session.
  function end() {
    uid = null;
    generation++;
    sync.stop();
    clearLocalState();
  }

  return {
    currentUid: () => uid,
    generation: () => generation,
    isCurrent: (captured) => captured === generation && uid !== null,

    // Call from onAuthStateChanged.
    userChanged(user) {
      if (!user) {
        end();
        return "signed-out";
      }
      if (uid === user.uid && sync.isActive()) return "unchanged";
      // A different account replaced the current one without a sign-out in between:
      // clear the previous user's state before loading the next user's data.
      if (uid !== null && uid !== user.uid) end();
      begin(user.uid);
      return "started";
    },

    // Closes the listeners before signing out. If sign-out fails the user is still signed in:
    // listeners are resumed and the local state (data, search, selection, dialogs) is kept.
    async logout(signOut) {
      const signedInUid = uid;
      sync.stop();
      try {
        await signOut();
      } catch (error) {
        if (signedInUid !== null && uid === signedInUid) {
          onStart();
          sync.start();
        }
        throw error;
      }
      end();
    }
  };
}
