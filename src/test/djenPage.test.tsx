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

it("filtra a caixa inteira do escritório antes de paginar e conserva a busca válida", async () => {
  const user = userEvent.setup();
  const { mock } = renderApp("/intimacoes");
  expect(
    await screen.findByRole("link", {
      name: /Consultar processos no Jus.br/,
      hidden: true,
    }),
  ).toHaveAttribute("href", "https://www.jus.br/");
  const court = await screen.findByRole("combobox", {
    name: "Tribunal ou órgão",
  });
  const codes = Array.from(
    (court as HTMLSelectElement).options,
    (o) => o.value,
  ).filter(Boolean);
  expect(new Set(codes).size).toBe(93);
  expect(codes.filter((c) => /^TJ(..|DFT)$/.test(c))).toHaveLength(27);
  expect(codes.filter((c) => c.startsWith("TRF"))).toHaveLength(6);
  expect(codes.filter((c) => c.startsWith("TRT"))).toHaveLength(24);
  expect(
    await screen.findByText(/Nenhum registro nesta lista/),
  ).toBeInTheDocument();
  const lastPage = () => {
    const page = mock.pages.findLast((q) => q.table === "djen_notices");
    return { ...page?.filters, range: page?.range };
  };
  await user.selectOptions(court, "TJSP");
  const input = screen.getByLabelText("Processo na caixa");
  await user.type(input, "00000011020268140001");
  await user.click(screen.getByRole("button", { name: "Filtrar processo" }));
  expect(
    await screen.findByText(/Nenhuma intimação nesta lista/),
  ).toBeInTheDocument();
  expect(lastPage()).toEqual({
    organization_id: "org-test-001",
    reviewed: false,
    court: "TJSP",
    process_number: "00000011020268140001",
    range: [0, 20],
  });
  await user.click(screen.getByRole("button", { name: "Conferidas" }));
  expect(lastPage()).toMatchObject({
    reviewed: true,
    court: "TJSP",
    process_number: "00000011020268140001",
  });
  await user.clear(input);
  await user.type(input, "123");
  await user.click(screen.getByRole("button", { name: "Filtrar processo" }));
  expect(screen.getByText(/Número inválido/)).toBeInTheDocument();
  expect(
    screen.getByText(/Filtro da caixa · TJSP · 0000001-10/),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
  expect(lastPage()).toEqual({
    organization_id: "org-test-001",
    reviewed: true,
    range: [0, 20],
  });
  expect(court).toHaveValue("");
});

it("explica a caixa compartilhada e os limites dos avisos em produção", async () => {
  const user = userEvent.setup();
  renderApp("/intimacoes");
  await user.click(await screen.findByText("Avisos da equipe"));
  expect(screen.getByText(/A equipe compartilha a caixa/)).toBeVisible();
  expect(screen.getByText(/Cada pessoa escolhe seus canais/)).toBeVisible();
  expect(screen.queryByText(/Consultar lista de homologação/)).toBeNull();
  expect(screen.queryByText(/Autorizar avisos/)).toBeNull();
  expect(screen.queryByText(/Consultar Escavador/)).toBeNull();
});
