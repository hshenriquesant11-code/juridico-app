import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema neka_guard;create schema private;create schema auth;
create function auth.uid() returns uuid language sql as $$select '11111111-1111-1111-1111-111111111111'::uuid$$;
create function private.section_ok(uuid,text) returns boolean language sql as $$ select $2='tarefas' $$;
create function private.has_active_subscription(uuid) returns boolean language sql as $$ select $1='22222222-2222-2222-2222-222222222222'::uuid $$;`);
await db.exec(
  await readFile("supabase/migrations/20261222210000_nia_help.sql", "utf8"),
);
const ask = async (topic = "tarefas", id = "2") =>
  (
    await db.query("select public.nia_help($1,$2) as result", [
      id.repeat(32),
      topic,
    ])
  ).rows[0].result;
await db.exec("set role anon");
await assert.rejects(ask());
await db.exec("set role authenticated");
await assert.rejects(ask("financeiro"));
await assert.rejects(ask("tarefas", "3"));
assert.equal((await ask()).remaining, 9);
assert.equal((await ask()).limit, "user");
await db.exec(
  "reset role;update private.nia_usage set last_call=now()-interval '1 minute',calls=case when kind='office' then 50 else 9 end;set role authenticated",
);
assert.equal((await ask()).limit, "office");
await db.exec(
  "reset role;update private.nia_usage set calls=1 where kind='office';set role authenticated",
);
assert.equal((await ask()).remaining, 0);
await db.exec(
  "reset role;update private.nia_usage set last_call=now()-interval '1 minute';set role authenticated",
);
assert.equal((await ask()).limit, "user");
await db.exec(
  "reset role;update private.nia_usage set day_key=day_key-1;set role authenticated",
);
assert.equal((await ask()).remaining, 9);
await db.close();
console.log("NIA quotas OK");
