import { createHmac, timingSafeEqual } from "node:crypto";
import { priceDigest } from "@/lib/imports/server/hashes";

export const PROOF_VERSION = "owner-import-prices-v1" as const;
export const PROOF_TTL_MS = 10 * 60 * 1000;

export type ProofClaims = {
  version: typeof PROOF_VERSION;
  actorId: string;
  vendorId: string;
  requestKey: string;
  digest: string;
  expiresAt: number;
};

function canonical(claims: ProofClaims) {
  return [
    claims.version,
    claims.actorId.toLowerCase(),
    claims.vendorId.toLowerCase(),
    claims.requestKey,
    claims.digest,
    String(claims.expiresAt),
  ].join("\n");
}

export function signImportProof(
  input: {
    actorId: string;
    vendorId: string;
    requestKey: string;
    items: readonly { id: string; revision: string; priceCents: number; confirmExtreme?: boolean }[];
    now?: number;
  },
  key: string,
) {
  const claims: ProofClaims = {
    version: PROOF_VERSION,
    actorId: input.actorId.toLowerCase(),
    vendorId: input.vendorId.toLowerCase(),
    requestKey: input.requestKey,
    digest: priceDigest(input.items),
    expiresAt: (input.now ?? Date.now()) + PROOF_TTL_MS,
  };
  const signature = createHmac("sha256", key).update(canonical(claims)).digest("base64url");
  return { ...claims, signature };
}

export function verifyImportProof(
  proof: ProofClaims & { signature: string },
  key: string,
  now = Date.now(),
) {
  if (proof.version !== PROOF_VERSION || !Number.isInteger(proof.expiresAt) || proof.expiresAt <= now) return false;
  const expected = createHmac("sha256", key).update(canonical(proof)).digest("base64url");
  const left = Buffer.from(proof.signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** The signed preview has to match this actor, vendor, key, and the exact prices. */
export function commitProofAccepts(
  proof: ProofClaims & { signature: string },
  input: {
    actorId: string;
    vendorId: string;
    requestKey: string;
    items: readonly { id: string; revision: string; priceCents: number; confirmExtreme?: boolean }[];
  },
  key: string,
  now = Date.now(),
) {
  if (proof.actorId.toLowerCase() !== input.actorId.toLowerCase()) return false;
  if (proof.vendorId.toLowerCase() !== input.vendorId.toLowerCase()) return false;
  if (proof.requestKey !== input.requestKey) return false;
  if (proof.digest !== priceDigest(input.items)) return false;
  return verifyImportProof(proof, key, now);
}
