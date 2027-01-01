// Roda os mesmos comandos locais com um resumo curto para revisão.
import { spawnSync } from "node:child_process";
import { stripVTControlCharacters } from "node:util";

const checks = ["lint", "format:check", "test", "test:db", "build"];
for (const check of checks) {
  const { error, status, stdout, stderr } = spawnSync(
    process.execPath,
    [process.env.npm_execpath, "run", check],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  const lines = stripVTControlCharacters([stdout, stderr].join("\n"))
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const stats = lines.find((line) => /^Tests\s+\d+/.test(line));
  const ok = !error && status === 0;
  console.log([ok ? "OK" : "FALHA", check, stats].filter(Boolean).join(" · "));
  const important = [
    ...new Set(
      lines.filter((line) =>
        /^(FAIL|Error|AssertionError)|\berror TS\d+|\bwarn(?:ing)?s?\b|\[warn\]/i.test(
          line,
        ),
      ),
    ),
  ];
  if (error) console.error(error.message);
  const show = important.length || ok ? important : lines.slice(-8);
  for (const line of show.slice(0, 8)) console.error(line.slice(0, 220));
  if (!ok || show.length > 8) console.error("Detalhes em npm run " + check);
  if (!ok) process.exitCode = 1;
}
