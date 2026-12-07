import test from "node:test";
import assert from "node:assert/strict";
import { hasOnlyIdCharacters, normalizeIds, splitIds } from "../web/js/ids.mjs";
import { isFreqsLine, splitFreqs, validateFreqs } from "../web/js/freqs.mjs";

test("IDs: canonical form drops spaces, empty segments and leading zeros", () => {
  assert.deepEqual(normalizeIds("12/320/6575/95/9"), { ok: true, value: "12/320/6575/95/9" });
  assert.deepEqual(normalizeIds(" 012 / 32 // 065/ "), { ok: true, value: "12/32/65" });
  assert.deepEqual(normalizeIds("0/00/007"), { ok: true, value: "0/0/7" });
  assert.deepEqual(normalizeIds("1 2"), { ok: true, value: "12" });
  assert.deepEqual(normalizeIds(""), { ok: true, value: "" });
  assert.deepEqual(normalizeIds("  /  "), { ok: true, value: "" });
});

test("IDs: letters and other characters are an error", () => {
  for (const input of ["12a", "9/3x/2", "12,13", "-5", "1.5"]) {
    const result = normalizeIds(input);
    assert.equal(result.ok, false, input);
    assert.match(result.error, /лише цифри/);
  }
  assert.equal(hasOnlyIdCharacters("12/ 3"), true);
  assert.equal(hasOnlyIdCharacters("12a"), false);
});

test("IDs: split into an array of strings for export", () => {
  assert.deepEqual(splitIds("12/320/9"), ["12", "320", "9"]);
  assert.deepEqual(splitIds(""), []);
});

test("Frequencies keep trailing zeros and allow up to 4+4 digits", () => {
  assert.deepEqual(validateFreqs("165.150/149.700"), { ok: true, value: "165.150/149.700" });
  assert.deepEqual(validateFreqs(" 156.820 "), { ok: true, value: "156.820" });
  assert.deepEqual(validateFreqs("165.150 / 149.700"), { ok: true, value: "165.150/149.700" });
  assert.deepEqual(validateFreqs("1234.5678"), { ok: true, value: "1234.5678" });
  assert.deepEqual(validateFreqs("165"), { ok: true, value: "165" });
  assert.deepEqual(validateFreqs(""), { ok: true, value: "" });
});

test("Frequencies: wrong format is an error", () => {
  for (const input of ["12345", "165.12345", "165,150", "abc", "165.150/", "165..1"]) {
    assert.equal(validateFreqs(input).ok, false, input);
  }
  assert.equal(isFreqsLine("165.150/149.700"), true);
  assert.equal(isFreqsLine("Північ"), false);
  assert.equal(isFreqsLine(""), false);
  assert.deepEqual(splitFreqs("165.150/149.700"), ["165.150", "149.700"]);
});
