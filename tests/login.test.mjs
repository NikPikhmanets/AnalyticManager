import test from "node:test";
import assert from "node:assert/strict";
import {
  LOGIN_DOMAIN,
  displayLogin,
  loginToServiceEmail,
  normalizeLogin,
  validateLogin
} from "../web/js/login.mjs";
import { signIn } from "../web/js/auth.js";

const rejectsLogin = (value, pattern) => assert.throws(
  () => validateLogin(value),
  (error) => error.code === "auth/invalid-login" && pattern.test(error.message),
  `expected "${value}" to be rejected`
);

test("service address follows login@analyticmanager.local", () => {
  assert.equal(LOGIN_DOMAIN, "analyticmanager.local");
  assert.equal(loginToServiceEmail("moderator01"), "moderator01@analyticmanager.local");
});

test("logins are case-insensitive and trimmed", () => {
  assert.equal(normalizeLogin("  Moderator01 "), "moderator01");
  assert.equal(loginToServiceEmail("MODERATOR01"), loginToServiceEmail("moderator01"));
});

test("allows Latin letters, digits, dot, hyphen and underscore", () => {
  for (const login of ["moderator01", "a", "ivan.petrenko", "team-lead", "user_2", "A.b-C_9"]) {
    assert.equal(validateLogin(login), login.toLowerCase());
  }
});

test("rejects an empty login", () => {
  rejectsLogin("", /Введіть логін/);
  rejectsLogin("   ", /Введіть логін/);
  rejectsLogin(undefined, /Введіть логін/);
});

test("rejects an email address instead of a login", () => {
  rejectsLogin("moderator01@analyticmanager.local", /без «@»/);
  rejectsLogin("analytic@gmail.com", /без «@»/);
});

test("rejects characters outside the allowed set", () => {
  for (const login of ["модератор", "user name", "user+1", "user!", "üser", "user/1"]) {
    rejectsLogin(login, /латинські літери, цифри, крапку, дефіс і підкреслення/);
  }
});

test("rejects dot placement that is not a valid address part", () => {
  for (const login of [".user", "user.", "us..er"]) rejectsLogin(login, /крапкою/);
});

test("rejects logins longer than 64 characters", () => {
  assert.equal(validateLogin("a".repeat(64)), "a".repeat(64));
  rejectsLogin("a".repeat(65), /не більше 64/);
});

test("displays the login part of a service address and other addresses unchanged", () => {
  assert.equal(displayLogin("moderator01@analyticmanager.local"), "moderator01");
  assert.equal(displayLogin("Moderator01@AnalyticManager.Local"), "Moderator01");
  assert.equal(displayLogin("analytic@gmail.com"), "analytic@gmail.com");
  assert.equal(displayLogin(undefined), "");
});

test("signIn rejects an invalid login before contacting Firebase", async () => {
  await assert.rejects(signIn("analytic@gmail.com", "secret"), (error) => error.code === "auth/invalid-login");
  await assert.rejects(signIn("", "secret"), (error) => error.code === "auth/invalid-login");
});
