import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import {
  dossier,
  querySession,
  sameNumbers,
} from "../features/documents/dossier";
import { generateDraft } from "../features/documents/argumentDraft";
import { NiaReview, type Context } from "../features/documents/NiaReview";
import { readPdf } from "../features/documents/niaReader";
import {
  getCaseDocumentSignedUrl,
  type CaseDocumentRecord,
} from "../repositories/documentRepository";
vi.mock("../repositories/documentRepository", () => ({
  getCaseDocumentSignedUrl: vi.fn(),
}));
vi.mock("../features/documents/niaReader", () => ({
  readPdf: vi.fn(),
  ReadError: class extends Error {},
}));
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
const a = "A autora requer o pagamento de horas extras no documento de ID 981.";
const b =
  "A empresa contesta a jornada extraordinária em razão do laudo de ID 981.";
const c = "Indefiro as horas extras conforme o documento de ID 981.";
const d =
  "O comprovante de horas extras de ID 981 cobre o intervalo em discussão.";
const source = (...texts: string[]) => ({
  texts,
  pages: texts.map(() => []),
  skipped: [],
  thin: [],
  failed: [],
});
const docs = [a, b, c, d].map((line, n) => ({
  name: "Teste" + n + ".pdf",
  texts: ["Capa", line, "Alega que o aluguel está em aberto."],
}));
const processId = "1234567-89.2026.8.14.0001";
const other = processId.replace("89", "19");
const pdf = (n: number) => new File(["teste"], "Fonte" + n + ".pdf");
const base = source(a);
it("examina todos os pares, inclusive os que não envolvem o principal, e reúne referências por fonte", () => {
  const map = dossier(docs.map((doc) => doc.texts));
  expect(map.pairs).toHaveLength(6);
  expect(map.pairs.some((p) => p.a === 1 && p.b === 2 && p.count)).toBe(true);
  const id = map.clusters.find((c) => c.topic === "ID 981");
  expect(id?.quotes.map((q) => [q.source, q.point.page])).toEqual([
    [0, 2],
    [1, 2],
    [2, 2],
    [3, 2],
  ]);
  expect(map.unverified).toBe(true);
  expect(dossier([a, b, c, d, a, b].map((t) => [t])).pairs).toHaveLength(15);
});
it("não une referências sem uma interseção comum de processos", () => {
  expect(
    sameNumbers([new Set(["a", "b"]), new Set(["a"]), new Set(["b"])]),
  ).toBe(false);
  expect(
    dossier([
      [a, processId],
      [b, processId, other],
      [c, other],
    ]),
  ).toMatchObject({ blocked: true, pairs: [], clusters: [] });
  expect(
    dossier([
      [a, processId],
      [b, processId.replace(/\D/g, "")],
    ]),
  ).toMatchObject({ blocked: false, unverified: false });
});
it("lembra o assunto entre perguntas e troca para uma nova matéria sem misturar as fontes", () => {
  const initial = querySession("O que foi pedido sobre horas extras?", docs);
  expect(initial.matches.map((m) => m.source)).toEqual([0]);
  const reply = querySession("E na defesa?", docs, initial.focus);
  expect(reply.follow).toBe(true);
  expect(reply.matches[0]).toMatchObject({ source: 1, text: b, page: 2 });
  const decision = querySession("E a decisão?", docs, reply.focus);
  expect(decision.matches[0]).toMatchObject({ source: 2, text: c, page: 2 });
  const next = querySession(
    "O que dizem sobre o aluguel?",
    docs,
    decision.focus,
  );
  expect(next.follow).toBe(false);
  expect(next.matches.every((m) => m.page === 3)).toBe(true);
  expect(next.matches).toHaveLength(4);
});
it("mantém o PDF escolhido, identifica arquivo ausente e evita completar com outro texto", () => {
  const f = querySession("O que diz o PDF C sobre horas extras?", docs);
  expect(f.matches.map((m) => m.source)).toEqual([2]);
  expect(
    querySession("E o que foi negado?", docs, f.focus).matches[0].text,
  ).toBe(c);
  expect(querySession("E no PDF F?", docs, f.focus)).toMatchObject({
    invalid: true,
    matches: [],
  });
  expect(querySession("Qual o prazo para depósito?", docs).matches).toEqual([]);
  expect(querySession("Qual o prazo?", docs).matches).toEqual([]);
});
it("só inclui os trechos selecionados na síntese do dispositivo", async () => {
  const points = dossier(docs.map((doc) => doc.texts))
    .clusters.find((c) => c.topic === "ID 981")!
    .quotes.map((q) => q.point);
  const draft =
    "As horas extras são discutidas no laudo e no pedido da autora. Que período foi documentado?";
  const prompt = vi.fn().mockResolvedValue(draft);
  const destroy = vi.fn();
  vi.stubGlobal("LanguageModel", {
    create: vi.fn().mockResolvedValue({ prompt, destroy }),
  });
  expect(
    await generateDraft(
      points,
      { language: "pt", download: false },
      new AbortController().signal,
    ),
  ).toBe(draft);
  for (const line of [a, b, c, d])
    expect(prompt.mock.calls[0][0]).toContain(line);
  expect(prompt.mock.calls[0][0]).not.toContain("aluguel");
  expect(destroy).toHaveBeenCalledTimes(1);
});
it("limita a seis fontes, lê uma por vez e não envia os arquivos locais", async () => {
  let count = 0;
  vi.mocked(readPdf).mockImplementation(async () => {
    count++;
    expect(count).toBe(1);
    await Promise.resolve();
    count--;
    return source(b);
  });
  render(
    <NiaReview
      view="Dossiê"
      name="Inicial.pdf"
      report={base}
      initial={[1, 2, 3, 4, 5, 6].map(pdf)}
    />,
  );
  expect(await screen.findByText(/Limite de seis PDFs/)).toBeVisible();
  expect(readPdf).toHaveBeenCalledTimes(5);
  expect(getCaseDocumentSignedUrl).not.toHaveBeenCalled();
  expect(screen.getByText("F · Fonte5.pdf")).toBeVisible();
});
it("continua o lote após falha, descarta duplicado e recusa PDF de outro processo", async () => {
  vi.mocked(readPdf)
    .mockResolvedValueOnce(source(b, other))
    .mockRejectedValueOnce(Error("internal"))
    .mockResolvedValueOnce(source(c, processId));
  const valid = pdf(3);
  render(
    <NiaReview
      view="Dossiê"
      name="petição"
      report={source(a, processId)}
      initial={[pdf(1), pdf(2), valid, valid]}
    />,
  );
  expect(await screen.findByText("B · Fonte3.pdf")).toBeVisible();
  expect(screen.queryByText(/internal/)).toBeNull();
  expect(screen.getByText(/Número de processo diferente/)).toBeVisible();
  expect(screen.getByText(/Já adicionado/)).toBeVisible();
  expect(readPdf).toHaveBeenCalledTimes(3);
});
const saved = {
  id: "b",
  organization_id: "org",
  status: "available",
  case_id: "case",
  client_id: "client",
  storage_path: "path",
  mime_type: "application/pdf",
  original_name: "FonteB.pdf",
  created_at: "2026-12-26",
} as CaseDocumentRecord;
const context: Context = {
  org: "org",
  fixed: "case",
  client: "client",
  cases: [],
  documents: [saved],
};
const ui = (view: string, ctx: Context = context) => (
  <NiaReview view={view} context={ctx} report={base} name="Principal.pdf" />
);
it("filtra por escritório, cliente e caso e encerra a leitura quando o acesso desaparece", async () => {
  vi.mocked(getCaseDocumentSignedUrl).mockResolvedValue("url");
  vi.mocked(readPdf).mockImplementation(() => new Promise(() => {}));
  const hidden = [
    { organization_id: "outra" },
    { status: "pending" },
    { client_id: "outro" },
    { case_id: "outro" },
    { mime_type: "image/png" },
  ].map((p, i) => ({
    ...saved,
    ...p,
    id: String(i),
    original_name: "Restrito" + i,
  })) as CaseDocumentRecord[];
  const app = render(
    ui("Dossiê", { ...context, documents: [saved, ...hidden] }),
  );
  expect(screen.queryByText(/Restrito/)).toBeNull();
  fireEvent.click(screen.getByLabelText(/FonteB.pdf/));
  fireEvent.click(screen.getByText(/Adicionar selecionados/));
  await waitFor(() => expect(readPdf).toHaveBeenCalledTimes(1));
  const signal = vi.mocked(readPdf).mock.calls[0][1];
  app.rerender(ui("Dossiê", { ...context, documents: [] }));
  expect(signal.aborted).toBe(true);
  expect(screen.getByText(/não está mais disponível/)).toBeVisible();
});
async function ask(q: string) {
  const area = screen.getByRole("region", { name: "Perguntas locais" });
  fireEvent.change(within(area).getByRole("textbox"), { target: { value: q } });
  fireEvent.click(within(area).getByText("Perguntar"));
  await within(area).findByRole("heading", { name: q });
}
it("preserva conversa e trechos ao alternar abas, apaga ao remover fonte, não usa armazenamento", async () => {
  const store = vi.spyOn(Storage.prototype, "setItem");
  try {
    vi.mocked(readPdf).mockResolvedValue(source(b));
    const app = render(ui("Perguntar à NIA"));
    fireEvent.change(screen.getByLabelText("PDFs do dispositivo"), {
      target: { files: [pdf(1)] },
    });
    await screen.findByText("B · Fonte1.pdf");
    await ask("O que foi pedido sobre horas extras?");
    fireEvent.click(screen.getByText("Fixar na memória"));
    app.rerender(ui("Dossiê"));
    expect(screen.getByText(/Trechos fixados/)).toBeVisible();
    app.rerender(ui("Perguntar à NIA"));
    await ask("E na defesa?");
    expect(screen.getByText("“" + b + "”")).toBeVisible();
    fireEvent.click(screen.getByText("Remover segundo PDF"));
    expect(screen.queryByRole("heading", { name: "E na defesa?" })).toBeNull();
    expect(screen.getByText(/0\/8 perguntas/)).toBeVisible();
    expect(store).not.toHaveBeenCalled();
  } finally {
    store.mockRestore();
  }
});
it("limpa as últimas oito perguntas sob demanda e não retoma o tema após fechar", async () => {
  const app = render(ui("Perguntar à NIA"));
  for (let i = 0; i < 9; i++) await ask("Horas extras? " + i);
  expect(screen.queryByText("Horas extras? 0")).toBeNull();
  expect(screen.getByText(/8\/8 perguntas/)).toBeVisible();
  fireEvent.click(screen.getByText("Limpar memória"));
  expect(screen.queryByText("Horas extras? 8")).toBeNull();
  await ask("O que foi pedido sobre horas extras?");
  app.unmount();
  render(ui("Perguntar à NIA"));
  expect(screen.getByText(/0\/8 perguntas/)).toBeVisible();
  expect(screen.queryByText(/Assunto em memória/)).toBeNull();
});
