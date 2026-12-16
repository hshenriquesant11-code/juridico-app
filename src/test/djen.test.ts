import { describe, it, expect, vi } from "vitest";
import { courtGroups } from "../features/djen/courts";
import { lookup } from "../../supabase/functions/_shared/djen";
import { normalizeNpu, formatNpu } from "../features/djen/number";
const number_cnj = "00000011020268140001";
const query = { number_cnj, start_day: "2026-12-10", end_day: "2026-12-16" };
const item = {
  id: 1,
  numero_processo: number_cnj,
  meio: "D",
  tipoComunicacao: "Intimação",
  siglaTribunal: "TJPA",
  data_disponibilizacao: query.end_day,
  ativo: true,
  texto: "não salvar",
  destinatarios: ["exemplo"],
};
function response(items: unknown[], count = items.length) {
  return new Response(JSON.stringify({ items, count, status: "success" }));
}
describe("DJEN público", () => {
  it("preserva zeros, formatação e verifica o dígito", () => {
    expect(normalizeNpu(formatNpu(number_cnj))).toBe(number_cnj);
    expect(normalizeNpu("0000001-11.2026.8.14.0001")).toBe("");
    expect(normalizeNpu("ref " + number_cnj)).toBe("");
  });
  it("pagina, identifica cancelamento, ignora outras comunicações e descarta conteúdo pessoal", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(response([item], 3))
      .mockResolvedValueOnce(
        response(
          [
            { ...item, id: 2, tipoComunicacao: "Citação" },
            { ...item, id: 3, ativo: false },
          ],
          3,
        ),
      );
    const result = await lookup(query, get);
    expect(get.mock.calls[1][0].searchParams.get("pagina")).toBe("2");
    expect(get.mock.calls[0][0].searchParams.get("numeroProcesso")).toBe(
      number_cnj,
    );
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1].canceled).toBe(true);
    expect(JSON.stringify(result.rows)).not.toMatch(
      /destinatarios|texto|não salvar/,
    );
  });
  it.each([
    { numero_processo: "00000000000000000000" },
    { meio: "E" },
    { data_disponibilizacao: "2026-11-01" },
    { ativo: null },
    { tipoComunicacao: null },
  ])("interrompe a janela inconsistente %o", async (extra) => {
    await expect(
      lookup(query, async () => response([{ ...item, ...extra }])),
    ).rejects.toThrow();
  });
  it("recusa páginas repetidas, truncadas ou com erro explícito", async () => {
    await expect(
      lookup(query, async () => response([item], 2)),
    ).rejects.toThrow();
    await expect(lookup(query, async () => response([], 1))).rejects.toThrow();
    await expect(
      lookup(
        query,
        async () => new Response('{"status":"error","items":[],"count":0}'),
      ),
    ).rejects.toThrow();
  });
  it("não confunde falha de rede ou limitação com consulta vazia", async () => {
    await expect(
      lookup(query, async () => {
        throw new Error("timeout");
      }),
    ).rejects.toThrow();
    await expect(
      lookup(
        query,
        async () =>
          new Response(null, {
            status: 429,
            headers: { "Retry-After": "720" },
          }),
      ),
    ).rejects.toMatchObject({ seconds: 720 });
    await expect(lookup(query, async () => response([]))).resolves.toEqual({
      rows: [],
      actions: [],
      wait: 0,
    });
  });
});
it("confere número e seccional da OAB, mantendo o processo", async () => {
  const bar = {
    ...query,
    number_cnj: null,
    bar_number: "1234",
    bar_state: "PA",
  };
  const get = vi.fn().mockResolvedValueOnce(
    response([
      {
        ...item,
        destinatarioadvogados: [
          { advogado: { numero_oab: "001234", uf_oab: "PA" } },
        ],
      },
    ]),
  );
  expect((await lookup(bar, get)).rows[0].process_number).toBe(number_cnj);
  expect(get.mock.calls[0][0].searchParams.get("numeroOab")).toBe("1234");
  expect(get.mock.calls[0][0].searchParams.has("numeroProcesso")).toBe(false);
  await expect(
    lookup(bar, async () =>
      response([
        {
          ...item,
          destinatarioadvogados: [
            { advogado: { numero_oab: "1234", uf_oab: "AM" } },
          ],
        },
      ]),
    ),
  ).rejects.toThrow();
});

it("recebe intimações de vários estados e ramos em uma única busca de OAB, sem restringir o tribunal", async () => {
  const courts = [...Object.values(courtGroups).flat(), "NOVO"];
  const get = vi.fn().mockResolvedValueOnce(
    response(
      courts.map((court, i) => ({
        ...item,
        id: i + 1,
        siglaTribunal: court,
        destinatarioadvogados: [
          { advogado: { numero_oab: "0001234", uf_oab: "PA" } },
        ],
      })),
    ),
  );
  const result = await lookup(
    { ...query, number_cnj: null, bar_number: "1234", bar_state: "PA" },
    get,
  );
  expect(get).toHaveBeenCalledTimes(1);
  const params = get.mock.calls[0][0].searchParams;
  expect(params.get("ufOab")).toBe("PA");
  expect([...params.keys()].some((k: string) => /tribunal/i.test(k))).toBe(
    false,
  );
  expect(result.rows.map((row) => row.court)).toEqual(courts);
});
