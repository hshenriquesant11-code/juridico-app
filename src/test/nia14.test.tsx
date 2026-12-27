import { it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { chronology, revisit, signal } from "../features/documents/chronology";
import { Chronology } from "../features/documents/TimelinePanel";
import { dossier } from "../features/documents/dossier";
it("ordena datas brasileiras e conserva a página e o documento", () => {
  const t = chronology([
    ["", "Assinatura em 12 de março de 2025."],
    ["Audiência em 29/02/2024."],
  ]);
  expect(t.rows.map((r) => [r.day, r.page, r.source, r.topic])).toEqual([
    ["2024-02-29", 1, 1, "Audiência"],
    ["2025-03-12", 2, 0, "Contrato"],
  ]);
});
it("ignora datas impossíveis ou ambíguas", () => {
  expect(
    chronology([["29/02/2025 31-04-2026 11/12/23 33 de maio de 2026"]]).rows,
  ).toHaveLength(0);
});
it("limita cada arquivo independentemente", () => {
  const t = chronology([["01/02/2026. ".repeat(400)], ["12/01/2022"]]);
  expect(t.partial).toBe(true);
  expect(t.rows.length).toBe(301);
  expect(t.rows[0].source).toBe(1);
});
it("respeita a separação processual na cronologia", () => {
  const d = dossier([
    ["1234567-89.2026.8.14.0001 21/03/2026"],
    ["1234567-89.2026.8.14.0002 22/03/2026"],
  ]);
  expect(d.blocked).toBe(true);
  expect(d.timeline.rows).toHaveLength(0);
});
const clip = (date: string) => ({
  file: "teste.pdf",
  page: 4,
  ocr: false,
  text:
    "A parte alega pagamento de horas extras em " +
    date +
    " conforme documento de ID 981.",
});
it("identifica datas diferentes no mesmo tema e ignora duplicatas", () => {
  const a = clip("13/01/2026"),
    b = clip("17/01/2026");
  const result = revisit([a], [a, b]);
  expect(result).toHaveLength(1);
  expect(result[0].kind).toBe("Datas diferentes");
  expect(signal(result[0].kind)).toBe("Informação divergente");
});
it("filtra menções sem ocultar a negativa no original", async () => {
  render(
    <Chronology
      data={chronology([
        ["Não houve pagamento em 13/02/2026. Audiência em 12/03/2026."],
      ])}
      pairs={[]}
      quote={(q) => <p>{q.text}</p>}
    />,
  );
  fireEvent.click(screen.getByText(/Linha do tempo/));
  await screen.findByText(/Não houve/);
  fireEvent.change(screen.getByLabelText("Filtrar cronologia"), {
    target: { value: "13/02" },
  });
  expect(screen.queryByText(/Audiência em/)).toBeNull();
  expect(screen.getByText(/Não houve/)).toBeVisible();
});
