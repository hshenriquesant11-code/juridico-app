import { screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { renderApp } from "./renderApp";
import userEvent from "@testing-library/user-event";

it("só inicia com processo e autorização explícitos", async () => {
  renderApp("/intimacoes");
  expect(
    await screen.findByRole("heading", { name: "Intimações" }),
  ).toBeInTheDocument();
  expect(await screen.findByText(/ainda não acompanha/)).toBeInTheDocument();
  expect(
    screen.getByRole("checkbox", { name: /Confirmo que o processo/ }),
  ).not.toBeChecked();
  const user = userEvent.setup();
  await user.type(
    screen.getByLabelText(/Número CNJ/),
    "0000001-11.2026.8.14.0001",
  );
  expect(screen.getByText(/Confira os 20 dígitos/)).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Iniciar acompanhamento" }),
  ).toBeDisabled();
  expect(screen.getByRole("link", { name: /Consultar DJEN/ })).toHaveAttribute(
    "href",
    "https://comunica.pje.jus.br/",
  );
});
it("oculta cadastro de colaboradores", async () => {
  renderApp("/intimacoes", {
    organizations: [{ id: "x", role: "collaborator", name: "Equipe" }],
  });
  expect(
    await screen.findByText(/Proprietários e administradores/),
  ).toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});
it("mantém a exigência de assinatura na caixa", async () => {
  renderApp("/intimacoes", { subscriptionActive: false });
  expect(
    await screen.findByRole("heading", { name: "Assinatura necessária" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Intimações" }),
  ).not.toBeInTheDocument();
});
it("aceita seccional e inscrição sem exigir CNPJ ou caso", async () => {
  const user = userEvent.setup();
  renderApp("/intimacoes");
  await user.click(await screen.findByText("Acompanhar pela OAB"));
  const action = screen.getByRole("button", { name: "Acompanhar OAB" });
  expect(action).toBeDisabled();
  await user.selectOptions(screen.getByLabelText(/Seccional/), "PA");
  await user.type(screen.getByLabelText("Inscrição da OAB"), "1234A");
  expect(
    screen.getByRole("checkbox", { name: /Tenho autorização/ }),
  ).toBeRequired();
  expect(action).toBeEnabled();
});
