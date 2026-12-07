// Builds the Firebase configuration for the current page (dev / prod / local emulators).
// The pure part (createFirebaseSetup) is tested in Node; the module-level `firebaseSetup`
// reads the page location and the git-ignored API key file.
import {
  EMULATOR_ENVIRONMENT,
  EMULATOR_HOSTS,
  EMULATOR_PROJECT_ID,
  FIREBASE_PROJECTS,
  resolveEnvironmentName
} from "./firebase-projects.mjs";

export const API_KEY_FILE = "web/js/firebase-api-key.mjs";

// Firebase web API keys are Google API keys: "AIza" followed by 35 characters.
export function isValidApiKey(value) {
  return typeof value === "string" && /^AIza[0-9A-Za-z_-]{35}$/.test(value);
}

function failedSetup(environment, errorMessage) {
  return Object.freeze({ configured: false, environment, label: "", emulator: false, config: null, errorMessage });
}

// location: { hostname, search }; apiKeys: { dev?: string, prod?: string }
export function createFirebaseSetup({ location, apiKeys }) {
  const environment = resolveEnvironmentName(location ?? {});
  if (!environment) {
    return failedSetup(null, `Невідоме середовище: застосунок відкрито з адреси «${location?.hostname ?? ""}», для якої не налаштовано проєкт Firebase.`);
  }

  if (environment === EMULATOR_ENVIRONMENT) {
    return Object.freeze({
      configured: true,
      environment,
      label: "ЕМУЛЯТОР",
      emulator: true,
      emulatorHosts: EMULATOR_HOSTS,
      // The emulators accept any API key for a demo- project.
      config: Object.freeze({ apiKey: "demo-api-key", authDomain: `${EMULATOR_PROJECT_ID}.firebaseapp.com`, projectId: EMULATOR_PROJECT_ID, appId: "demo-app" }),
      errorMessage: ""
    });
  }

  const project = FIREBASE_PROJECTS[environment];
  const apiKey = typeof apiKeys?.[environment] === "string" ? apiKeys[environment].trim() : "";
  if (!apiKey) {
    return failedSetup(environment, `Не знайдено API-ключ для середовища «${environment}». Додайте його у файл ${API_KEY_FILE} (див. README).`);
  }
  if (!isValidApiKey(apiKey)) {
    return failedSetup(environment, `API-ключ для середовища «${environment}» у файлі ${API_KEY_FILE} має неправильний формат.`);
  }
  return Object.freeze({
    configured: true,
    environment,
    label: project.label,
    emulator: false,
    config: Object.freeze({ ...project.config, apiKey }),
    errorMessage: ""
  });
}

export function assertFirebaseConfigured(setup) {
  if (!setup?.configured) {
    const error = new Error(setup?.errorMessage || "Firebase не налаштовано.");
    error.code = "firebase/not-configured";
    throw error;
  }
}

// Dynamic import: a missing key file must not break module loading (the emulator mode needs no keys).
async function loadApiKeys() {
  try {
    const module = await import("./firebase-api-key.mjs");
    return module.API_KEYS ?? {};
  } catch {
    return {};
  }
}

export const firebaseSetup = globalThis.location
  ? createFirebaseSetup({ location: globalThis.location, apiKeys: await loadApiKeys() })
  : failedSetup(null, "Немає адреси сторінки.");
