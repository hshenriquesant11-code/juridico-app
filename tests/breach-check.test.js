import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webcrypto, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { checkBreach } from "../src/features/auth/checkBreach";

// Synthetic input only. The test suite never contacts the external service.
const fixture = " Exemplo fictício de teste 7! ";
const digest = createHash("sha1")
  .update(fixture, "utf8")
  .digest("hex")
  .toUpperCase();
const suffix = digest.slice(5);
const padding = Array.from(
  { length: 799 },
  (_, i) => i.toString(16).padStart(35, "0") + ":0",
).join("\r\n");
const range = (count = 0) =>
  padding + "\r\n" + suffix + ":" + count + "\r\n" + "A".repeat(35) + ":10\r\n";
const request = vi.fn();
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  request.mockReset();
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("reconhece uma ocorrência sem transmitir o valor completo, cookies ou referência", async () => {
  request.mockResolvedValue(new Response(range(4)));
  const result = await checkBreach(fixture);
  expect(result).toMatch(/apareceu em vazamentos/);
  expect(result).not.toContain(fixture);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "https://api.pwnedpasswords.com/range/" + digest.slice(0, 5),
    {
      method: "GET",
      headers: { "Add-Padding": "true" },
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: expect.any(AbortSignal),
    },
  );
});
it("ignora a ocorrência de preenchimento com contagem zero", async () => {
  request.mockResolvedValue(new Response(range(0)));
  expect(await checkBreach(fixture)).toBeNull();
});
it.each([
  [200, ""],
  [200, suffix + ":0"],
  [200, padding + "\n<html>"],
  [200, padding + "\n" + suffix + ":0"],
  [429, ""],
  [503, ""],
])(
  "interrompe envio diante de falha ou resposta inválida %#",
  async (status, body) => {
    request.mockResolvedValue(new Response(body, { status }));
    expect(await checkBreach(fixture)).toMatch(/Tente enviar novamente/);
  },
);
it("se o serviço demorar, cancela e permite uma nova tentativa", async () => {
  vi.useFakeTimers();
  let scheduled;
  const started = new Promise((resolve) => {
    scheduled = resolve;
  });
  request.mockImplementationOnce(
    (_, { signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(Error("timeout")), {
          once: true,
        });
        scheduled();
      }),
  );
  const result = checkBreach(fixture);
  await started;
  await vi.advanceTimersByTimeAsync(8001);
  expect(await result).toMatch(/Tente enviar novamente/);
  request.mockResolvedValueOnce(new Response(range()));
  expect(await checkBreach(fixture)).toBeNull();
});
it("não expõe o erro técnico e não usa outra API na falta de Web Crypto", async () => {
  vi.stubGlobal("crypto", {});
  expect(await checkBreach(fixture)).toMatch(/Tente enviar novamente/);
  expect(request).not.toHaveBeenCalled();
});
it("autoriza na CSP apenas a rota de intervalos do serviço", () => {
  const text = readFileSync("public/_headers", "utf8");
  expect(
    text
      .match(/connect-src [^;]*/)?.[0]
      .split(" ")
      .filter((x) => x.includes("pwnedpasswords")),
  ).toEqual(["https://api.pwnedpasswords.com/range/"]);
});
