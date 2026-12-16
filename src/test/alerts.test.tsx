import { it, expect, vi, afterEach } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { phoneBR } from "../features/djen/phoneBR";
import { renderApp } from "./renderApp";
import { lookup } from "../../supabase/functions/_shared/djen";
import {
  deliveryChannels,
  deliver,
} from "../../supabase/functions/_shared/judicial";
afterEach(() => vi.unstubAllGlobals());
it("normaliza DDD e celular sem aceitar número incompleto ou internacional", () => {
  expect(phoneBR("(93) 99999-1111")).toBe("+5593999991111");
  expect(phoneBR("+55 55 99999 1111")).toBe("+5555999991111");
  for (const v of ["1199", "+1 1234567890", "(11) 2222-3333", "x11987654321"])
    expect(phoneBR(v)).toBe("");
});
it("separa as publicações de distribuição das intimações sem levar o texto", async () => {
  const n = "00000011020268140001",
    day = "2026-12-15";
  const item = {
    numero_processo: n,
    meio: "D",
    tipoComunicacao: "Lista de distribuição",
    siglaTribunal: "TRT8",
    data_disponibilizacao: day,
    id: 1,
    ativo: true,
    texto: "texto sensível",
  };
  const request = async () => Response.json({ count: 1, items: [item] });
  const base = { start_day: day, end_day: day };
  const r = await lookup({ ...base, number_cnj: n }, request);
  expect(r.rows).toHaveLength(0);
  expect(r.actions).toEqual([
    {
      source_id: "1",
      kind: "Distribuição",
      available_on: day,
      canceled: false,
    },
  ]);
  expect(
    (
      await lookup(
        { ...base, number_cnj: null, bar_number: "123", bar_state: "PA" },
        request,
      )
    ).actions,
  ).toHaveLength(0);
});
it("exige escolha válida e não permite autorizar um canal inativo", async () => {
  const u = userEvent.setup();
  renderApp("/intimacoes");
  await u.click(await screen.findByText("Escolher o que quero receber"));
  expect(
    await screen.findByRole("checkbox", {
      name: /Autorizo avisos por WhatsApp/,
    }),
  ).toBeDisabled();
  await u.click(screen.getByLabelText(/Somente os casos/));
  expect(screen.getByText("Salvar meus avisos")).toBeDisabled();
  await u.click(screen.getByLabelText(/Todo o escritório/));
  expect(screen.getByText("Salvar meus avisos")).toBeEnabled();
});
it("não libera envios externos pela simples presença das chaves", async () => {
  const env = (s: string) =>
    (
      ({
        NEKA_RESEND_FROM: "avisos@example.test",
        NEKA_RESEND_KEY: "dummy",
      }) as Record<string, string>
    )[s];
  expect(deliveryChannels(env)).toEqual([]);
  const send = vi.fn().mockResolvedValue(Response.json({ id: "ok" }));
  await deliver(
    { topic: "test", medium: "email", alert_id: "teste" },
    "teste@example.test",
    env,
    send,
  );
  const sent = JSON.parse(send.mock.calls[0][1].body);
  expect(sent.text).toContain("teste autorizado");
  expect(sent.text).not.toContain("prazo");
});
