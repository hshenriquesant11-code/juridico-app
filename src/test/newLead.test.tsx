import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetOperationalFixtures } from "./operationalRepositoryMock";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);
beforeEach(() => resetOperationalFixtures());
import { renderApp } from "./renderApp";

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    await screen.findByLabelText("Nome completo"),
    "Maria Fictícia",
  );
  await user.type(screen.getByLabelText("Telefone"), "(11) 99999-0000");
  await user.selectOptions(
    screen.getByLabelText("Assunto do atendimento"),
    "BPC/LOAS",
  );
  await user.selectOptions(screen.getByLabelText("Origem"), "Site");
}

describe("Formulário de novo lead", () => {
  it("mostra os erros dos campos obrigatórios ao enviar vazio", async () => {
    const user = userEvent.setup();
    renderApp("/leads/novo");

    await user.click(
      await screen.findByRole("button", { name: "Salvar lead" }),
    );

    expect(await screen.findByText("Informe o nome completo.")).toBeVisible();
    expect(screen.getByText(/Informe um telefone com DDD/)).toBeVisible();
    expect(
      screen.getByText("Selecione o assunto do atendimento."),
    ).toBeVisible();
    expect(screen.getByText("Selecione a origem do contato.")).toBeVisible();
    expect(screen.getByLabelText("Nome completo")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("rejeita e-mail em formato inválido", async () => {
    const user = userEvent.setup();
    renderApp("/leads/novo");

    await fillValidForm(user);
    await user.type(screen.getByLabelText("E-mail"), "sem-arroba");
    await user.click(screen.getByRole("button", { name: "Salvar lead" }));

    expect(await screen.findByText("Informe um e-mail válido.")).toBeVisible();
  });

  it("salva os dados válidos no repositório do escritório", async () => {
    const user = userEvent.setup();
    renderApp("/leads/novo");

    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Salvar lead" }));

    expect(
      await screen.findByRole("heading", { name: "Lead cadastrado" }),
    ).toBeInTheDocument();
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("Maria Fictícia");
    expect(aviso).toHaveTextContent("foi salvo no banco do escritório");
  });

  it("permite cadastrar outro lead com o formulário limpo", async () => {
    const user = userEvent.setup();
    renderApp("/leads/novo");

    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Salvar lead" }));
    await user.click(
      await screen.findByRole("button", { name: "Cadastrar outro" }),
    );

    expect(screen.getByLabelText("Nome completo")).toHaveValue("");
  });
});

it("permite registrar um atendimento trabalhista só por e-mail pelo mesmo formulário da lista", async () => {
  const user = userEvent.setup();
  renderApp("/leads");
  await user.click(await screen.findByRole("link", { name: "Novo lead" }));
  await user.type(
    await screen.findByLabelText("Nome completo"),
    "Contato de teste",
  );
  await user.type(screen.getByLabelText("E-mail"), "contato@example.test");
  await user.selectOptions(
    screen.getByLabelText("Assunto do atendimento"),
    "Trabalhista",
  );
  expect(screen.getByLabelText("Origem")).toHaveValue("");
  await user.selectOptions(screen.getByLabelText("Origem"), "Instagram");
  await user.click(screen.getByRole("button", { name: "Salvar lead" }));
  await user.click(await screen.findByRole("link", { name: "Ver leads" }));
  expect(await screen.findByText("Contato de teste")).toBeVisible();
  expect(screen.getByText("Trabalhista")).toBeVisible();
});

it("retira o aviso de contato ao corrigir o e-mail e o devolve se o contato for apagado", async () => {
  const user = userEvent.setup();
  renderApp("/leads/novo");
  const email = await screen.findByLabelText("E-mail");
  const phone = screen.getByLabelText("Telefone");
  const missing = /Informe um telefone com DDD ou um e-mail/;

  await user.click(screen.getByRole("button", { name: "Salvar lead" }));
  expect(await screen.findByText(missing)).toBeVisible();
  await user.type(email, "retorno@example.test");
  expect(screen.queryByText(missing)).not.toBeInTheDocument();
  expect(phone).toHaveAttribute("aria-invalid", "false");
  await user.clear(email);
  expect(await screen.findByText(missing)).toBeVisible();
  await user.type(phone, "123");
  await user.type(email, "retorno@example.test");
  expect(
    screen.getByText("Informe um telefone com DDD (10 ou 11 dígitos)."),
  ).toBeVisible();
});
