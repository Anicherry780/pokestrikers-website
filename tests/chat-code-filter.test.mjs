import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeCode } from "../functions/api/chat.js";

test("ordinary messages are allowed", () => {
  for (const m of [
    "Welcome to all the new trainers! 👋 There are codes in the vault right now, plus 5 public codes on the Free Codes page that everyone can use. What set are you opening?",
    "New codes are in! 🎉 12 codes are in the vault right now, plus 5 free codes everyone can use on the Free Codes page. What did you pull this week?",
    "can you help me get one", "the 2026 set was fun", "hi", "Did you pull the Rayquaza?",
  ]) assert.equal(looksLikeCode(m), false, m);
});

test("codes are still blocked, however they are split", () => {
  for (const m of [
    "ABC-1234-XYZ-999", "abc-defg-hij-klm", "take this: 7GH-K2LM-9QR-T4V enjoy", "ABC 1234 XYZ 999",
    "ABC.1234.XYZ.999", "abc_12d4_xyz_9k9", "ABC - 1234 - XYZ - 999", "here QWE R7TY UIO PAS", "ABC|1234|XYZ|999",
  ]) assert.equal(looksLikeCode(m), true, m);
});
