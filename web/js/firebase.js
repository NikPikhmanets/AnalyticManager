// The only place that loads the Firebase Web SDK. The version is pinned here.
// Services are created lazily on first use, so modules that import auth.js stay testable in Node.
import { assertFirebaseConfigured, firebaseSetup } from "./firebase-config.mjs";

export const FIREBASE_SDK_VERSION = "13.4.0";
const SDK_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

let servicesPromise = null;

async function initialize() {
  assertFirebaseConfigured(firebaseSetup);
  const [appSdk, authSdk, firestoreSdk] = await Promise.all([
    import(`${SDK_BASE}/firebase-app.js`),
    import(`${SDK_BASE}/firebase-auth.js`),
    import(`${SDK_BASE}/firebase-firestore.js`)
  ]);

  const app = appSdk.initializeApp(firebaseSetup.config);
  const auth = authSdk.getAuth(app);
  const db = firestoreSdk.initializeFirestore(app, {
    localCache: firestoreSdk.persistentLocalCache({ tabManager: firestoreSdk.persistentMultipleTabManager() })
  });

  if (firebaseSetup.emulator) {
    const hosts = firebaseSetup.emulatorHosts;
    authSdk.connectAuthEmulator(auth, hosts.auth, { disableWarnings: true });
    firestoreSdk.connectFirestoreEmulator(db, hosts.firestoreHost, hosts.firestorePort);
  }

  return { app, auth, db, authSdk, firestoreSdk };
}

export function getFirebaseServices() {
  servicesPromise ??= initialize();
  return servicesPromise;
}
