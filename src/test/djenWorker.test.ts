import { afterEach, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc }) }));
const token = "x".repeat(40);
const job = {
  number_cnj: "00000011020268140001",
  start_day: "2026-12-02",
  end_day: "2026-12-15",
  watch_id: "test-case",
  token: "lease",
};

async function handler() {
  const serve = vi.fn();
  vi.stubGlobal("Deno", {
    serve,
    env: {
      get: (key: string) => (key === "NEKA_DJEN_WORKER_TOKEN" ? token : "test"),
    },
  });
  const workerPath = "../../supabase/functions/sync-djen/index.ts";
  await import(/* @vite-ignore */ workerPath);
  return serve.mock.calls[0][0] as (r: Request) => Promise<Response>;
}
const call = (secret = token) =>
  new Request("https://example.test", {
    method: "POST",
    headers: { "x-neka-djen": secret },
  });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  rpc.mockReset();
});
it("recusa chamadas sem a chave dedicada antes de acessar o banco", async () => {
  const run = await handler();
  expect((await run(call(""))).status).toBe(403);
  expect((await run(call("wrong"))).status).toBe(403);
  expect((await run(new Request("https://example.test"))).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
});
it("entrega somente metadados da intimação para a reserva atual", async () => {
  rpc
    .mockResolvedValueOnce({ data: [job] })
    .mockResolvedValueOnce({ data: true });
  const request = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        items: [
          {
            numero_processo: job.number_cnj,
            id: 99,
            meio: "D",
            tipoComunicacao: "Intimação",
            ativo: true,
            siglaTribunal: "TJPA",
            data_disponibilizacao: job.end_day,
            texto: "omitido",
          },
        ],
        count: 1,
      }),
    ),
  );
  vi.stubGlobal("fetch", request);
  const run = await handler();
  expect((await run(call())).status).toBe(204);
  expect(request.mock.calls[0][0].hostname).toBe("comunicaapi.pje.jus.br");
  expect(rpc).toHaveBeenLastCalledWith("finish_djen", {
    p_watch: job.watch_id,
    p_token: job.token,
    p_until: job.end_day,
    p_rows: [
      {
        source_id: "99",
        available_on: job.end_day,
        court: "TJPA",
        unit_name: null,
        certificate: null,
        canceled: false,
      },
    ],
    p_wait: 0,
  });
});
it("informa falha sem avançar a consulta e solicita pausa global", async () => {
  rpc
    .mockResolvedValueOnce({ data: [job] })
    .mockResolvedValueOnce({ data: true });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 429, headers: { "Retry-After": "900" } }),
      ),
  );
  const run = await handler();
  expect((await run(call())).status).toBe(503);
  expect(rpc).toHaveBeenLastCalledWith(
    "finish_djen",
    expect.objectContaining({ p_rows: null, p_wait: 900 }),
  );
});
