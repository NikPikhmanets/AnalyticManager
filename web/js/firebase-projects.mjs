// Firebase projects of AnalyticManager (PROJECT_PROMPT.md §5.1).
// Everything here is public web-app configuration. API keys are kept separately in the
// git-ignored web/js/firebase-api-key.mjs (see firebase-api-key.example.mjs).
//
// The app picks the project by the page's host name. An unknown host is an error:
// the app never falls back to prod silently.

export const EMULATOR_ENVIRONMENT = "emulator";
// "demo-" project IDs never reach real Firebase services: the emulators accept them offline.
export const EMULATOR_PROJECT_ID = "demo-analyticmanager";
export const EMULATOR_HOSTS = Object.freeze({ auth: "http://127.0.0.1:9099", firestoreHost: "127.0.0.1", firestorePort: 8080 });
// Pages served from these hosts can opt into the local emulators with ?emulator in the URL.
export const LOCAL_HOSTS = Object.freeze(["localhost", "127.0.0.1"]);

export const FIREBASE_PROJECTS = Object.freeze({
  dev: Object.freeze({
    label: "DEV",
    hosts: Object.freeze(["analyticmanager-dev.web.app", "analyticmanager-dev.firebaseapp.com", ...LOCAL_HOSTS]),
    config: Object.freeze({
      authDomain: "analyticmanager-dev.firebaseapp.com",
      projectId: "analyticmanager-dev",
      storageBucket: "analyticmanager-dev.firebasestorage.app",
      messagingSenderId: "662561142792",
      appId: "1:662561142792:web:227f8d2b174d3a998bf9bd"
    })
  }),
  prod: Object.freeze({
    label: "",
    hosts: Object.freeze(["analyticmanager-2780d.web.app", "analyticmanager-2780d.firebaseapp.com"]),
    config: Object.freeze({
      authDomain: "analyticmanager-2780d.firebaseapp.com",
      projectId: "analyticmanager-2780d",
      storageBucket: "analyticmanager-2780d.firebasestorage.app",
      messagingSenderId: "614786958125",
      appId: "1:614786958125:web:e29348f0f79215b1a789a4"
    })
  })
});

// Returns "dev" | "prod" | "emulator", or null for an unknown host.
export function resolveEnvironmentName({ hostname, search = "" }) {
  const host = String(hostname ?? "").toLowerCase();
  if (LOCAL_HOSTS.includes(host) && new URLSearchParams(search).has("emulator")) return EMULATOR_ENVIRONMENT;
  for (const [name, project] of Object.entries(FIREBASE_PROJECTS)) {
    if (project.hosts.includes(host)) return name;
  }
  return null;
}
