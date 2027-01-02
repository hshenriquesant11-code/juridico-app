// Banco descartável em memória. Sem conexão a serviços externos.
// Execução na raiz do repositório com npm run test:db.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

async function openLab() {
  const db = new PGlite();
  const root = new URL("../supabase/migrations/", import.meta.url);
  await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema storage;
  create table auth.users (id uuid primary key, created_at timestamptz default now(), deleted_at timestamptz, aud text, role text, email varchar(255), email_confirmed_at timestamptz, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid stable language sql as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table auth.sessions(id uuid primary key, user_id uuid not null, created_at timestamptz default now(), not_after timestamptz, user_agent text);
  create function auth.create_lab_session() returns trigger language plpgsql security definer as
    $$ begin insert into auth.sessions(id,user_id) values(new.id,new.id); return new; end $$;
  create trigger lab_session after insert on auth.users for each row execute function auth.create_lab_session();
  create table auth.mfa_factors(user_id uuid, status text);
  create function auth.jwt() returns jsonb stable language sql as
    $$ select jsonb_build_object('session_id',coalesce(nullif(current_setting('neka.qa.session',true),''),auth.uid()::text),'aal',coalesce(nullif(current_setting('neka.qa.aal',true),''),'aal2')) $$;
  grant usage on schema auth, storage to anon, authenticated, service_role;
  create table storage.buckets (
    id text primary key, name text not null, public boolean not null,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
    name text not null, metadata jsonb, unique(bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on storage.objects to authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1] $$;
  create function public.rls_auto_enable() returns event_trigger language plpgsql security definer as
    $$ begin perform set_config('neka.test_trigger_ran', 'yes', false); end $$;
  create event trigger rls_auto_enable on ddl_command_end when tag in ('CREATE TABLE')
    execute function public.rls_auto_enable();
`);

  const migrations = (await readdir(root))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const migration of migrations) {
    try {
      await db.exec(await readFile(new URL(migration, root), "utf8"));
    } catch (error) {
      console.error(migration, error.code, error.message);
      process.exit(1);
    }
  }
  return db;
}
const db = await openLab();

// Contrato da API. Uma nova função privilegiada nunca deve ficar acessível em public.
const reviewed = [
  "account_safety(uuid,boolean)",
  "request_document(uuid,uuid,text)",
  "nia_help(uuid,text)",
  "accept_organization_invitation(text)",
  "client_identity(uuid,uuid)",
  "create_djen_task(uuid,text,uuid,uuid,text,date,uuid,uuid,integer)",
  "create_organization(text)",
  "create_organization_invitation(uuid,text,organization_role)",
  "disconnect_wa(uuid)",
  "finalize_case_document_deletion(uuid)",
  "has_active_organization_subscription(uuid)",
  "list_organization_invitations(uuid)",
  "list_organization_members(uuid)",
  "list_team_invitation_emails(uuid)",
  "office_sections(uuid,uuid,text[])",
  "office_trial(uuid,boolean)",
  "publish_case_document_upload(uuid)",
  "record_court_alert(uuid,uuid,text,date,text)",
  "register_case_check(uuid,uuid,text,text,date,date,uuid)",
  "remove_organization_member(uuid,uuid)",
  "reserve_judicial_search(uuid)",
  "revoke_organization_invitation(uuid)",
  "save_client_profile(uuid,uuid,jsonb,timestamp with time zone)",
  "start_wa_pair(uuid,text)",
  "update_organization_member_role(uuid,uuid,organization_role)",
  "wa_suffix(uuid)",
];
const serviceOnly = [
  "finish_team_invitation_email(uuid,text)",
  "reserve_team_invitation_email(uuid,uuid,text,text)",
];
const rpc = (
  await db.query(
    `select n.nspname as schema, p.oid::regprocedure::text as signature,
            p.prosecdef as elevated, p.prosqlbody is not null as bound,
            has_function_privilege('service_role',p.oid,'execute') as service,
            has_function_privilege('anon',p.oid,'execute') as anonymous,
            has_function_privilege('authenticated',p.oid,'execute') as signed_in,
            p.proconfig @> array['search_path=""'] as fixed_path
       from pg_proc p join pg_namespace n on p.pronamespace = n.oid
      where p.prokind='f' and n.nspname in ('public','neka_guard')`,
  )
).rows;
const exposed = rpc.filter((fn) => fn.schema === "public");
for (const fn of exposed.filter((fn) => fn.elevated)) {
  assert.equal(fn.anonymous || fn.signed_in, false, fn.signature);
}
for (const signature of [...reviewed, ...serviceOnly]) {
  const fn = exposed.find((item) => item.signature === signature);
  assert.ok(fn, signature);
  assert.equal(fn.elevated, false, signature);
  assert.equal(fn.anonymous, false, signature);
  assert.equal(fn.signed_in, reviewed.includes(signature), signature);
  assert.equal(fn.service, serviceOnly.includes(signature), signature);
  assert.equal(fn.fixed_path, true, signature);
  if (signature !== "has_active_organization_subscription(uuid)") {
    assert.equal(fn.bound, true, signature);
  }
}
const internal = rpc.filter((fn) => fn.schema === "neka_guard");
assert.deepEqual(
  internal.map((fn) => fn.signature).sort(),
  [...reviewed, ...serviceOnly]
    .sort()
    .filter((s) => s !== "has_active_organization_subscription(uuid)")
    .map((s) => "neka_guard." + s),
);
for (const fn of internal) {
  assert.equal(fn.elevated, true, fn.signature);
  assert.equal(fn.anonymous, false, fn.signature);
  const signature = fn.signature.slice("neka_guard.".length);
  assert.equal(fn.signed_in, reviewed.includes(signature), fn.signature);
  assert.equal(fn.service, serviceOnly.includes(signature), fn.signature);
  assert.equal(fn.fixed_path, true, fn.signature);
}
for (const role of ["anon", "authenticated", "service_role"]) {
  const { rows } = await db.query(
    "select has_schema_privilege($1::name,'neka_guard','USAGE,CREATE') as access",
    [role],
  );
  assert.equal(rows[0].access, false, role);
}
console.log(
  `PASS — ${reviewed.length} operações autenticadas e ${serviceOnly.length} de serviço sem privilégios elevados na API. Esquema interno isolado.`,
);

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const role = async (name, user = "") => {
  await db.exec("reset role");
  await one("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  if (name) await db.exec("set role " + name);
};
const [a, b, unpaid, invitee] = [1, 2, 3, 4].map(
  (i) => "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
);
const emails = [
  "a@example.test",
  "b@example.test",
  "unpaid@example.test",
  "invite@example.test",
];
for (const [i, user] of [a, b, unpaid, invitee].entries()) {
  await db.query(
    "insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values ($1,$2,now(),'{}')",
    [user, emails[i]],
  );
}
for (const u of [a, invitee]) {
  await db.query(
    "insert into auth.mfa_factors(user_id, status) values ($1, 'verified')",
    [u],
  );
}
const offices = [];
for (const [user, name] of [
  [a, "Office A"],
  [b, "Office B"],
  [unpaid, "Office unpaid"],
]) {
  await role("authenticated", user);
  offices.push(
    (await one("select public.create_organization($1) as id", [name])).id,
  );
}
const [officeA, officeB] = offices;
await role();
for (const office of [officeA, officeB]) {
  await db.query(
    `insert into public.billing_subscriptions
    (organization_id, provider, status, plan_code, current_period_start, current_period_end)
    values ($1, 'asaas', 'active', 'neka_monthly', now()-interval '1 day',now()+interval '1 day')`,
    [office],
  );
}
const level = (factor) =>
  one("select set_config('neka.qa.aal',$1,false)", [factor]);
async function requireSecondFactor(run) {
  await level("aal1");
  assert.equal(
    (await one("select private.session_has_required_aal() as valid")).valid,
    false,
  );
  await assert.rejects(
    run(),
    (err) =>
      err.code === "42501" &&
      err.message ===
        "Conclua a verificação em duas etapas antes de continuar.",
  );
  await level("aal2");
  assert.equal(
    (await one("select private.session_has_required_aal() as valid")).valid,
    true,
  );
  return run();
}
await role("authenticated", a);
const { id: createdOffice } = await requireSecondFactor(() =>
  one("select public.create_organization('Escritório novo') as id"),
);
assert.equal(
  (
    await one(
      "select count(*)::int as n from public.organization_members where organization_id=$1 and user_id=$2 and role='owner'",
      [createdOffice, a],
    )
  ).n,
  1,
);
await role("authenticated", b);
await level("aal1");
assert.ok(
  (await one("select public.create_organization('Sem segundo fator') as id"))
    .id,
);
await role("authenticated", a);
console.log("PASS — Criação de escritório respeita a verificação cadastrada.");

const createInvitation = (email, org = officeA, targetRole = "collaborator") =>
  one("select public.create_organization_invitation($1,$2,$3) as result", [
    org,
    email,
    targetRole,
  ]);
const { result: first } = await requireSecondFactor(() =>
  createInvitation("pending@example.test", officeA, "admin"),
);
await requireSecondFactor(() =>
  one("select public.revoke_organization_invitation($1)", [
    first.invitation_id,
  ]),
);
const { result: standard } = await requireSecondFactor(() =>
  createInvitation("member@example.test"),
);
await one("select public.revoke_organization_invitation($1)", [
  standard.invitation_id,
]);
const { result: second } = await createInvitation(emails[3]);
await role("authenticated", invitee);
const accepted = await requireSecondFactor(() =>
  one("select public.accept_organization_invitation($1) as id", [second.token]),
);
assert.equal(accepted.id, officeA);
await assert.rejects(
  createInvitation("blocked@example.test", officeA, "admin"),
  (e) => e.code === "42501",
);
await role("authenticated", a);
await requireSecondFactor(() =>
  one("select public.update_organization_member_role($1,$2,'lawyer')", [
    officeA,
    invitee,
  ]),
);
await requireSecondFactor(() =>
  one("select public.remove_organization_member($1,$2)", [officeA, invitee]),
);
await role();
await db.query(
  "insert into public.organization_members(organization_id,user_id,role) values($1,$2,'admin')",
  [officeA, invitee],
);
await role("authenticated", invitee);
const { result: allowed } = await requireSecondFactor(() =>
  createInvitation("member2@example.test"),
);
await assert.rejects(
  createInvitation("admin2@example.test", officeA, "admin"),
  (e) => e.code === "42501",
);
await requireSecondFactor(() =>
  one("select public.revoke_organization_invitation($1)", [
    allowed.invitation_id,
  ]),
);
await role("authenticated", a);
await level("aal2");
await one("select public.remove_organization_member($1,$2)", [
  officeA,
  invitee,
]);
await role("authenticated", b);
await level("aal1");
assert.equal(
  (await one("select private.session_has_required_aal() as valid")).valid,
  true,
);
assert.ok(
  (await createInvitation("new@example.test", officeB)).result.invitation_id,
);
await assert.rejects(
  createInvitation("blocked@example.test", officeA),
  (e) => e.code === "42501",
);
await role();
assert.equal(
  (
    await one(
      "select count(*)::int as total from public.organization_members where user_id=$1",
      [invitee],
    )
  ).total,
  0,
);
console.log(
  "PASS — Cinco operações exigem o segundo fator cadastrado, inclusive convite administrativo. Papéis e isolamento preservados.",
);
await db.close();
const fixtures = new URL("../supabase/tests/", import.meta.url);
for (const test of (await readdir(fixtures))
  .filter((t) => t.endsWith(".sql"))
  .sort()) {
  const sql = await readFile(new URL(test, fixtures), "utf8");
  const lab = await openLab();
  try {
    await lab.exec(sql);
    console.log("PASS", test);
  } finally {
    await lab.close();
  }
}

// O runner Linux inclui os utilitários do PostgreSQL. O ensaio usa apenas um cluster temporário.
if (process.env.GITHUB_ACTIONS === "true" && process.platform === "linux")
  await import("./qa-rescue.mjs");
