/** The stall note on a vendor page: a bare number reads as “Vendor 12”; anything else is left as written. */
export function formatStallNote(stall: string | null | undefined): string | null {
  const trimmed = stall?.trim();
  if (!trimmed) return null;
  if (/^stall\b/i.test(trimmed)) return trimmed.replace(/^stall\b/i, "Vendor");
  if (/^[A-Za-z]?\d+[A-Za-z]?$/.test(trimmed)) return `Vendor ${trimmed}`;
  return trimmed;
}
