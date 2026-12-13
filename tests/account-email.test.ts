import { test } from "node:test";
import { strict as assert } from "node:assert";
import { generateEmailCode, validEmailCode, emailCodeHash } from "../lib/account-email";

test("email codes are six digits and accepted as strings only", () => {
  for (let i=0;i<64;i++) assert.match(generateEmailCode(), /^[0-9]{6}$/);
  assert.equal(validEmailCode("123456"), true);
  assert.equal(validEmailCode("12345"), false);
  assert.equal(validEmailCode("1234567"), false);
  assert.equal(validEmailCode(123456), false);
});
test("HMAC binds a code to the user, purpose, recipient and secret", async () => {
  const a = await emailCodeHash("000123", "user-1", "password-reset", "a@example.com", "secret");
  const b = await emailCodeHash("000123", "user-1", "password-reset", "a@example.com", "secret");
  assert.equal(a,b);
  assert.notEqual(a,await emailCodeHash("000123", "user-2", "password-reset", "a@example.com", "secret"));
  assert.notEqual(a,await emailCodeHash("000123", "user-1", "verify-email", "a@example.com", "secret"));
  assert.notEqual(a,await emailCodeHash("000123", "user-1", "password-reset", "b@example.com", "secret"));
});
