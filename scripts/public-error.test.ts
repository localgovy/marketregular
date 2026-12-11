import assert from "node:assert/strict";
import { test } from "node:test";
import { dbPublicError, signUpPublicError, signupShouldTryExistingPassword } from "../src/lib/public-error.ts";

test("market roster errors use vendor wording", () => {
  assert.equal(
    dbPublicError({ code: "P0001", message: "A stall is still set for that day" }, "fallback"),
    "Change the vendors on that day before removing these hours.",
  );
  assert.equal(
    dbPublicError({ code: "P0001", message: "Stall list is full" }, "fallback"),
    "The vendor list is full.",
  );
  assert.equal(
    dbPublicError({ code: "P0001", message: "Keep the stall label shorter" }, "fallback"),
    "Keep the vendor label shorter.",
  );
  assert.equal(
    dbPublicError({ code: "P0001", message: "That stall is missing" }, "fallback"),
    "That vendor is missing.",
  );
});

test("section cap errors keep their copy", () => {
  assert.equal(
    dbPublicError({ code: "P0001", message: "A menu can have at most 5 sections" }, "fallback"),
    "A menu can have at most 5 sections.",
  );
});

test("an existing email gets the same reply as a new signup", () => {
  const message = "Check your email to confirm your account.";
  assert.deepEqual(signUpPublicError({ code: "user_already_exists" }), {
    error: null,
    message,
  });
  assert.deepEqual(signUpPublicError({ message: "User already registered" }), {
    error: null,
    message,
  });
  assert.deepEqual(signUpPublicError({ code: "email_exists" }), {
    error: null,
    message,
  });
});

test("only an existing account without a session continues as a sign-in", () => {
  assert.equal(
    signupShouldTryExistingPassword({
      error: { code: "user_already_exists" },
      hasSession: false,
      identityCount: null,
    }),
    true,
  );
  assert.equal(
    signupShouldTryExistingPassword({
      error: { code: "email_exists" },
      hasSession: false,
      identityCount: 0,
    }),
    true,
  );
  assert.equal(
    signupShouldTryExistingPassword({
      error: { message: "User already registered" },
      hasSession: false,
      identityCount: null,
    }),
    true,
  );
  assert.equal(
    signupShouldTryExistingPassword({ error: null, hasSession: false, identityCount: 0 }),
    true,
  );
  assert.equal(
    signupShouldTryExistingPassword({ error: null, hasSession: false, identityCount: 1 }),
    false,
  );
  assert.equal(
    signupShouldTryExistingPassword({ error: null, hasSession: true, identityCount: 1 }),
    false,
  );
  assert.equal(
    signupShouldTryExistingPassword({
      error: { code: "user_already_exists" },
      hasSession: true,
      identityCount: 1,
    }),
    false,
  );
  assert.equal(
    signupShouldTryExistingPassword({
      error: { code: "weak_password" },
      hasSession: false,
      identityCount: null,
    }),
    false,
  );
  assert.equal(
    signupShouldTryExistingPassword({
      error: { status: 429, code: "over_request_rate_limit" },
      hasSession: false,
      identityCount: null,
    }),
    false,
  );
});
