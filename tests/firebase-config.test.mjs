import test from "node:test";
import assert from "node:assert/strict";
import { assertFirebaseConfigured, createFirebaseSetup, isValidApiKey } from "../web/js/firebase-config.mjs";
import { EMULATOR_PROJECT_ID, FIREBASE_PROJECTS, resolveEnvironmentName } from "../web/js/firebase-projects.mjs";

const DEV_KEY = `AIza${"d".repeat(35)}`;
const PROD_KEY = `AIza${"p".repeat(35)}`;
const keys = { dev: DEV_KEY, prod: PROD_KEY };
const at = (hostname, search = "") => ({ hostname, search });

test("hosts map to their own project", () => {
  assert.equal(resolveEnvironmentName(at("analyticmanager-dev.web.app")), "dev");
  assert.equal(resolveEnvironmentName(at("analyticmanager-dev.firebaseapp.com")), "dev");
  assert.equal(resolveEnvironmentName(at("analyticmanager-2780d.web.app")), "prod");
  assert.equal(resolveEnvironmentName(at("analyticmanager-2780d.firebaseapp.com")), "prod");
  assert.equal(resolveEnvironmentName(at("localhost")), "dev");
  assert.equal(resolveEnvironmentName(at("127.0.0.1")), "dev");
});

test("an unknown host is not mapped to any project, prod included", () => {
  assert.equal(resolveEnvironmentName(at("example.com")), null);
  assert.equal(resolveEnvironmentName(at("")), null);
  const setup = createFirebaseSetup({ location: at("evil.example"), apiKeys: keys });
  assert.equal(setup.configured, false);
  assert.match(setup.errorMessage, /Невідоме середовище/);
});

test("?emulator switches to the emulators only on local hosts", () => {
  assert.equal(resolveEnvironmentName(at("localhost", "?emulator")), "emulator");
  assert.equal(resolveEnvironmentName(at("127.0.0.1", "?emulator=1")), "emulator");
  assert.equal(resolveEnvironmentName(at("analyticmanager-2780d.web.app", "?emulator")), "prod");
  const setup = createFirebaseSetup({ location: at("localhost", "?emulator"), apiKeys: {} });
  assert.equal(setup.configured, true);
  assert.equal(setup.emulator, true);
  assert.equal(setup.config.projectId, EMULATOR_PROJECT_ID);
});

test("each project gets its own key and public config", () => {
  const dev = createFirebaseSetup({ location: at("localhost"), apiKeys: keys });
  assert.equal(dev.configured, true);
  assert.equal(dev.config.apiKey, DEV_KEY);
  assert.equal(dev.config.projectId, FIREBASE_PROJECTS.dev.config.projectId);
  assert.equal(dev.label, "DEV");
  const prod = createFirebaseSetup({ location: at("analyticmanager-2780d.web.app"), apiKeys: keys });
  assert.equal(prod.config.apiKey, PROD_KEY);
  assert.equal(prod.config.projectId, FIREBASE_PROJECTS.prod.config.projectId);
  assert.equal(prod.label, "");
});

test("a missing or malformed key is a configuration error naming the environment", () => {
  const missing = createFirebaseSetup({ location: at("analyticmanager-2780d.web.app"), apiKeys: { dev: DEV_KEY } });
  assert.equal(missing.configured, false);
  assert.match(missing.errorMessage, /«prod».*firebase-api-key\.mjs/);
  const malformed = createFirebaseSetup({ location: at("localhost"), apiKeys: { dev: "not-a-key" } });
  assert.equal(malformed.configured, false);
  assert.match(malformed.errorMessage, /неправильний формат/);
  assert.equal(createFirebaseSetup({ location: at("localhost"), apiKeys: undefined }).configured, false);
});

test("API key format check", () => {
  assert.equal(isValidApiKey(DEV_KEY), true);
  assert.equal(isValidApiKey(`AIza${"x".repeat(34)}`), false);
  assert.equal(isValidApiKey(""), false);
  assert.equal(isValidApiKey(undefined), false);
});

test("the configuration guard throws the setup's own message", () => {
  const setup = createFirebaseSetup({ location: at("example.com"), apiKeys: keys });
  assert.throws(() => assertFirebaseConfigured(setup), (error) => error.code === "firebase/not-configured" && /Невідоме середовище/.test(error.message));
  assert.doesNotThrow(() => assertFirebaseConfigured(createFirebaseSetup({ location: at("localhost"), apiKeys: keys })));
});
