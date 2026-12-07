import assert from "node:assert/strict";
import { test } from "node:test";
import { dbPublicError, signUpPublicError } from "../src/lib/public-error.ts";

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
