import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi, afterEach } from "vitest";
import { AskNia } from "../features/nia/AskNia";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../lib/supabase/client", () => ({ supabase: { rpc } }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  rpc.mockReset();
});
const answer = { answer: "Orientação oficial", remaining: 9 };
function respond(data: object) {
  rpc.mockReturnValueOnce({ abortSignal: async () => ({ data }) });
}
function setup() {
  const user = userEvent.setup();
  render(
    <AskNia
      org="org-teste"
      can={(s) => s === "tarefas" || s === "documentos"}
    />,
  );
  const field = screen.getByRole("textbox");
  const click = async (name: string) =>
    user.click(await screen.findByRole("button", { name }));
  async function ask(q: string) {
    await user.clear(field);
    await user.type(field, q);
    await click("Consultar NIA");
  }
  return { ask, click };
}
function mockAI() {
  const prompt = vi.fn().mockResolvedValue("Select New task.");
  const destroy = vi.fn();
  const factory = (value: object) => ({
    availability: async () => "available",
    create: async () => value,
  });
  vi.stubGlobal(
    "LanguageModel",
    factory({ destroy, clone: async () => ({ prompt, destroy }) }),
  );
  const translate = vi.fn().mockResolvedValue("Selecione Nova tarefa.");
  vi.stubGlobal("Translator", factory({ translate, destroy }));
  return { prompt, translate, destroy };
}
it("mantém o contexto por tema e limpa a conversa", async () => {
  const { ask, click } = setup();
  await ask("financeiro");
  await ask("cliente 12345");
  await ask("E depois?");
  expect(rpc).not.toHaveBeenCalled();
  respond(answer);
  await ask("Como criar uma tarefa?");
  expect(screen.getByRole("status").textContent).toContain("Restam 9");
  respond(answer);
  await ask("E depois?");
  expect(screen.getByRole("status").textContent).toContain("título");
  respond(answer);
  await ask("documentos");
  respond(answer);
  await ask("Qual o primeiro passo?");
  expect(rpc).toHaveBeenLastCalledWith("nia_help", {
    p_org: "org-teste",
    p_topic: "documentos",
  });
  await click("Limpar conversa");
  await ask("Pode simplificar?");
  expect(rpc).toHaveBeenCalledTimes(4);
});
it("gera após aprovação e sem texto do usuário, falha fechada e respeita limites", async () => {
  const { prompt, translate, destroy } = mockAI();
  const { ask, click } = setup();
  expect(prompt).not.toHaveBeenCalled();
  await click("Ativar IA local");
  for (const limit of ["office", "user"]) {
    respond({ limit });
    await ask("tarefas");
    expect(prompt).not.toHaveBeenCalled();
  }
  respond(answer);
  await ask("tarefas de Fulano");
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(prompt.mock.calls[0][0]).not.toContain("Fulano");
  expect(rpc).toHaveBeenLastCalledWith("nia_help", {
    p_org: "org-teste",
    p_topic: "tarefas",
  });
  expect(screen.getByRole("status").textContent).toContain(
    "Selecione Nova tarefa",
  );
  translate.mockRejectedValueOnce(Error());
  respond(answer);
  await ask("E agora?");
  expect(screen.getByRole("status").textContent).toContain(answer.answer);
  translate.mockResolvedValueOnce("https://example.test");
  respond(answer);
  await ask("tarefas");
  expect(screen.getByRole("status").textContent).not.toContain("https:");
  await click("Desativar IA local");
  expect(destroy).toHaveBeenCalled();
});

it("explica limites antes de consumir a cota", async () => {
  const { ask } = setup();
  await ask("Resuma a sentença");
  expect(screen.getByRole("status")).toHaveTextContent("Abra Documentos");
  await ask("Qual o prazo da intimação?");
  expect(screen.getByRole("status")).toHaveTextContent("Não calculo prazos");
  expect(rpc).not.toHaveBeenCalled();
});

it("explica a diferença entre memória de sessão e persistente sem transmitir perguntas", async () => {
  const { ask } = setup();
  await ask("Como retomar a memória do processo?");
  expect(screen.getByText(/Fechar limpa a sessão/)).toHaveTextContent(
    "Salvar memória",
  );
  expect(rpc).not.toHaveBeenCalled();
});
