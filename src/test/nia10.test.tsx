import { it, expect, vi } from "vitest";
import { screen, render, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NiaReview, type Context } from "../features/documents/NiaReview";
import {
  compare,
  crossCheck,
  interpret,
  evidence,
  marked,
} from "../features/documents/reviewText";
import { selectPage } from "../features/documents/niaSummary";
import {
  answer,
  clientDraft,
  suggestions,
} from "../features/documents/niaInsights";
import type {
  CaseRecord,
  TaskRecord,
} from "../repositories/operationalRepository";
import { readPdf } from "../features/documents/niaReader";
vi.mock("../repositories/documentRepository", () => ({
  getCaseDocumentSignedUrl: vi.fn(),
}));
vi.mock("../features/documents/niaReader", () => ({
  readPdf: vi.fn(),
  ReadError: class extends Error {},
}));
function doc(...texts: string[]) {
  return {
    texts,
    pages: texts.map((s, i) => selectPage(s, i + 1)),
    thin: [],
    failed: [],
    skipped: [],
  };
}
const first = doc(
  "Defiro o pedido. Prazo de 15 dias. Valor R$ 500,00.",
  "Texto removido.",
);
const second = doc(
  "Não defiro o pedido. Prazo de 10 dias. Valor R$ 900,00.",
  "Outra disposição.",
);
it("compara negação, prazo, valor e trechos exclusivos", () => {
  const changes = compare(first, second);
  expect(changes.map((c) => c.kind)).toEqual([
    "Alterado",
    "Alterado",
    "Alterado",
    "Retirado",
    "Incluído",
  ]);
  expect(changes[0].after?.page).toBe(1);
  expect(marked("Valor R$ 900,00.", "Valor R$ 500,00.")[1]).toContain("900,00");
  expect(marked("Não defiro o pedido.", "defiro o pedido.")[1]).toContain(
    "Não",
  );
});
it("ignora espaços mas preserva repetições, página e reordenação", () => {
  expect(compare(doc("Teste    A."), doc("Teste A."))).toEqual([]);
  expect(compare(doc("A. A."), doc("A."))[0].kind).toBe("Retirado");
  expect(compare(doc("A.", "B."), doc("B.", "A.")).map((x) => x.kind)).toEqual([
    "Deslocado",
    "Deslocado",
  ]);
  expect(compare(doc("A. B."), doc("B. A."))).toHaveLength(1);
});
it("marca pedidos, ressalvas e citações sem sugerir cumprimento automático", () => {
  const d = doc(
    "A autora requer pagamento em 30 dias. Ementa: intime-se a parte. Caso não entregue, sob pena de multa.",
  );
  expect(evidence(d, "Pedido da parte").total).toBe(1);
  expect(evidence(d, "Ressalva ou condição").total).toBe(1);
  expect(interpret("Não defiro o pedido.").map((i) => i.label)).toContain(
    "Negação",
  );
  expect(suggestions(doc(d.texts[0].split(" Ementa")[0]))).toEqual([]);
  expect(clientDraft(d.pages.flat())).toContain("O que foi pedido");
  expect(answer("Quais as ressalvas?", d)[0].text).toContain("sob pena");
  expect(answer("Qual pedido foi negado?", second)[0].text).toContain(
    "Não defiro",
  );
});
const cnj = "1234567-89.2026.8.14.0001";
const ref = doc("Intime-se a parte.", "Processo " + cnj);
it("identifica números com e sem pontuação e sinaliza divergências", () => {
  expect(crossCheck(ref, "12345678920268140001").note).toContain("pág. 2");
  expect(crossCheck(ref, cnj.replace("89", "98")).note).toContain(
    "não corresponde",
  );
  expect(crossCheck(ref, null).note).toContain("Sem número");
  expect(crossCheck(first, cnj).note).toContain("Não localizei");
});
it("seleciona apenas casos e tarefas do escritório e do vínculo fixo", async () => {
  const entry = {
    organization_id: "a",
    id: "case",
    stage: "archived",
    status: "closed",
    protocol_reference: cnj,
    benefit_type: "Caso correto",
  } as CaseRecord;
  const pending: TaskRecord = {
    id: "task-1",
    organization_id: "a",
    case_id: "case",
    client_id: null,
    title: "Revisar intimação",
    description: null,
    due_date: null,
    priority: "medium",
    status: "pending",
    created_at: "2026-12-30T00:00:00Z",
    updated_at: "2026-12-30T00:00:00Z",
  };
  const loadTasks = vi.fn().mockResolvedValue([
    pending,
    { ...pending, id: "task-2", title: "Conferir documentos" },
    { ...pending, id: "task-3", case_id: "other", title: "Outro caso" },
    {
      ...pending,
      id: "task-4",
      organization_id: "b",
      title: "Outro escritório",
    },
    { ...pending, id: "task-5", status: "completed", title: "Finalizada" },
  ]);
  const context: Context = {
    org: "a",
    fixed: "case",
    cases: [
      entry,
      { ...entry, id: "other", benefit_type: "Outro caso" },
      { ...entry, organization_id: "b", benefit_type: "Outro escritório" },
    ],
    loadTasks,
    documents: [],
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NiaReview
        context={context}
        report={ref}
        name="A"
        view="Contexto do caso"
      />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Revisar intimação")).toBeVisible();
  expect(screen.getByText("Conferir documentos")).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "Tarefas em aberto (2)" }),
  ).toBeVisible();
  expect(screen.getByLabelText("Processo para conferência")).toBeDisabled();
  expect(loadTasks).toHaveBeenCalledWith("case");
  expect(
    screen.queryByText(/Outro caso|Outro escritório|Finalizada/),
  ).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("arquivado");
});
it("não solicita tarefas sem caso autorizado", () => {
  const loadTasks = vi.fn();
  render(
    <NiaReview
      context={{ org: "a", cases: [], documents: [], loadTasks }}
      report={ref}
      name="A"
      view="Contexto do caso"
    />,
  );
  expect(loadTasks).not.toHaveBeenCalled();
});
it("abre e descarta a segunda leitura e sinaliza cobertura parcial", async () => {
  vi.mocked(readPdf).mockResolvedValue({ ...second, thin: [2] });
  render(<NiaReview report={first} name="A" view="Comparar PDFs" />);
  fireEvent.change(screen.getByLabelText("Segundo PDF do dispositivo"), {
    target: { files: [new File(["test"], "B.pdf")] },
  });
  expect(await screen.findByText("B · B.pdf")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Comparação parcial");
  expect(screen.getAllByText("Alterado")).toHaveLength(3);
  fireEvent.click(screen.getByText("Inverter versões"));
  expect(screen.getByText("Anterior · B")).toBeVisible();
  expect(screen.getByText("Nova · A")).toBeVisible();
  fireEvent.click(screen.getByText("Remover segundo PDF"));
  expect(screen.queryByText("B · B.pdf")).toBeNull();
});

it("envia apenas os textos ao worker, cancela e permite repetir", async () => {
  const terminate = vi.fn(),
    post = vi.fn();
  class LocalWorker {
    postMessage = post;
    terminate = terminate;
  }
  vi.stubGlobal("Worker", LocalWorker);
  try {
    vi.mocked(readPdf).mockResolvedValue(second);
    const pages = ["Cláusula. ".repeat(10000)];
    const app = render(
      <NiaReview
        report={{ ...first, texts: pages, source: new Blob(["file"]) }}
        name="A"
        view="Comparar PDFs"
      />,
    );
    fireEvent.change(screen.getByLabelText("Segundo PDF do dispositivo"), {
      target: { files: [new File(["test"], "B.pdf")] },
    });
    fireEvent.click(await screen.findByText("Cancelar comparação"));
    expect(post).toHaveBeenCalledWith([pages, second.texts]);
    expect(terminate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Repetir comparação"));
    expect(post).toHaveBeenCalledTimes(2);
    app.unmount();
    expect(terminate).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
