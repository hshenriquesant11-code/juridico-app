// Sem dependências de aplicação. Apenas Node 22+, libpq e utilitários oficiais.
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
  open,
} from "node:fs/promises";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { pipeline } from "node:stream/promises";
import { Readable, Writable, Transform } from "node:stream";
import { join, resolve, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const bucket = "neka-case-documents";
const filePath =
  /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:pdf|jpg|png|docx?|xlsx?)$/;
const pgEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("NEKA_")),
  );
function inventory() {
  const sql = `select json_build_object(
   'files',coalesce((select json_agg(json_build_object('path',name,'size',metadata->>'size','revision',updated_at) order by name)
     from storage.objects where bucket_id='neka-case-documents'),'[]'::json),
   'missing',(select count(*) from public.case_documents d where d.status='available'
     and not exists(select 1 from storage.objects o where o.bucket_id='neka-case-documents' and o.name=d.storage_path
       and (o.metadata->>'size')::bigint=d.size_bytes)),
   'unexpected',(select count(*) from storage.buckets where id<>'neka-case-documents' or public),
   'buckets',(select count(*) from storage.buckets))`;
  const result = JSON.parse(
    execFileSync(
      "psql",
      ["-X", "-w", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql],
      {
        env: pgEnv(),
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 32 * 1024 ** 2,
        timeout: 60000,
        windowsHide: true,
      },
    ),
  );
  assert(result.buckets === 1 && !result.missing && !result.unexpected);
  for (const item of result.files)
    assert(
      filePath.test(item.path) &&
        Number.isSafeInteger(Number(item.size)) &&
        Number(item.size) > 0,
    );
  // Guarda operacional da homologação para não iniciar downloads grandes sem revisão.
  assert(
    result.files.reduce((total, item) => total + Number(item.size), 0) <=
      32 * 1024 ** 2,
  );
  return result.files;
}
function meter() {
  const hash = createHash("sha256");
  let size = 0;
  return {
    stream: new Transform({
      transform(chunk, _, cb) {
        hash.update(chunk);
        size += chunk.length;
        cb(null, chunk);
      },
    }),
    end: () => ({ size, sha256: hash.digest("hex") }),
  };
}
async function seal(dir, name, key, source) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("neka17:" + name));
  const path = join(dir, name + ".bin"),
    m = meter();
  await writeFile(path, iv, { flag: "wx", mode: 0o600 });
  await pipeline(
    source,
    m.stream,
    cipher,
    createWriteStream(path, { flags: "a" }),
  );
  const fd = await open(path, "a");
  try {
    await fd.appendFile(cipher.getAuthTag());
    await fd.sync();
  } finally {
    await fd.close();
  }
  return m.end();
}
async function unseal(dir, name, key, dest) {
  const path = join(dir, name + ".bin"),
    size = (await stat(path)).size;
  assert(size > 28);
  const fd = await open(path, "r"),
    iv = Buffer.alloc(12),
    tag = Buffer.alloc(16);
  try {
    await fd.read(iv, 0, 12, 0);
    await fd.read(tag, 0, 16, size - 16);
  } finally {
    await fd.close();
  }
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from("neka17:" + name));
  decipher.setAuthTag(tag);
  const m = meter();
  await pipeline(
    createReadStream(path, { start: 12, end: size - 17 }),
    decipher,
    m.stream,
    dest,
  );
  return m.end();
}
const discard = () =>
  new Writable({
    write(_chunk, _enc, cb) {
      cb();
    },
  });
const output = (path) => createWriteStream(path, { mode: 0o600, flags: "wx" });
async function verify(dir, key, dest) {
  const parts = [];
  await unseal(
    dir,
    "index",
    key,
    new Writable({
      write(c, _e, cb) {
        parts.push(c);
        cb();
      },
    }),
  );
  const manifest = JSON.parse(Buffer.concat(parts).toString("utf8"));
  assert(
    manifest.version === 1 &&
      Array.isArray(manifest.files) &&
      manifest.database.size > 0,
  );
  assert.deepEqual(
    await unseal(
      dir,
      "database",
      key,
      dest ? output(join(dest, "database.dump")) : discard(),
    ),
    manifest.database,
  );
  for (const [i, item] of manifest.files.entries()) {
    assert(filePath.test(item.path) && Number(item.size) === item.content.size);
    const path = dest && join(dest, bucket, item.path);
    if (path)
      await mkdir(resolve(path, ".."), { recursive: true, mode: 0o700 });
    assert.deepEqual(
      await unseal(dir, "file-" + i, key, path ? output(path) : discard()),
      item.content,
    );
  }
  return manifest.files.length;
}
async function validateArchive(dir, key) {
  // Só após autenticar todo o conjunto em verify(). Nenhuma conexão com o destino.
  const pg = spawn("pg_restore", ["--file=-"], {
    stdio: ["pipe", "ignore", "ignore"],
    env: pgEnv(),
    windowsHide: true,
  });
  const [result] = await Promise.all([
    once(pg, "close"),
    unseal(dir, "database", key, pg.stdin),
  ]);
  assert.equal(result[0], 0);
}
export async function copy(root, key, fetchObject) {
  assert(isAbsolute(root) && key.length === 32);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(join(root, ".partial-"));
  try {
    const first = inventory(),
      created = new Date().toISOString();
    const pg = spawn(
      "pg_dump",
      ["--format=custom", "--no-password", "--lock-wait-timeout=20s"],
      { stdio: ["ignore", "pipe", "ignore"], env: pgEnv(), windowsHide: true },
    );
    const [status, database] = await Promise.all([
      once(pg, "close"),
      seal(dir, "database", key, pg.stdout),
    ]);
    assert.equal(status[0], 0);
    const files = [];
    for (const [i, item] of first.entries()) {
      const content = await seal(
        dir,
        "file-" + i,
        key,
        await fetchObject(item.path),
      );
      assert.equal(content.size, Number(item.size));
      files.push({ ...item, content });
    }
    assert.deepEqual(inventory(), first);
    await seal(
      dir,
      "index",
      key,
      Readable.from([
        Buffer.from(JSON.stringify({ version: 1, created, database, files })),
      ]),
    );
    await verify(dir, key);
    await validateArchive(dir, key);
    const final = join(root, "NEKA-" + created.replace(/[:.]/g, "-"));
    await rename(dir, final);
    return final;
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}
export async function recover(dir, key, dest) {
  assert(isAbsolute(dir) && isAbsolute(dest));
  // Apenas em pasta nova. Falhas nunca deixam uma restauração parcial disponível.
  await verify(dir, key);
  await validateArchive(dir, key);
  await mkdir(dest, { mode: 0o700 });
  try {
    return await verify(dir, key, dest);
  } catch (e) {
    await rm(dest, { force: true, recursive: true });
    throw e;
  }
}
async function main() {
  const [mode, dir, dest] = process.argv.slice(2);
  const key = Buffer.from(process.env.NEKA_KEY ?? "", "base64");
  assert(key.length === 32 && isAbsolute(dir));
  if (mode === "recover") {
    await recover(dir, key, dest);
    return;
  }
  if (mode === "verify") {
    await verify(dir, key);
    await validateArchive(dir, key);
    return;
  }
  const {
    NEKA_REF: ref,
    NEKA_STORAGE: secret,
    PGHOST: host,
    PGUSER: user,
  } = process.env;
  assert(
    mode === "copy" &&
      /^[a-z0-9]{20}$/.test(ref) &&
      secret &&
      process.env.PGSSLMODE === "verify-full",
  );
  assert(
    (host === "db." + ref + ".supabase.co" && user === "postgres") ||
      (/^[\w-]+\.pooler\.supabase\.com$/.test(host) &&
        user === "postgres." + ref),
  );
  await copy(dir, key, async (path) => {
    const headers = { apikey: secret };
    if (!secret.startsWith("sb_secret_"))
      headers.Authorization = "Bearer " + secret;
    const response = await fetch(
      "https://" +
        ref +
        ".supabase.co/storage/v1/object/authenticated/" +
        bucket +
        "/" +
        path,
      { headers, redirect: "error", signal: AbortSignal.timeout(90000) },
    );
    assert(response.status === 200 && response.body);
    return Readable.fromWeb(response.body);
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main()
    .then(() => console.log("Operação concluída e verificada."))
    .catch(() => {
      console.error(
        "Falha na operação. Confira espaço, acesso, conexão e integridade da cópia.",
      );
      process.exitCode = 1;
    });
}
