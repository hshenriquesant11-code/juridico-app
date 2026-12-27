import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ProcessNotebook } from "../features/documents/ProcessNotebook";
import {
  readMemory,
  saveMemory,
  deleteMemory,
  buildPayload,
  type Archive,
} from "../features/documents/processMemory";
import { NiaReview, type Context } from "../features/documents/NiaReview";
import { querySession } from "../features/documents/dossier";
import { buildMap } from "../features/documents/argumentMap";
import { reading } from "../features/documents/reading";
import type { CaseRecord } from "../repositories/operationalRepository";

vi.mock("../features/documents/processMemory", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../features/documents/processMemory")
  >()),
  readMemory: vi.fn(),
  saveMemory: vi.fn(),
  deleteMemory: vi.fn(),
}));
afterEach(() => vi.resetAllMocks());
const user = "user";
const org = "a";
const cnj = "1234567-89.2026.8.14.0001";
const cases = ["a", "b"].map(
  (id) =>
    ({
      id,
      organization_id: org,
      benefit_type: "Processo " + id,
      client_id: "c",
      protocol_reference: cnj,
    }) as CaseRecord,
);
const scope = { user_id: user, organization_id: org, case_id: "a" };
const focus = { intent: "pedido", terms: ["horas", "extras"], target: 2 };
const saved: Archive = {
  revision: "versao-1",
  payload: buildPayload({
    note: "Testar vínculo",
    questions: ["Há horas extras?"],
    quotes: [],
    focus,
  }),
};
const open = () =>
  fireEvent.click(screen.getByText("Memória privada por processo"));
const book = (fixed = "a") => (
  <ProcessNotebook cases={cases} fixed={fixed} org={org} user={user} />
);
const memory = vi.mocked(readMemory);
it("apenas guarda os dados permitidos, sem a posição do arquivo, e limita o tamanho", () => {
  expect(saved.payload.focus).toEqual({
    terms: ["horas", "extras"],
    intent: "pedido",
  });
  expect(() =>
    buildPayload({ ...saved.payload, note: "x".repeat(2001) }),
  ).toThrow();
  expect(() =>
    buildPayload({
      ...saved.payload,
      quotes: Array(13).fill({ file: "a", page: 1, text: "teste", ocr: false }),
    }),
  ).toThrow();
  expect(() =>
    buildPayload({ ...saved.payload, questions: Array(9).fill("x") }),
  ).toThrow();
});
it("salva por escolha, reabre em outra sessão e apaga com confirmação", async () => {
  memory.mockResolvedValueOnce(null).mockResolvedValueOnce(saved);
  vi.mocked(saveMemory).mockResolvedValue(saved);
  const a = render(book());
  expect(memory).not.toHaveBeenCalled();
  open();
  const input = await screen.findByLabelText("Minha nota");
  expect(memory).toHaveBeenCalledWith(scope, expect.any(AbortSignal));
  fireEvent.change(input, { target: { value: saved.payload.note } });
  expect(saveMemory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Salvar memória"));
  await screen.findByText("Memória salva neste processo.");
  expect(saveMemory).toHaveBeenCalledWith(
    scope,
    expect.objectContaining({
      questions: [],
      quotes: [],
      note: saved.payload.note,
    }),
    undefined,
  );
  a.unmount();
  render(book());
  open();
  await screen.findByDisplayValue(saved.payload.note);
  fireEvent.click(screen.getByText("Excluir memória"));
  expect(deleteMemory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirmar exclusão"));
  await screen.findByText("Memória excluída.");
  expect(deleteMemory).toHaveBeenCalledWith(scope, saved.revision);
  expect(screen.queryByDisplayValue(saved.payload.note)).toBeNull();
});
it("cancela a leitura anterior na troca de caso e omite o caderno ao perder permissão", async () => {
  memory
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(null);
  const app = render(book());
  open();
  await screen.findByText("Consultando memória…");
  app.rerender(book("b"));
  await screen.findByLabelText("Minha nota");
  expect(memory.mock.calls[0][1].aborted).toBe(true);
  expect(memory.mock.calls[1][0].case_id).toBe("b");
  app.rerender(<ProcessNotebook org="outro" cases={cases} user={user} />);
  expect(screen.queryByText("Memória privada por processo")).toBeNull();
});
it("bloqueia vínculo divergente e preserva edições locais em conflito", async () => {
  memory.mockResolvedValue(saved);
  vi.mocked(saveMemory).mockRejectedValue(Error());
  const app = render(
    <ProcessNotebook
      cases={cases}
      org={org}
      user={user}
      fixed="a"
      numbers={[new Set(["outro"])]}
    />,
  );
  open();
  expect(await screen.findByText(/diverge do PDF/)).toBeVisible();
  expect(memory).not.toHaveBeenCalled();
  app.rerender(book());
  const input = await screen.findByLabelText("Minha nota");
  fireEvent.change(input, { target: { value: "Alterado" } });
  fireEvent.click(screen.getByText("Salvar memória"));
  await screen.findByText(/Não foi possível gravar/);
  expect(input).toHaveValue("Alterado");
  expect(saveMemory).toHaveBeenCalledWith(
    scope,
    expect.anything(),
    saved.revision,
  );
});
it("retoma o tema salvo em PDFs diferentes sem reaproveitar a letra da fonte", async () => {
  memory.mockResolvedValue(saved);
  const change = vi.fn();
  const context: Context = { user, org, cases, fixed: "a", documents: [] };
  const sentence = "A reclamada contesta a jornada extraordinária.";
  const report = {
    pages: [[]],
    texts: [sentence + " O réu contesta o aluguel."],
    failed: [],
    skipped: [],
    thin: [],
  };
  render(
    <NiaReview
      context={context}
      report={report}
      change={change}
      name="defesa.pdf"
      view="Perguntar à NIA"
    />,
  );
  open();
  fireEvent.click(await screen.findByText(/Retomar assunto/));
  expect(change).toHaveBeenCalledWith("Perguntar à NIA");
  const area = within(screen.getByRole("region", { name: "Perguntas locais" }));
  fireEvent.click(area.getByText("E na defesa?"));
  await area.findByText("“" + sentence + "”");
  expect(area.queryByText(/contesta o aluguel/)).toBeNull();
  fireEvent.click(area.getByText("Fixar na memória"));
  expect(saveMemory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Incluir trechos fixados/));
  fireEvent.click(screen.getByLabelText(/Incluir perguntas desta/));
  vi.mocked(saveMemory).mockResolvedValue(saved);
  fireEvent.click(screen.getByText("Salvar memória"));
  await screen.findByText("Memória salva neste processo.");
  expect(saveMemory).toHaveBeenCalledWith(
    scope,
    expect.objectContaining({
      questions: ["E na defesa?", "Há horas extras?"],
      quotes: [{ text: sentence, file: "defesa.pdf", page: 1, ocr: false }],
    }),
    saved.revision,
  );
});
it("separa pedido, alegação e citação de uma decisão que contém ressalva", () => {
  const texts = [
    "Requer que seja julgado procedente o pedido de BPC.",
    "Ementa: defiro o BPC.",
    "A defesa sustenta que o BPC é improcedente.",
    "Indefiro o benefício de prestação continuada, salvo nova prova.",
  ];
  const found = querySession("Qual a decisão sobre o BPC?", [
    { name: "caso.pdf", texts },
  ]);
  expect(found.matches.map((m) => m.page)).toEqual([4]);
  expect(reading(texts[3])).toMatchObject({
    refused: true,
    granted: false,
    condition: true,
  });
  expect(
    buildMap([
      "Requer o vínculo de emprego.",
      "Indefiro o vínculo empregatício.",
    ]).links[0]?.kind,
  ).toBe("Pedido e decisão");
});
it("distingue dispensa de ordem e mantém parte, condição e duração sem projetar uma data", () => {
  const order =
    "Intime-se a parte autora para juntar documentos em 15 dias úteis, sob pena de multa.";
  expect(reading(order)).toMatchObject({
    actor: "parte autora",
    duration: "15 dias úteis",
    condition: true,
    measure: true,
  });
  const result = querySession("O que fazer?", [
    {
      name: "ato.pdf",
      texts: [
        "Não intime a autora.",
        "A autora requer que se intime a reclamada.",
        order,
      ],
    },
  ]);
  expect(result.matches.map((m) => m.page)).toEqual([3]);
});
it("distingue negação e alcance parcial", () => {
  expect(reading("Não defiro o pedido.")).toMatchObject({
    granted: false,
    refused: true,
    ruling: true,
  });
  expect(reading("Dou parcial provimento ao recurso.")).toMatchObject({
    split: true,
    ruling: true,
  });
  expect(reading("Defiro a perícia e indefiro a prova oral.").label).toContain(
    "distintos",
  );
});
