// Ensaio sintético, sem rede externa. Executar localmente com PostgreSQL instalado.
import { mkdtemp, rm, readFile, writeFile, readdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join, delimiter } from "node:path";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { strict as assert } from "node:assert";
import { copy, recover } from "./rescue.mjs";
const run = (name, args) =>
  execFileSync(name, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const dir = await mkdtemp(join(tmpdir(), "neka17-"));
const cluster = join(dir, "db");
for (const key of Object.keys(process.env))
  if (key.startsWith("PG") || key.startsWith("NEKA_")) delete process.env[key];
const pg = run("pg_config", ["--bindir"]);
Object.assign(process.env, {
  PATH: pg + delimiter + process.env.PATH,
  PGHOST: "127.0.0.1",
  PGPASSWORD: randomBytes(32).toString("base64"),
  PGUSER: "postgres",
  PGDATABASE: "postgres",
  PGPORT: String(30000 + (randomBytes(2).readUInt16BE() % 25000)),
});
const sql = (text, db = "postgres") =>
  run("psql", [
    "-X",
    "-At",
    "-w",
    "-v",
    "ON_ERROR_STOP=1",
    "-d",
    db,
    "-c",
    text,
  ]);
let started = false;
try {
  const pass = join(dir, "lab-password");
  await writeFile(pass, process.env.PGPASSWORD, { mode: 0o600 });
  run("initdb", [
    "-D",
    cluster,
    "-A",
    "scram-sha-256",
    "--pwfile=" + pass,
    "-U",
    "postgres",
    "--no-locale",
    "-E",
    "UTF8",
  ]);
  run("pg_ctl", [
    "-D",
    cluster,
    "-l",
    join(dir, "lab.log"),
    "-o",
    "-c unix_socket_directories='' -c listen_addresses=127.0.0.1 -p " +
      process.env.PGPORT,
    "-w",
    "start",
  ]);
  started = true;
  const key = randomBytes(32);
  const path =
    ["1", "2", "3"]
      .map((x) => x.repeat(8) + "-1111-4222-8333-000000000000")
      .join("/") + ".pdf";
  const content = Buffer.from("%PDF-1.7\nFicticio NEKA 1.7");
  sql(`create schema storage;
      create table storage.buckets(id text primary key,public boolean);
      create table storage.objects(bucket_id text,name text,metadata jsonb,updated_at timestamptz);
      create table public.case_documents (storage_path text,status text,size_bytes bigint);
      alter table public.case_documents enable row level security;
      insert into storage.buckets values('neka-case-documents',false);
      insert into storage.objects values('neka-case-documents','${path}','{"size":${content.length}}',now());
      insert into public.case_documents values('${path}','available',${content.length});`);
  const root = join(dir, "copies");
  const source = async (name) => {
    assert.equal(name, path);
    return Readable.from([content]);
  };
  const snapshot = await copy(root, key, source);
  const out = join(dir, "recovered");
  const blob = join(snapshot, "file-0.bin");
  const cipher = await readFile(blob);
  assert(!cipher.includes(content));
  await assert.rejects(recover(snapshot, randomBytes(32), out));
  assert.equal(await recover(snapshot, key, out), 1);
  await assert.rejects(recover(snapshot, key, out));
  assert.deepEqual(
    await readFile(join(out, "neka-case-documents", path)),
    content,
  );
  run("createdb", ["restored"]);
  run("pg_restore", [
    "--no-acl",
    "--no-owner",
    "--exit-on-error",
    "--single-transaction",
    "--dbname=restored",
    join(out, "database.dump"),
  ]);
  assert.equal(
    sql(
      "select count(*) from public.case_documents d join storage.objects o on d.storage_path=o.name where size_bytes=(metadata->>'size')::bigint",
      "restored",
    ),
    "1",
  );
  assert.equal(
    sql(
      "select relrowsecurity from pg_class where oid='public.case_documents'::regclass",
      "restored",
    ),
    "t",
  );
  cipher[14] ^= 1;
  await writeFile(blob, cipher);
  await assert.rejects(recover(snapshot, key, join(dir, "bad")));
  await assert.rejects(
    copy(root, key, async () => Readable.from(["incompleto"])),
  );
  await assert.rejects(
    copy(root, key, async () => {
      sql("update storage.objects set updated_at=now()");
      return source(path);
    }),
  );
  sql("delete from storage.objects");
  await assert.rejects(copy(root, key, source));
  assert.equal((await readdir(root)).length, 1);
  console.log(
    "PASS · restauração PostgreSQL e arquivo, RLS, vínculo, chave errada, alteração, ausência, cópia incompleta e destino existente.",
  );
} finally {
  if (started) run("pg_ctl", ["-D", cluster, "-m", "fast", "-w", "stop"]);
  await rm(dir, { recursive: true, force: true });
}
