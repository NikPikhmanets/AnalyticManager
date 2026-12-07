import test from "node:test";
import assert from "node:assert/strict";
import { getOperationErrorMessage, getSyncErrorMessage } from "../web/js/operation-errors.mjs";

test("validation and configuration errors keep their own text", () => {
  assert.equal(getOperationErrorMessage({ code: "data/invalid-ids", message: "ID має містити лише цифри." }, "x"), "ID має містити лише цифри.");
  assert.equal(getOperationErrorMessage({ code: "firebase/not-configured", message: "Невідоме середовище" }, "x"), "Невідоме середовище");
});

test("Firebase error codes get understandable messages", () => {
  const cases = {
    "permission-denied": /Доступ заборонено/,
    "unauthenticated": /Увійдіть знову/,
    "unavailable": /інтернет/,
    "network-request-failed": /інтернет/,
    "deadline-exceeded": /не відповів вчасно/,
    "aborted": /інший користувач/,
    "resource-exhausted": /ліміт/
  };
  for (const [code, pattern] of Object.entries(cases)) {
    assert.match(getOperationErrorMessage({ code }, "перевірити доступ"), pattern, code);
  }
});

test("unknown errors name the action that failed", () => {
  assert.equal(
    getOperationErrorMessage(new Error("boom"), "перевірити доступ"),
    "Не вдалося виконати дію «перевірити доступ». Перевірте з’єднання та повторіть спробу."
  );
  assert.match(getOperationErrorMessage(undefined, "зберегти"), /«зберегти»/);
});

test("live update (onSnapshot) errors get understandable messages", () => {
  assert.match(getSyncErrorMessage({ code: "permission-denied" }), /Немає доступу до даних/);
  assert.match(getSyncErrorMessage({ code: "unauthenticated" }), /Увійдіть знову/);
  for (const code of ["unavailable", "network-request-failed", "deadline-exceeded"]) {
    assert.match(getSyncErrorMessage({ code }), /Втрачено з’єднання.*останні отримані дані/, code);
  }
  assert.match(getSyncErrorMessage(new Error("x")), /Не вдалося отримати оновлення даних/);
  assert.equal(getSyncErrorMessage({ code: "firebase/not-configured", message: "M" }), "M");
});
