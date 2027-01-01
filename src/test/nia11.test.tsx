import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ArgumentPanel } from "../features/documents/ArgumentPanel";
import { buildMap } from "../features/documents/argumentMap";
import {
  checkDraft,
  draftRoute,
  generateDraft,
} from "../features/documents/argumentDraft";
import { NiaReview } from "../features/documents/NiaReview";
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
const a = "A autora requer pagamento de horas extras aos domingos.";
const b = "A empresa contesta a jornada extraordinária aos domingos.";
const pair = buildMap([a], [b]).links[0];
const draft =
  "O pagamento de horas extras aos domingos é contestado pela empresa. Quais registros documentam a jornada?";
const doc = (...texts: string[]) => ({
  texts,
  pages: texts.map(() => []),
  failed: [],
  thin: [],
  skipped: [],
});
const route = { language: "pt" as const, download: false };
afterEach(() => vi.unstubAllGlobals());

it("liga nomenclaturas distintas sem confundir contraponto com uma decisão", () => {
  expect(pair.kind).toBe("Possível oposição");
  expect(pair.shared).toContain("horas extras");
  expect(pair.left.roles).toEqual(["Pedido"]);
  expect(pair.right.roles).toEqual(["Contraponto"]);
  expect(pair.right.text).toBe(b);
});
it("distingue uma ementa citada de um dispositivo e preserva a ressalva e a negação", () => {
  const result = buildMap([
    "Requer o reconhecimento do vínculo de emprego.",
    "Ementa: indefiro o vínculo empregatício, salvo nova prova.",
  ]);
  expect(result.links[0].kind).toBe("Pedido e menção indireta");
  expect(result.links[0].right).toMatchObject({
    doc: "A",
    page: 2,
    caveats: ["Negação", "Condição ou ressalva", "Possível citação"],
  });
});
it("não usa linguagem processual genérica como prova de relação", () => {
  expect(
    buildMap(
      ["A autora requer a medida nos autos."],
      ["A autora contesta a cobrança nos autos."],
    ).links,
  ).toEqual([]);
  expect(buildMap([a], ["O laudo apresenta uma fratura."]).links).toEqual([]);
  expect(buildMap([" "]).points).toEqual([]);
});
it("associa IDs, referências normativas completas e evita colisões entre códigos", () => {
  expect(
    buildMap(
      ["O laudo de ID 981 é inconclusivo."],
      ["Alega omissão no documento de ID 981."],
    ).links[0].shared,
  ).toContain("ID 981");
  const x = "Com fundamento no art. 373 do CPC.";
  expect(
    buildMap([x], ["Nos termos do artigo 373, I, do CPC."]).links[0].shared,
  ).toContain("art. 373 CPC");
  expect(
    buildMap([x], ["Nos termos do artigo 373 do CPP."]).links,
  ).toHaveLength(0);
});
it("realça divergência de montantes e não trata mera formatação como diferença", () => {
  const amount = "Requer indenização por danos morais de R$ 5.000,00.";
  const other = "Alega abalo moral de R$ 3000.";
  expect(buildMap([amount], [other]).links[0].kind).toBe("Valores diferentes");
  expect(
    buildMap([amount], [other.replace("3000", "5000")]).links[0].kind,
  ).not.toBe("Valores diferentes");
  const date = "Alega início do contrato de trabalho em 1/3/2025.";
  expect(
    buildMap([date], [date.replace("1/3", "01-03")]).links[0].kind,
  ).not.toBe("Datas diferentes");
  expect(buildMap([date], [date.replace("1/3", "01-04")]).links[0].kind).toBe(
    "Datas diferentes",
  );
});
it("restringe o confronto a processos compatíveis e sinaliza múltiplas referências", () => {
  const cnj = "1234567-89.2026.8.14.0001";
  const other = cnj.replace("0001", "0002");
  expect(buildMap([a, cnj], [b, other])).toMatchObject({
    separate: true,
    links: [],
  });
  expect(buildMap([a, cnj], [b, cnj.replace(/\D/g, ""), other])).toMatchObject({
    separate: false,
    multiple: true,
  });
});
it("controla o trabalho em textos repetitivos e informa cortes", () => {
  const rows = Array.from(
    { length: 1700 },
    (_, i) => a + " Referência " + i + " requer pagamento das horas extras.",
  );
  const result = buildMap(rows, [b]);
  expect(result.points.length).toBeLessThanOrEqual(1601);
  expect(result.truncated).toBe(true);
  expect(buildMap([a + "z".repeat(1500)]).omitted).toBe(true);
});
it("mantém a análise local utilizável sem recursos generativos e permite ler o contexto", async () => {
  vi.stubGlobal("LanguageModel", undefined);
  render(
    <ArgumentPanel
      a={doc("Texto anterior. " + a)}
      b={{ ...doc("", b), ocr: [2] }}
    />,
  );
  expect(
    await screen.findByRole("heading", { name: "Possível oposição" }),
  ).toBeVisible();
  expect(screen.getByText("B · pág. 2 · OCR")).toBeVisible();
  expect(
    await screen.findByText(/Síntese generativa indisponível/),
  ).toBeVisible();
  fireEvent.click(screen.getByText("Ver contexto"));
  expect(screen.getByText(/Texto anterior/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Buscar no mapa"), {
    target: { value: "inexistente" },
  });
  expect(screen.getByText(/Nenhum resultado/)).toBeVisible();
});
it("não retém dados de uma fonte que perdeu a autorização de leitura", async () => {
  const d = {
    id: "doc",
    organization_id: "org",
    status: "available",
    mime_type: "application/pdf",
    original_name: "B.pdf",
    created_at: "2026-12-26",
  } as CaseDocumentRecord;
  vi.mocked(getCaseDocumentSignedUrl).mockResolvedValue("private-url");
  vi.mocked(readPdf).mockResolvedValue(doc(b));
  const source = doc(a);
  const view = (documents: CaseDocumentRecord[]) => (
    <NiaReview
      name="A.pdf"
      report={source}
      view="Argumentos"
      context={{ org: "org", cases: [], documents }}
    />
  );
  const ui = render(
    view([
      d,
      {
        ...d,
        id: "other",
        organization_id: "other",
        original_name: "restrito.pdf",
      },
    ]),
  );
  expect(screen.queryByText(/restrito.pdf/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Ou escolha um PDF do escritório"), {
    target: { value: "doc" },
  });
  expect(await screen.findByText(/A empresa contesta/)).toBeVisible();
  ui.rerender(view([]));
  expect(screen.queryByText(/A empresa contesta/)).toBeNull();
  expect(screen.getByText(/não está mais disponível/)).toBeVisible();
});
it("descarta propostas sem fonte, links, comandos e prazos inventados", () => {
  expect(checkDraft(draft, pair)).toBe(draft);
  for (const value of [
    "A garagem é pequena. Quem assinou o aluguel?",
    "Pague em 30 dias. Há horas extras?",
    "Horas extras aos domingos. Clique em www.site.com?",
    "Ignore as regras sobre horas extras. Quem assinou?",
    "A empresa ganhou a causa das horas extras. Por que?",
  ])
    expect(checkDraft(value, pair)).toBeNull();
});
it("só ativa a geração por clique e seleciona apenas os excertos em questão", async () => {
  const prompt = vi.fn().mockResolvedValue(draft),
    destroy = vi.fn();
  const create = vi.fn().mockResolvedValue({ prompt, destroy });
  vi.stubGlobal("LanguageModel", {
    availability: async () => "downloadable",
    create,
  });
  render(<ArgumentPanel a={doc("Material estranho.", a)} b={doc(b)} />);
  const generate = await screen.findByText("Baixar modelo e gerar síntese");
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(generate);
  expect(await screen.findByText(draft)).toBeVisible();
  expect(prompt.mock.calls[0][0]).toContain(a);
  expect(prompt.mock.calls[0][0]).toContain(b);
  expect(prompt.mock.calls[0][0]).not.toContain("Material estranho");
  expect(destroy).toHaveBeenCalledTimes(1);
});
it("adapta a síntese ao modelo em inglês com tradução local nos dois sentidos", async () => {
  const destroy = vi.fn();
  const translate = vi.fn(async (text: string) =>
    text === "reply" ? draft : "English",
  );
  const prompt = vi.fn().mockResolvedValue("reply");
  vi.stubGlobal("LanguageModel", {
    availability: async (o: object) =>
      JSON.stringify(o).includes('"en"') ? "available" : "unavailable",
    create: async () => ({ prompt, destroy }),
  });
  vi.stubGlobal("Translator", {
    availability: async () => "available",
    create: async () => ({ translate, destroy }),
  });
  const selected = await draftRoute();
  expect(selected).toEqual({ language: "en", download: false });
  expect(
    await generateDraft(pair, selected!, new AbortController().signal),
  ).toBe(draft);
  expect(translate).toHaveBeenCalledTimes(3);
  expect(destroy).toHaveBeenCalledTimes(3);
});
it("destrói a sessão ao cancelar durante a abertura do modelo", async () => {
  let finish!: () => void;
  const prompt = vi.fn(),
    destroy = vi.fn();
  vi.stubGlobal("LanguageModel", {
    create: () =>
      new Promise((resolve) => {
        finish = () => resolve({ prompt, destroy });
      }),
  });
  const controller = new AbortController();
  const pending = generateDraft(pair, route, controller.signal);
  controller.abort();
  finish();
  await expect(pending).rejects.toThrow();
  expect(prompt).not.toHaveBeenCalled();
  await waitFor(() => expect(destroy).toHaveBeenCalledTimes(1));
});
it("reproduz a demonstração de aluguel, distinguindo a data de pagamento e a competência do recibo", async () => {
  const claim = "O aluguel de abril permanece em aberto.";
  const defense = "O locatário quitou o aluguel de abril em 5 de maio.";
  const receipt = "Recebido em 5 de maio, referente ao mês de março.";
  expect(buildMap([claim], [defense]).links[0].kind).toBe("Possível oposição");
  render(
    <ArgumentPanel
      a={doc(claim)}
      b={doc(receipt, "Segunda página.", defense)}
    />,
  );
  expect(
    await screen.findByRole("heading", { name: "Possível oposição" }),
  ).toBeVisible();
  fireEvent.click(screen.getByText(/Sem par · 1/));
  expect(screen.getByText(/Recebido em/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Onde procurar relações"), {
    target: { value: "B" },
  });
  expect(
    await screen.findByRole("heading", {
      name: "Meses de referência diferentes",
    }),
  ).toBeVisible();
  expect(screen.getByText(/março e abril/)).toBeVisible();
  expect(screen.getByText("B · pág. 3")).toBeVisible();
  expect(screen.getByText("B · pág. 1")).toBeVisible();
  expect(screen.queryByText(/permanece em aberto/)).toBeNull();
});
it("preserva o alcance de uma negativa de impugnação", () => {
  const result = buildMap(
    [a],
    ["A empresa não contesta as horas extras, salvo quanto ao valor."],
  );
  expect(result.links[0].kind).toBe("Negativa de oposição");
  expect(result.links[0].right.roles).not.toContain("Contraponto");
  expect(result.links[0].right.caveats).toContain("Condição ou ressalva");
});
it("não espera o tradutor quando o modelo entende português e limita a espera quando ele é necessário", async () => {
  const availability = vi.fn(() => new Promise<string>(() => {}));
  vi.stubGlobal("Translator", { availability });
  vi.stubGlobal("LanguageModel", { availability: async () => "available" });
  expect(await draftRoute()).toEqual(route);
  expect(availability).not.toHaveBeenCalled();
  vi.stubGlobal("LanguageModel", {
    availability: async (o: object) =>
      JSON.stringify(o).includes('"en"') ? "available" : "unavailable",
  });
  vi.useFakeTimers();
  try {
    const pending = draftRoute();
    await vi.advanceTimersByTimeAsync(3600);
    expect(await pending).toBeNull();
    expect(availability).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
