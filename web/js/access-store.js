// Reads config/access once per sign-in. Roles change rarely; a reload picks up changes.
import { getFirebaseServices } from "./firebase.js";

export async function loadAccessDocument() {
  const { db, firestoreSdk } = await getFirebaseServices();
  const snapshot = await firestoreSdk.getDoc(firestoreSdk.doc(db, "config", "access"));
  return snapshot.exists() ? snapshot.data() : null;
}
