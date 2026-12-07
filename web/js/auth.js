import { loginToServiceEmail } from "./login.mjs";

// firebase.js is imported lazily: invalid logins are rejected without loading the SDK.
const loadFirebase = () => import("./firebase.js").then((module) => module.getFirebaseServices());

export async function observeAuth(onUser, onError) {
  try {
    const { auth, authSdk } = await loadFirebase();
    return authSdk.onAuthStateChanged(auth, onUser, onError);
  } catch (error) {
    onError(error);
    return () => {};
  }
}

// Accepts a login (not an email). Invalid logins are rejected before any Firebase request.
export async function signIn(login, password) {
  const email = loginToServiceEmail(login);
  const { auth, authSdk } = await loadFirebase();
  return authSdk.signInWithEmailAndPassword(auth, email, password);
}

export async function logOut() {
  const { auth, authSdk } = await loadFirebase();
  return authSdk.signOut(auth);
}
