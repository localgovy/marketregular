import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const dir = new URL("../supabase/migrations/", import.meta.url);
const NAME = /^(\d{14})_[a-z0-9]+(?:[-_][a-z0-9]+)*\.sql$/;

function files() {
  return readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
}

function mailKinds(sql: string) {
  const start = sql.lastIndexOf("create or replace function public.take_mail_slot(");
  if (start < 0) return null;
  const body = sql.slice(start);
  const block = body.match(/p_kind not in \(([\s\S]*?)\)/);
  if (!block) return null;
  return new Set([...block[1].matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]));
}

test("migration files use a unique sortable timestamp name", () => {
  const names = files();
  assert.ok(names.length > 10);
  const stamps = new Set<string>();
  let previous = "";
  for (const name of names) {
    const match = name.match(NAME);
    assert.ok(match, `${name} must be YYYYMMDDHHMMSS_short_name.sql`);
    assert.equal(stamps.has(match[1]), false, `${name} reuses timestamp ${match[1]}`);
    stamps.add(match[1]);
    assert.ok(name > previous, `${name} is out of filename order`);
    previous = name;
  }
});

test("each take_mail_slot replacement keeps every earlier mail kind", () => {
  let previous: Set<string> | null = null;
  let previousFile = "";
  for (const name of files()) {
    const kinds = mailKinds(readFileSync(join(dir.pathname, name), "utf8"));
    if (!kinds) continue;
    if (previous) {
      const dropped = [...previous].filter((kind) => !kinds.has(kind));
      assert.deepEqual(
        dropped,
        [],
        `${name} drops mail kinds from ${previousFile}: ${dropped.join(", ")}. Do not re-apply an older mail-kind file after a newer one.`,
      );
    }
    previous = kinds;
    previousFile = name;
  }
  assert.ok(previous?.has("signup"));
  assert.ok(previous?.has("handle"));
});

test("hosted migration history is matched by name, not version", () => {
  // Production apply_migration records version as the apply time.
  // Repo filenames keep the intended order. Never compare those two clocks,
  // and never run npx supabase db push against that drifted history.
  const guide = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");
  assert.match(guide, /Match hosted migrations by `name`/);
  assert.match(guide, /Never `npx supabase db push`/);
});
