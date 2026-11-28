/**
 * A market_vendors.stall value is sometimes a place ("J-25", "12") and
 * sometimes a schedule note ("Bi-weekly", "Weekend 1"). Only a place gets a
 * Booth or Stall label. Notes stay as stored.
 */

export type StallPlaceWord = "Booth" | "Stall";

export type StallPlace = {
  label: "Booth" | "Booths" | "Stall" | "Stalls";
  code: string;
};

/** Farmers' markets use Stall. A show, fair, or flea market uses Booth. */
export function stallPlaceWord(marketName: string): StallPlaceWord {
  const name = marketName.toLowerCase();
  if (/\bfarmers?\b/.test(name)) return "Stall";
  if (/\b(?:show|fair|flea)\b/.test(name) || name.includes("one of a kind")) return "Booth";
  return "Stall";
}

const PREFIXED = /^(booths?|stalls?)\b\s+(.+)$/i;

/**
 * Show grids (J-25, R-49 · First half), hall numbers (12, 19A, B10),
 * ranges (A 11-14, B114-116), and level notes (12 (Upper Level)).
 * Weekdays, months, and attendance words never match.
 */
const PLACE_CODE =
  /^(?:[A-Za-z]{1,3}-\d{1,4}(?:\s*[\u00b7·]\s*.+)?|\d{1,4}[A-Za-z]?(?:\s*\([^)]*\)|\s+(?:lower|upper)\b.*)?|[A-Za-z](?:\d{1,4}[A-Za-z]?)?(?:\/[A-Za-z]?\d{1,4}[A-Za-z]?)+|\d{1,4}\/\d{1,4}|[A-Za-z]\s+\d{1,4}(?:\s*-\s*\d{1,4})?(?:\s*,\s*\d{1,4})*|[A-Za-z]?\d{1,4}\s*-\s*\d{1,4}(?:\s*,\s*[A-Za-z]?\d{1,4}\s*-\s*\d{1,4})*|[A-Za-z]\d{1,4}[A-Za-z]?)$/i;

function storedLabel(raw: string): StallPlace["label"] {
  switch (raw.toLowerCase()) {
    case "booth":
      return "Booth";
    case "booths":
      return "Booths";
    case "stalls":
      return "Stalls";
    default:
      return "Stall";
  }
}

/** A labeled place, or null when the value is empty or not a booth or stall number. */
export function formatStallPlace(
  stall: string | null | undefined,
  word: StallPlaceWord,
): StallPlace | null {
  const trimmed = stall?.trim() ?? "";
  if (!trimmed) return null;
  const prefixed = PREFIXED.exec(trimmed);
  if (prefixed) {
    const code = prefixed[2].trim();
    if (!code) return null;
    return { label: storedLabel(prefixed[1]), code };
  }
  if (!PLACE_CODE.test(trimmed)) return null;
  return { label: word, code: trimmed };
}
