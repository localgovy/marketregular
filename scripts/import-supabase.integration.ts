/**
 * Opt-in check for a disposable local Supabase. Refuses any non-local URL.
 * A skipped run is not evidence. When OWNER_IMPORT_SUPABASE_TEST=1 this exits 1
 * unless the schema check actually succeeds.
 *
 * Run: OWNER_IMPORT_SUPABASE_TEST=1 SUPABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node --experimental-strip-types scripts/import-supabase.integration.ts
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const url = process.env.SUPABASE_URL ?? "";
const enabled = process.env.OWNER_IMPORT_SUPABASE_TEST === "1";

if (!enabled) {
  console.log("Skipped disposable Supabase import check. Set OWNER_IMPORT_SUPABASE_TEST=1 to run it. A skip is not a pass.");
  process.exit(0);
}

let host = "";
try {
  host = new URL(url).hostname;
} catch {
  host = "";
}
if (host !== "127.0.0.1" && host !== "localhost") {
  console.error("Refusing to run the import check against a non-local database.");
  process.exit(1);
}

const script = join(dirname(fileURLToPath(import.meta.url)), "check-import-schema.sql");
const result = spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-f", script], { encoding: "utf8" });
if (result.error || result.status !== 0) {
  console.error(result.stderr || result.stdout || result.error?.message || "The disposable import check did not run.");
  process.exit(1);
}

console.log("Disposable import schema check passed.");
