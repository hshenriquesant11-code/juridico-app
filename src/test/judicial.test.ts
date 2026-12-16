import { it, expect, vi } from "vitest";
import {
  listInstitution,
  indexedMoves,
  enabledChannels,
  deliver,
} from "../../supabase/functions/_shared/judicial";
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
it("consulta o índice comercial apenas com uma chave e não replica o teor", async () => {
  const get = vi.fn().mockResolvedValueOnce(
    json({
      items: [
        { id: 12, tipo: "Juntada", data: "2026-12-01", conteudo: "segredo" },
      ],
    }),
  );
  await expect(indexedMoves("00000011020268140001", "", get)).rejects.toThrow();
  expect(await indexedMoves("00000011020268140001", "credencial", get)).toEqual(
    [
      {
        provider: "escavador",
        provider_id: "12",
        movement_day: "2026-12-01",
        summary: "Juntada",
      },
    ],
  );
  expect(get).toHaveBeenCalledTimes(1);
});
it("desabilita canais sem provedores e limita os dados enviados", async () => {
  expect(enabledChannels(() => undefined)).toEqual([]);
  const config: Record<string, string> = {
    NEKA_RESEND_KEY: "key",
    NEKA_RESEND_FROM: "example@example.test",
    NEKA_WA_TOKEN: "token",
    NEKA_WA_VERSION: "v25.0",
    NEKA_WA_PHONE_ID: "1234",
    NEKA_WA_TEMPLATE: "neka_aviso",
  };
  const env = (key: string) => config[key];
  const send = vi
    .fn()
    .mockResolvedValueOnce(json({ id: "ok" }))
    .mockResolvedValueOnce(json({ messages: [{ id: "a" }] }));
  await deliver(
    { alert_id: "1", medium: "email", topic: "notice" },
    "a@example.test",
    env,
    send,
  );
  await deliver(
    { alert_id: "2", medium: "whatsapp", topic: "deadline" },
    "5593999999999",
    env,
    send,
  );
  expect(send.mock.calls[0][1].headers["Idempotency-Key"]).toBe("judicial/1");
  expect(JSON.parse(send.mock.calls[1][1].body).template).toEqual({
    name: "neka_aviso",
    language: { code: "pt_BR" },
  });
  expect(JSON.stringify(send.mock.calls)).not.toContain("00000011020268140001");
});
