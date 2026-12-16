import { it, expect } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderApp } from "./renderApp";
import { lookup } from "../../supabase/functions/_shared/djen";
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
    screen.queryByRole("checkbox", { name: /Autorizo avisos/ }),
  ).toBeNull();
  expect(screen.queryByText("Enviar código por SMS")).toBeNull();
  await u.click(screen.getByLabelText(/Somente os casos/));
  expect(screen.getByText("Salvar meus avisos")).toBeDisabled();
  await u.click(screen.getByLabelText(/Todo o escritório/));
  expect(screen.getByText("Salvar meus avisos")).toBeEnabled();
});
