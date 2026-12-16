import { it, expect, vi } from "vitest";
import { listInstitution } from "../../supabase/functions/_shared/judicial";
const config = {
  org: "a",
  user: "u",
  clientId: "test",
  secret: "test",
  cpf: "00000000000",
  tenant: "00000000-0000-4000-8000-000000000000",
};
const json = (data: unknown) => new Response(JSON.stringify(data));
it("vincula credenciais ao usuário e escritório antes de sair da NEKA", async () => {
  const get = vi.fn();
  for (const [o, u] of [
    ["b", "u"],
    ["a", "other"],
  ])
    await expect(
      listInstitution(config, o, u, new Date(), get),
    ).rejects.toThrow();
  expect(get).not.toHaveBeenCalled();
});
it("consulta somente a lista de homologação sem abrir links ou repassar dados restritos", async () => {
  const get = vi
    .fn()
    .mockResolvedValueOnce(json({ access_token: "token" }))
    .mockResolvedValueOnce(
      json({
        data: [
          { segredoJustica: true },
          {
            segredoJustica: false,
            numeroComunicacao: "ABC",
            dataComunicacao: "2026-12-16T09:00:00",
            status: "EM_CURSO",
            assunto: "privado",
            linksDocumentos: ["https://invalid.test/inteiro-teor"],
          },
        ],
      }),
    );
  const data = await listInstitution(
    config,
    "a",
    "u",
    new Date("2026-12-16"),
    get,
  );
  expect(data).toEqual({
    restricted: 1,
    rows: [{ id: "ABC", date: "2026-12-16", status: "EM_CURSO" }],
    limit: 50,
  });
  expect(get).toHaveBeenCalledTimes(2);
  expect(new URL(get.mock.calls[1][0]).pathname).toBe(
    "/domicilio-eletronico-hml/api/v1/comunicacoes",
  );
  expect(get.mock.calls[1][1].headers["On-behalf-Of"]).toBe(config.cpf);
});
