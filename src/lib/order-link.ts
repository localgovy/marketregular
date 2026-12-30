import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

export function orderLinkKey() {
  return process.env.ORDER_LINK_KEY?.trim() || "";
}

export function signOrderLink(purchaseId: string, version: number, key = orderLinkKey()) {
  if (!key || key.length < 32) return null;
  return createHmac("sha256", key).update(`${purchaseId}.${version}`).digest("base64url");
}

export function orderLinkMatches(purchaseId: string, version: number, token: string, key = orderLinkKey()) {
  if (!TOKEN.test(token)) return false;
  const expected = signOrderLink(purchaseId, version, key);
  if (!expected) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function orderCookieName(purchaseId: string) {
  return `mr_order_${purchaseId}`;
}

export function pickupCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) code += alphabet[byte % alphabet.length];
  return code;
}
