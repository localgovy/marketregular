import { createHash } from "node:crypto";
import type { MenuIdentity } from "@/lib/imports/prices";

/** Shared with import_private.menu_revision. A concurrency token, not a secret. */
export function menuRevision(row: MenuIdentity) {
  const canonical = [
    row.id.toLowerCase(),
    row.name,
    row.priceCents == null ? "" : String(row.priceCents),
    row.forSale ? "1" : "0",
    row.containsAlcohol ? "1" : "0",
    row.productCategory ?? "",
  ].join("\n");
  return createHash("md5").update(canonical, "utf8").digest("hex");
}

export function priceDigest(
  items: readonly { id: string; revision: string; priceCents: number; confirmExtreme?: boolean }[],
) {
  const canonical = [...items]
    .map((item) => `${item.id.toLowerCase()}\n${item.revision}\n${item.priceCents}\n${item.confirmExtreme ? "1" : "0"}`)
    .sort()
    .join("\n");
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
