import { it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { selectPage, summarize } from "../features/documents/niaSummary";
import { NiaDocuments } from "../features/documents/NiaDocuments";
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
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});
const sentence = "Não defiro o pedido de pagamento de R$ 800,00.";
const order = "Intime-se a parte para juntar os documentos em 15 dias úteis.";
const pages = [selectPage(sentence, 1), [], selectPage(order, 3)];
function modal() {
  const Dialog = HTMLDialogElement;
  Dialog.prototype.showModal = function () {
    this.open = true;
  };
  Dialog.prototype.close = function () {
    this.open = false;
  };
}
it("preserva negação, valor, prazo e página, sem repetir trechos", () => {
  const summary = summarize([...pages, selectPage(order, 4)]);
  expect(summary.map((h) => h.text)).toEqual([sentence, order]);
  expect(pages[0][0].labels).toContain("Valores");
  expect(pages[2][0]).toMatchObject({
    page: 3,
    labels: expect.arrayContaining(["Providências", "Prazos e datas"]),
  });
  expect(summarize([])).toEqual([]);
});
it("lê o arquivo local sem solicitar URL e exibe lacunas e filtros", async () => {
  modal();
  vi.mocked(readPdf).mockResolvedValue({
    pages,
    skipped: [2],
    thin: [],
    failed: [],
  });
  const close = vi.fn();
  render(
    <NiaDocuments record={new File(["teste"], "teste.pdf")} close={close} />,
  );
  expect(await screen.findByText(sentence)).toBeVisible();
  expect(screen.getByText(/2 de 3 páginas/)).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("páginas 2");
  expect(getCaseDocumentSignedUrl).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Prazos e datas"));
  expect(screen.queryByText(sentence)).toBeNull();
  expect(screen.getByText(order)).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "UTEIS" },
  });
  expect(screen.getByText(order)).toBeVisible();
  fireEvent.click(screen.getByText("Fechar"));
  expect(close).toHaveBeenCalledOnce();
});
it("aborta ao sair da tela com documento privado em leitura", async () => {
  modal();
  vi.mocked(getCaseDocumentSignedUrl).mockResolvedValue("url-temporaria");
  vi.mocked(readPdf).mockImplementation(() => new Promise(() => {}));
  const record = { original_name: "sigiloso.pdf" } as CaseDocumentRecord;
  const { unmount } = render(<NiaDocuments record={record} close={vi.fn()} />);
  await vi.waitFor(() => expect(readPdf).toHaveBeenCalledOnce());
  const [url, signal] = vi.mocked(readPdf).mock.calls[0];
  expect(url).toBe("url-temporaria");
  unmount();
  expect(signal.aborted).toBe(true);
});
