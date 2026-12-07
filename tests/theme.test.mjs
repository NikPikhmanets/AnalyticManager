import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_THEME, THEME_STORAGE_KEY, applyTheme, normalizeTheme, readTheme, saveTheme } from "../web/js/theme.mjs";

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), data };
};
const brokenStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };

test("system is the default; unknown values fall back to it", () => {
  assert.equal(DEFAULT_THEME, "system");
  assert.equal(normalizeTheme("dark"), "dark");
  assert.equal(normalizeTheme("blue"), "system");
  assert.equal(readTheme(memoryStorage()), "system");
  assert.equal(readTheme(undefined), "system");
});

test("the choice is saved and read back", () => {
  const storage = memoryStorage();
  assert.equal(saveTheme(storage, "light"), true);
  assert.equal(storage.data.get(THEME_STORAGE_KEY), "light");
  assert.equal(readTheme(storage), "light");
});

test("unavailable storage does not break the theme", () => {
  assert.equal(readTheme(brokenStorage), "system");
  assert.equal(saveTheme(brokenStorage, "dark"), false);
});

test("light/dark set data-theme, system removes it", () => {
  const root = { dataset: {} };
  assert.equal(applyTheme(root, "dark"), "dark");
  assert.equal(root.dataset.theme, "dark");
  applyTheme(root, "system");
  assert.equal("theme" in root.dataset, false);
});
