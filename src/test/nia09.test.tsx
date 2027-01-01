import { expect, it, vi, afterEach } from "vitest";
import { screen, render, fireEvent, within } from "@testing-library/react";
import {
  answer,
  clientDraft,
  suggestions,
} from "../features/documents/niaInsights";
import { selectPage, summarize } from "../features/documents/niaSummary";
import { rank } from "../features/documents/niaRank";
import { NiaTools } from "../features/documents/NiaTools";
import { ScanPanel } from "../features/documents/ScanPanel";
afterEach(() => vi.unstubAllGlobals());
const texts = [
  "Não defiro o pedido de R$ 800,00.",
  "",
  "A parte deverá apresentar documentos no prazo de 15 dias úteis.",
];
const report = {
  texts,
  pages: texts.map((text, n) => selectPage(text, n + 1)),
  failed: [],
  thin: [],
  skipped: [2],
};
const overview = summarize(report.pages);
it("responde com texto original e página, preservando negações e sem inventar dados", () => {
  for (const [q, page] of [
    ["O que foi decidido?", 1],
    ["Qual é o prazo?", 3],
    ["Quais os valores?", 1],
    ["O que preciso fazer?", 3],
  ] as const) {
    expect(answer(q, report)[0]).toMatchObject({ page, text: texts[page - 1] });
  }
  expect(answer("Há testemunha?", report)).toEqual([]);
  expect(answer("qual o prazo para recurso?", report)).toEqual([]);
  expect(
    answer("Onde consta a perícia?", {
      ...report,
      texts: ["Lembrete. A perícia foi marcada."],
    })[0].text,
  ).toContain("perícia");
});
it("rascunho traz as fontes e conserva a negativa", () => {
  const draft = clientDraft(overview);
  expect(draft).toContain("Não defiro");
  expect(draft).not.toContain("significa aceitar");
  expect(draft).toContain("precisa apresentar documentos em 15 dias úteis");
  expect(draft).toContain("pág. 3");
  expect(suggestions(report).some((s) => s.source.page === 3)).toBe(true);
});
it("IA local só pode ordenar trechos existentes", async () => {
  const prompt = vi
    .fn()
    .mockResolvedValueOnce("2")
    .mockResolvedValueOnce("O prazo é de 90 dias.");
  const destroy = vi.fn();
  const model = {
    availability: vi.fn().mockResolvedValue("available"),
    create: vi.fn().mockResolvedValue({ prompt, destroy }),
  };
  vi.stubGlobal("LanguageModel", model);
  const picks = answer("Qual é o prazo?", {
    ...report,
    texts: ["Prazo de dez dias.", "Em 15 dias úteis."],
  });
  const signal = new AbortController().signal;
  const same = [picks[0], { ...picks[0], page: 42 }];
  expect(await rank("prazo", same, signal)).toBe(same);
  expect(model.create).not.toHaveBeenCalled();
  expect((await rank("prazo", picks, signal))[0]).toBe(picks[1]);
  expect(await rank("prazo", picks, signal)).toEqual(picks);
  expect(destroy).toHaveBeenCalledTimes(2);
  model.availability.mockResolvedValue("downloadable");
  expect(await rank("prazo", picks, signal)).toBe(picks);
  expect(model.create).toHaveBeenCalledTimes(2);
});
it("mantém a sugestão local quando não há permissão de criação", () => {
  render(<NiaTools overview={overview} report={report} view="Tarefas" />);
  expect(screen.queryByText("Revisar tarefa")).toBeNull();
  expect(screen.getByText(/é necessário acesso/)).toBeVisible();
});
it("exige confirmação, vincula o caso, permite data vazia e impede duplicação", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  render(
    <NiaTools
      overview={overview}
      report={report}
      view="Tarefas"
      options={{ save, fixed: "abc", cases: [{ name: "fictício", id: "abc" }] }}
    />,
  );
  const first = screen.getAllByText("Revisar tarefa")[0];
  fireEvent.click(first);
  const area = within(first.parentElement!);
  expect(area.getByLabelText("Caso vinculado")).toBeDisabled();
  const button = area.getByText("Confirmar criação");
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(await screen.findByText("Tarefa criada.")).toBeVisible();
  expect(save).toHaveBeenCalledOnce();
  expect(save).toHaveBeenCalledWith(
    "abc",
    "Conferir a providência solicitada",
    "",
  );
});
it("limita o OCR a doze páginas consecutivas", () => {
  const apply = vi.fn();
  render(
    <ScanPanel
      report={{
        ...report,
        pages: Array.from({ length: 20 }, () => []),
        skipped: [1],
      }}
      apply={apply}
    />,
  );
  fireEvent.change(screen.getByLabelText("Até"), { target: { value: "13" } });
  fireEvent.click(screen.getByText("Executar OCR"));
  expect(screen.getByText(/Selecione de 1 a 12/)).toBeInTheDocument();
  expect(apply).not.toHaveBeenCalled();
});
