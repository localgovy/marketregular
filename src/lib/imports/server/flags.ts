import "server-only";

function cohortHas(listingId: string) {
  const raw = process.env.OWNER_IMPORT_COHORT ?? "";
  return raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(listingId.toLowerCase());
}

/** The preview flag alone. Listing pages still check the cohort. */
export function importPreviewFlagOn() {
  return process.env.OWNER_IMPORT_PREVIEW === "1";
}

/** Off unless the server flag and the listing cohort both allow it. */
export function importPreviewEnabled(listingId: string) {
  return importPreviewFlagOn() && cohortHas(listingId);
}

export function importPriceWritesEnabled(listingId: string) {
  return importPreviewEnabled(listingId) && process.env.OWNER_IMPORT_PRICE_WRITES === "1";
}

export function importProofKey() {
  const key = process.env.OWNER_IMPORT_PROOF_KEY?.trim() ?? "";
  return key.length >= 32 ? key : null;
}
