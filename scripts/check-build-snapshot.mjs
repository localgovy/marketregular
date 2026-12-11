import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Files that must keep the one-read prerender. Deleting one of these sends the build back to a query per listing. */
const FILE_MARKS = [
  ["next.config.ts", /staticGenerationMaxConcurrency:\s*4/],
  ["src/app/markets/[slug]/page.tsx", /listingBuildSlugs\(/],
  ["src/app/vendors/[slug]/page.tsx", /if \(isProductionBuild\(\)\) return \[\];/],
  ["src/app/preview/home-1/page.tsx", /export const dynamic = "force-dynamic"/],
  ["src/lib/listing-claimed.ts", /readListingBuildClaim\(/],
  ["src/lib/data/product-search.ts", /requireBuildSnapshot\(\)/],
  ["src/lib/markets-floor-data.ts", /snap\.menus\(\)/],
];

/** Stall pages render on demand. These calls would prerender one page per stall again. */
const FILE_ABSENT = [
  ["src/app/vendors/[slug]/page.tsx", /listingBuildSlugs\(/],
  ["src/app/vendors/[slug]/page.tsx", /bakeVendorAtlasSlices\(/],
];

const CATALOG_MARKS = [
  ["getPublishedDirectory", "requireBuildSnapshot("],
  ["getListingContact", "readVendorBuildSlice("],
  ["getMarketBySlug", "readMarketBuildSlice("],
  ["getVendorBySlug", "readVendorBuildSlice("],
];

export function functionBody(source, name) {
  const marker = `function ${name}`;
  const start = source.indexOf(marker);
  if (start < 0) return "";
  const rest = source.slice(start + marker.length);
  const end = rest.search(/\n(?:export |function |const )/);
  return end < 0 ? rest : rest.slice(0, end);
}

export function buildSnapshotProblemsIn(read) {
  const problems = [];
  for (const [file, pattern] of FILE_MARKS) {
    const source = read(file);
    if (typeof source !== "string") {
      problems.push(`${file} is missing`);
      continue;
    }
    if (!pattern.test(source)) {
      problems.push(`${file} no longer keeps the one-read prerender`);
    }
  }
  for (const [file, pattern] of FILE_ABSENT) {
    const source = read(file);
    if (typeof source !== "string") {
      problems.push(`${file} is missing`);
      continue;
    }
    if (pattern.test(source)) {
      problems.push(`${file} prerenders one page per stall`);
    }
  }
  const catalog = read("src/lib/data/catalog.ts");
  if (typeof catalog !== "string") {
    problems.push("src/lib/data/catalog.ts is missing");
    return problems;
  }
  for (const [name, mark] of CATALOG_MARKS) {
    const body = functionBody(catalog, name);
    if (!body.includes(mark)) {
      problems.push(`${name} can prerender by querying Supabase once per listing`);
    }
  }
  return problems;
}

export function findBuildSnapshotProblems() {
  return buildSnapshotProblemsIn((file) => {
    try {
      return readFileSync(join(root, file), "utf8");
    } catch {
      return null;
    }
  });
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  const problems = findBuildSnapshotProblems();
  if (problems.length) {
    console.error(
      "The production build must keep the directory snapshot. Without it, each listing page queries Supabase on its own and the deploy takes several minutes.\n",
    );
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
}
