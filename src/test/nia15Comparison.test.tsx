import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { ComparisonChat } from "../features/documents/ComparisonChat";
import { compare } from "../features/documents/reviewText";
import { SourcePage } from "../features/documents/SourcePage";
import type { TaskOptions } from "../features/documents/NiaTools";

const report = (money: number, day: number) => ({
  texts: [
    "Capa",
    "A entrega será em " +
      day +
      " de fevereiro. O valor do contrato é R$ " +
      money +
      ".",
  ],
  pages: [[], []],
  failed: [],
  skipped: [],
  thin: [],
});
const a = report(4800, 12),
  b = report(4300, 21);
function chat(options?: TaskOptions) {
  render(
    <ComparisonChat
      a={a}
      b={b}
      labels="BD"
      changes={compare(a, b)}
      options={options}
    />,
  );
}
it("cita somente o par escolhido e separa o tema da pergunta seguinte", () => {
  chat();
  fireEvent.click(screen.getByText("Mudou o valor?"));
  expect(screen.getByText("B · pág. 2")).toBeVisible();
  expect(screen.getByText("D · pág. 2")).toBeVisible();
  expect(screen.getByText(/4800/)).toBeVisible();
  expect(screen.getByText(/4300/)).toBeVisible();
  expect(screen.queryByText(/21 de fevereiro/)).toBeNull();
  fireEvent.click(screen.getByText("E a entrega?"));
  expect(screen.getByText(/21 de fevereiro/)).toBeVisible();
  fireEvent.click(screen.getByText("Limpar perguntas do par"));
  expect(screen.queryByText(/4800/)).toBeNull();
  expect(screen.queryByText("Preparar tarefa")).toBeNull();
});
it("não afirma que uma cláusula ausente dos resultados foi mantida", () => {
  chat();
  fireEvent.click(screen.getByText("Quantas revisões?"));
  expect(screen.getByText(/Não encontrei esse assunto/)).toBeVisible();
});
it("exige o caso e confirmação humana, sem anexar trechos ou presumir uma data", async () => {
  const save = vi.fn().mockResolvedValue("task/1");
  chat({ save, cases: [{ id: "case-1", name: "Caso de teste" }] });
  fireEvent.click(screen.getByText("Preparar tarefa"));
  expect(screen.getByText("Confirmar criação")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Caso vinculado"), {
    target: { value: "case-1" },
  });
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirmar criação"));
  expect(await screen.findByText("Tarefa criada.")).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Abrir tarefa em nova aba" }),
  ).toHaveAttribute("href", "/tarefas?tarefa=task%2F1");
  expect(save).toHaveBeenCalledExactlyOnceWith(
    "case-1",
    "Conferir as diferenças entre as duas versões",
    "",
  );
});
it("mantém a conferência textual quando o arquivo de origem não abre", async () => {
  const dialog = HTMLDialogElement.prototype;
  const originalShow = dialog.showModal,
    originalClose = dialog.close;
  dialog.showModal = function () {
    this.open = true;
  };
  dialog.close = function () {
    this.open = false;
  };
  try {
    render(
      <SourcePage
        label="B"
        report={{ ...b, source: new Blob(["indisponível"]) }}
        page={2}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Conferir B · pág. 2" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Confira o original",
    );
    fireEvent.click(screen.getByText("Texto extraído da página"));
    expect(screen.getByText(/4300/)).toBeVisible();
    fireEvent.click(screen.getByText("Voltar à análise"));
    expect(screen.queryByRole("dialog")).toBeNull();
  } finally {
    cleanup();
    dialog.showModal = originalShow;
    dialog.close = originalClose;
  }
});

it.each([
  ["Mudou o valor da multa?", /multa de 5%/],
  ["Mudaram os prazos?", /21 de fevereiro/],
  ["Qual o valor da garantia?", null],
])("filtra sem trocar o assunto de %s", (question, want) => {
  const plus = (base: typeof a, n: number) => ({
    ...base,
    texts: [
      base.texts[0],
      base.texts[1] + " A multa de " + n + "% será aplicada.",
    ],
  });
  const x = plus(a, 2),
    y = plus(b, 5);
  render(<ComparisonChat a={x} b={y} labels="AB" changes={compare(x, y)} />);
  fireEvent.change(screen.getByPlaceholderText("O que mudou na multa?"), {
    target: { value: question },
  });
  fireEvent.click(screen.getByText("Perguntar sobre mudanças"));
  expect(screen.queryByText(/4300/)).toBeNull();
  if (want) expect(screen.getByText(want)).toBeVisible();
  else expect(screen.queryByText(/pág\. 2/)).toBeNull();
  cleanup();
});
it("reconhece a edição de duas cláusulas após sete inserções", () => {
  const old = {
    ...a,
    texts: [
      "O valor do aluguel é R$ 1.000. O pagamento deverá ocorrer no dia 10.",
    ],
  };
  const next = {
    ...b,
    texts: [
      "Anexo inicial. Condição suspensiva. Novo item. Definições. Encargos. Pagamento adicional. Política de entrega. O valor do aluguel é R$ 1.500. O pagamento deverá ocorrer no dia 15.",
    ],
  };
  const changes = compare(old, next);
  expect(changes.filter((x) => x.kind === "Alterado")).toHaveLength(2);
  expect(changes.filter((x) => x.kind === "Incluído")).toHaveLength(7);
});
