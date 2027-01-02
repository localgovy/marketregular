import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const MIGRATIONS = join(ROOT, "supabase/migrations");
const SRC = join(ROOT, "src");

const USER_FACTORIES = [
  "createAuthedServerClient",
  "createServerSupabaseClient",
  "createBrowserSupabaseClient",
  "requireWritableUser",
  "requireOnboardedUser",
];
const SERVICE_FACTORIES = [
  "createServiceClient",
  "requirePublicDb",
  "publicDb",
  "requireAdmin",
];

function migrationFiles() {
  return readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

function extractAllowlist(definition) {
  const block = definition.match(/rpc\s+in\s*\(([\s\S]*?)\)\s*then/i);
  if (!block) return [];
  return [...block[1].matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]);
}

function sqlString(literal) {
  return literal.replace(/''/g, "'");
}

/** Rebuild the authenticated RPC allowlist from migration files, in filename order. */
export function allowlistFromMigrations() {
  let definition = "";
  for (const name of migrationFiles()) {
    const sql = readFileSync(join(MIGRATIONS, name), "utf8");
    const created = sql.match(
      /create or replace function public\.reject_postgis_data_api\(\)[\s\S]*?\$fn\$;/,
    );
    if (created) definition = created[0];
    if (!sql.includes("reject_postgis_data_api") || !sql.includes("replace(current_definition")) {
      continue;
    }
    const anchor = sql.match(/anchor constant text := '((?:[^']|'')*)'/);
    const entry = sql.match(/entry constant text := '((?:[^']|'')*)'/);
    if (!anchor || !entry) {
      throw new Error(`${name} patches the Data API gate with an unread replace pattern`);
    }
    const from = sqlString(anchor[1]);
    const to = sqlString(entry[1]);
    if (!definition.includes(from)) {
      throw new Error(`${name} allowlist anchor is missing from the reconstructed gate`);
    }
    if (sql.includes("anchor ||")) definition = definition.replace(from, from + "\n        " + to);
    else definition = definition.replace(from, to);
  }
  if (!definition) throw new Error("No migration defines reject_postgis_data_api()");
  const names = extractAllowlist(definition);
  if (!names.length) throw new Error("Reconstructed Data API gate has an empty RPC allowlist");
  return { definition, names: new Set(names) };
}

function walk(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, files);
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path);
  }
  return files;
}

function rpcNames(argSource) {
  const first = argSource.split(",")[0] ?? "";
  return [...first.matchAll(/["']([a-z][a-z0-9_]*)["']/g)]
    .map((match) => match[1])
    .filter((name) => name.includes("_") || name === "is_admin");
}

function receiverBefore(source, index) {
  const before = source.slice(Math.max(0, index - 80), index);
  const match = before.match(/([A-Za-z0-9_$.]+)\s*$/);
  return match ? match[1] : "";
}

function lastAssignment(source, ident, beforeIndex) {
  const root = ident.split(".")[0];
  const pattern = new RegExp(
    `(?:const|let|var)\\s+${root}\\s*=\\s*([^;\\n]+)|\\{\\s*[^}]*\\b${root}\\b[^}]*\\}\\s*=\\s*([^;\\n]+)`,
    "g",
  );
  let found = "";
  for (const match of source.slice(0, beforeIndex).matchAll(pattern)) {
    found = match[1] || match[2] || found;
  }
  return found;
}

function kindFromText(text) {
  if (!text) return "";
  if (SERVICE_FACTORIES.some((name) => text.includes(name))) return "service";
  if (/\bservice\s*\(/.test(text)) return "service";
  if (USER_FACTORIES.some((name) => text.includes(name))) return "user";
  return "";
}

function classifyCall(file, source, index, receiver) {
  if (!receiver) return "unknown";
  if (/\.service$/.test(receiver) || /^(service|admin|db)$/.test(receiver.split(".").pop() ?? "")) {
    return "service";
  }
  if (receiver === "ready.supabase" || (receiver === "supabase" && source.includes("requireAdmin("))) {
    return "service";
  }
  if (receiver.endsWith(".supabase") || receiver === "session") return "user";
  const assigned = lastAssignment(source, receiver, index);
  if (/\.supabase\b/.test(assigned) || /gate\.supabase/.test(assigned)) return "user";
  const fromAssign = kindFromText(assigned);
  if (fromAssign) return fromAssign;
  const window = source.slice(Math.max(0, index - 700), index);
  if (/createAuthedServerClient/.test(window) && receiver === "supabase") return "user";
  if ((/ServiceClient/.test(window) || /createServiceClient/.test(window)) && receiver === "supabase") {
    return "service";
  }
  const fromWindow = kindFromText(window);
  if (fromWindow) return fromWindow;
  if (receiver === "supabase" || receiver === "checked.db") return "user";
  if (file.endsWith("header-account.tsx")) return "user";
  return "unknown";
}

/** Every `.rpc(` in src/, classified as a user-session call, a service-role call, or unknown. */
export function rpcCallsInSrc() {
  const calls = [];
  for (const file of walk(SRC)) {
    const source = readFileSync(file, "utf8");
    const rel = file.slice(ROOT.length);
    for (const match of source.matchAll(/\.rpc\(/g)) {
      const start = match.index ?? 0;
      const open = start + match[0].length - 1;
      let depth = 0;
      let end = open;
      for (; end < source.length; end += 1) {
        const char = source[end];
        if (char === "(") depth += 1;
        else if (char === ")") {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      const argSource = source.slice(open + 1, end);
      const names = rpcNames(argSource);
      const receiver = receiverBefore(source, start);
      const kind = classifyCall(rel, source, start, receiver);
      const line = source.slice(0, start).split("\n").length;
      calls.push({ file: rel, line, receiver, names, kind });
    }
  }
  return calls;
}
