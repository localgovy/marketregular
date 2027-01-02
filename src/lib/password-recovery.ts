import { createHmac, timingSafeEqual } from "node:crypto";

const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_AGE_MS = 10 * 60 * 1000;

export function passwordRecoveryKey() {
  const key = process.env.PASSWORD_RECOVERY_KEY?.trim() ?? "";
  return key.length >= 32 ? key : "";
}

export function signPasswordRecovery(userId: string, issuedAt: number, key = passwordRecoveryKey()) {
  if (!key || !USER_ID.test(userId) || !Number.isFinite(issuedAt)) return null;
  const mac = createHmac("sha256", key).update(`${userId}.${issuedAt}`).digest("base64url");
  return `${userId}.${issuedAt}.${mac}`;
}

export function passwordRecoveryMatches(cookie: string | undefined, userId: string, now = Date.now()) {
  const key = passwordRecoveryKey();
  if (!cookie || !key || !USER_ID.test(userId)) return false;
  const parts = cookie.split(".");
  if (parts.length !== 3) return false;
  const [cookieUser, issuedRaw, mac] = parts;
  if (!cookieUser || !issuedRaw || !mac || cookieUser.toLowerCase() !== userId.toLowerCase()) return false;
  const issuedAt = Number(issuedRaw);
  if (!Number.isFinite(issuedAt) || issuedAt > now || now - issuedAt > MAX_AGE_MS) return false;
  const expected = signPasswordRecovery(cookieUser, issuedAt, key);
  if (!expected) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(cookie);
  return left.length === right.length && timingSafeEqual(left, right);
}
