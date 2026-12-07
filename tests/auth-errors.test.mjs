import test from "node:test";
import assert from "node:assert/strict";
import { getAuthErrorMessage } from "../web/js/auth-errors.mjs";

test("maps invalid credentials to a user-safe message", () => {
  assert.equal(
    getAuthErrorMessage({ code: "auth/invalid-credential" }),
    "Неправильний логін або пароль."
  );
});

test("a login that is not an email address gets the same credentials message", () => {
  for (const code of ["auth/invalid-email", "auth/user-not-found", "auth/wrong-password"]) {
    assert.equal(getAuthErrorMessage({ code }), "Неправильний логін або пароль.");
  }
});

test("login format errors show their own explanation", () => {
  const error = Object.assign(new Error("Введіть логін."), { code: "auth/invalid-login" });
  assert.equal(getAuthErrorMessage(error), "Введіть логін.");
});

test("asks for a password when it is missing", () => {
  assert.equal(getAuthErrorMessage({ code: "auth/missing-password" }), "Введіть пароль.");
});

test("maps Firebase connectivity errors", () => {
  assert.match(getAuthErrorMessage({ code: "auth/network-request-failed" }), /інтернет/);
});

test("uses a caller-provided fallback for unknown auth errors", () => {
  assert.equal(
    getAuthErrorMessage({ code: "auth/unexpected" }, "Не вдалося перевірити стан входу."),
    "Не вдалося перевірити стан входу."
  );
});

test("uses the login fallback when an error has no Firebase code", () => {
  assert.match(getAuthErrorMessage(new Error("unexpected")), /Не вдалося увійти/);
});
