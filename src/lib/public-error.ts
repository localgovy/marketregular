/** User-facing copies for auth/DB failures. Never return provider `error.message`. */

type AuthLike = { code?: string; message?: string; status?: number };
type DbLike = { code?: string; message?: string };

function authCode(error: AuthLike) {
  return (error.code ?? "").toLowerCase();
}

function authMessage(error: AuthLike) {
  return (error.message ?? "").toLowerCase();
}

export function isAuthRateLimited(error: AuthLike) {
  const code = authCode(error);
  return (
    error.status === 429 ||
    code === "over_request_rate_limit" ||
    code === "over_email_send_rate_limit" ||
    code === "too_many_requests"
  );
}

export function signInPublicError(error: AuthLike) {
  if (isAuthRateLimited(error)) return "Wait a bit, then try again.";
  const code = authCode(error);
  const message = authMessage(error);
  if (code === "weak_password" && leakedPassword(error)) return LEAKED_PASSWORD;
  if (code === "email_not_confirmed" || message.includes("email not confirmed")) {
    return "Could not sign in.";
  }
  if (code === "invalid_credentials" || message.includes("invalid login")) {
    return "Email or password is not right.";
  }
  return "Could not sign in.";
}

function leakedPassword(error: AuthLike) {
  const message = authMessage(error);
  return (
    message.includes("pwned") ||
    message.includes("leaked") ||
    message.includes("data breach") ||
    message.includes("known to be weak")
  );
}

const LEAKED_PASSWORD = "That password has appeared in a data breach. Pick a different one.";

export const SIGNUP_CONFIRM_MESSAGE = "Check your email to confirm your account.";

function isExistingAccountError(error: AuthLike) {
  const code = authCode(error);
  const message = authMessage(error);
  return (
    code === "email_exists" ||
    code === "user_already_exists" ||
    message.includes("already registered")
  );
}

/**
 * Confirmations are off, so an existing email gets no mail.
 * A matching password can finish the signup. A wrong one keeps the same reply.
 * A new account that still needs a confirmation link is not this case.
 */
export function signupShouldTryExistingPassword(input: {
  error?: AuthLike | null;
  hasSession: boolean;
  identityCount: number | null;
}) {
  if (input.hasSession) return false;
  if (input.error) {
    if (isAuthRateLimited(input.error)) return false;
    return isExistingAccountError(input.error);
  }
  return input.identityCount === 0;
}

export function signUpPublicError(error: AuthLike): { error: string | null; message?: string } {
  if (isAuthRateLimited(error)) return { error: "Wait a bit, then try again." };
  const code = authCode(error);
  const message = authMessage(error);
  if (code === "weak_password" && leakedPassword(error)) return { error: LEAKED_PASSWORD };
  if (isExistingAccountError(error)) {
    return { error: null, message: SIGNUP_CONFIRM_MESSAGE };
  }
  if (code === "weak_password") return { error: "Use at least 8 characters." };
  if (code === "validation_failed" && message.includes("email")) {
    return { error: "Add a working email." };
  }
  return { error: "Could not create that account." };
}

export function passwordUpdatePublicError(error: AuthLike) {
  if (isAuthRateLimited(error)) return "Wait a bit, then try again.";
  const code = authCode(error);
  if (code === "same_password") return "Pick a password you have not used here.";
  if (code === "weak_password" && leakedPassword(error)) return LEAKED_PASSWORD;
  if (code === "weak_password") return "Use at least 8 characters.";
  return "Could not update the password.";
}

export const LOGIN_ERROR_COPY = {
  oauth: "Sign-in was cancelled or did not finish. Try again.",
  session: "Could not finish signing in. Try again.",
  recovery: "That reset link is invalid or has expired. Request a new one below.",
} as const;

export type LoginErrorKey = keyof typeof LOGIN_ERROR_COPY;

export function isLoginErrorKey(value: string | undefined): value is LoginErrorKey {
  return value === "oauth" || value === "session" || value === "recovery";
}

export function loginQueryError(value: string | undefined) {
  return isLoginErrorKey(value) ? LOGIN_ERROR_COPY[value] : undefined;
}

export function dbPublicError(error: DbLike | null | undefined, fallback: string) {
  if (!error) return fallback;
  const message = error.message ?? "";
  if (error.code === "P0001") {
    if (message.includes("Daily review limit")) {
      return "Daily review limit reached. See you tomorrow.";
    }
    if (message.includes("This post was removed")) return "That review cannot be posted.";
    if (message.includes("Photo URL") || message.includes("Too many photos")) {
      return "Those photos could not be attached.";
    }
    if (message.includes("another request")) return "Wait a bit before sending another request.";
    if (message.includes("Wait a bit")) return "Wait a bit before sending another claim.";
    if (message.includes("listing is missing")) return "That listing is missing.";
    if (message.includes("Evidence is too long")) return "Keep the notes a bit shorter.";
    if (message.includes("handle is reserved") || message.includes("handle is taken")) {
      return "That handle is taken.";
    }
    if (message.includes("Save list is full")) return "Save list is full.";
    if (message.includes("Avatar URL") || message.includes("Logo URL")) {
      return "That image could not be saved.";
    }
    if (message.includes("Listing URL")) {
      return "That link could not be saved.";
    }
    const portalCopy: [string, string][] = [
      ["Add the organization name", "Add the organization name."],
      ["Keep the organization name shorter", "Keep the organization name shorter."],
      ["That request is already decided", "That request is already decided."],
      ["That request is missing", "That request is missing."],
      ["Someone else already runs this stall", "Someone else already runs this vendor."],
      ["Someone else already runs this market", "Someone else already runs this market."],
      ["Add a name", "Add a name."],
      ["Keep the about shorter", "Keep the about shorter."],
      ["That phone number is not allowed", "That phone number is not allowed."],
      ["That email is not allowed", "That email is not allowed."],
      ["That tag is not allowed", "That tag is not allowed."],
      ["Too many tags", "Too many tags."],
      ["Add an item name", "Add an item name."],
      ["Keep the description shorter", "Keep the description shorter."],
      ["That price is not allowed", "That price is not allowed."],
      ["Keep the season shorter", "Keep the season shorter."],
      ["Menu is full", "The menu is full."],
      ["A menu can have at most 5 sections", "A menu can have at most 5 sections."],
      ["Keep the section name shorter", "Keep the section name shorter."],
      ["Add a section name", "Add a section name."],
      ["Those sections are not allowed", "Those sections are not allowed."],
      ["That section is missing", "That section is missing."],
      ["That item is missing", "That item is missing."],
      ["This item changed", "This item changed. The price shown is the current one. Your other edits are still here."],
      ["That item is ambiguous", "Choose that item individually."],
      ["That import was already used", "That import was already used."],
      ["Keep the stall label shorter", "Keep the vendor label shorter."],
      ["Keep the vendor label shorter", "Keep the vendor label shorter."],
      ["Pick at least one day the market is open", "Pick at least one day the market is open."],
      ["Pick days the market is open", "Pick days the market is open."],
      ["That market has no hours yet", "That market has no hours yet."],
      ["That market is missing", "That market is missing."],
      ["Stall list is full", "The vendor list is full."],
      ["Vendor list is full", "The vendor list is full."],
      ["Keep the terms shorter", "Keep the terms shorter."],
      ["A sale needs a price and a handoff", "A sale needs a price of at least $1.00 and delivery, pickup, or preorder."],
      ["A sale needs a price of at least", "A sale needs a price of at least $1.00."],
      ["Add an address", "Add an address."],
      ["Add a city", "Add a city."],
      ["That province is not allowed", "That province is not allowed."],
      ["That postal code is not allowed", "That postal code is not allowed."],
      ["Keep the address shorter", "Keep the address shorter."],
      ["Keep the city shorter", "Keep the city shorter."],
      ["Keep the notes shorter", "Keep the notes shorter."],
      ["Those hours are not allowed", "Those hours are not allowed."],
      ["Open has to be before close", "Open has to be before close."],
      ["That season is not allowed", "That season is not allowed."],
      ["Those hours are already listed", "Those hours are already listed."],
      ["That claim is already decided", "That claim is already decided."],
      ["Hours list is full", "The hours list is full."],
      ["Those hours are missing", "Those hours are missing."],
      ["A stall is still set for that day", "Change the vendors on that day before removing these hours."],
      ["A vendor is still set for that day", "Change the vendors on that day before removing these hours."],
      ["That vendor is already listed", "That vendor is already listed. Add it from search."],
      ["This market cannot add more stalls", "This market cannot add more vendors."],
      ["That vendor is not yours to edit", "That vendor is not yours to edit."],
      ["Someone has asked to run this stall", "Someone has asked to run this vendor."],
      ["That stall is missing", "That vendor is missing."],
      ["That vendor is missing", "That vendor is missing."],
      ["That name needs letters or numbers", "That name needs letters or numbers."],
      ["That section is not allowed", "That section is not on this page."],
      ["Write an invitation", "Write an invitation."],
      ["Keep the invitation shorter", "Keep the invitation shorter."],
      ["That vendor is not taking invitations", "That vendor is not taking invitations."],
      ["There is no way to reach this vendor", "There is no way to reach this vendor."],
      ["That vendor is already at this market", "That vendor is already at this market."],
      ["You already invited this vendor", "You already invited this vendor."],
      ["That invitation is missing", "That invitation is missing."],
      ["That invitation is already decided", "That invitation is already decided."],
      ["Keep the invitation note shorter", "Keep the invitation note shorter."],
      ["That category is not allowed", "That category is not allowed."],
    ];
    for (const [needle, copy] of portalCopy) {
      if (message.includes(needle)) return copy;
    }
  }
  return fallback;
}
