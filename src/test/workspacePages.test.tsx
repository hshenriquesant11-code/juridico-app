import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getCases,
  getLeads,
  resetOperationalFixtures,
} from "./operationalRepositoryMock";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);

beforeEach(() => resetOperationalFixtures());

import { renderApp } from "./renderApp";

describe("Segurança da conta", () => {
  it.each(["owner", "admin", "lawyer", "collaborator"])(
    "permite a %s configurar o próprio autenticador mesmo sem assinatura ativa",
    async (role) => {
      renderApp("/configuracoes", {
        organizations: [
          { id: "org-test-001", name: "Escritório de teste", role },
        ],
        subscriptionActive: false,
        sections: [],
      });
      const security = await screen.findByRole("region", {
        name: "Autenticação em duas etapas",
      });
      expect(
        within(security).getByRole("button", {
          name: "Configurar autenticador",
        }),
      ).toBeEnabled();
    },
  );
});

describe("Módulos operacionais", () => {
  it("filtra leads por nome e status", async () => {
    const user = userEvent.setup();
    renderApp("/leads");

    expect(
      await screen.findByRole("heading", { name: "Leads" }, { timeout: 5000 }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Buscar registros"), "Fernanda");

    expect(screen.getByText("Fernanda Costa")).toBeInTheDocument();
    expect(screen.queryByText("Mariana Oliveira")).not.toBeInTheDocument();
  });

  it("filtra clientes por texto", async () => {
    const user = userEvent.setup();
    renderApp("/clientes");

    await screen.findByRole("heading", { name: "Clientes" });

    await user.type(
      screen.getByLabelText("Buscar registros"),
      "joao@example.com",
    );

    expect(screen.getByText("João Pedro Santos")).toBeInTheDocument();
    expect(screen.queryByText("Mariana Oliveira")).not.toBeInTheDocument();
  });

  it("filtra casos por etapa", async () => {
    const user = userEvent.setup();
    renderApp("/casos");

    await screen.findByRole("heading", { name: "Casos" });

    await user.selectOptions(screen.getByLabelText("Etapa"), "documents");

    expect(screen.getByText("João Pedro Santos")).toBeInTheDocument();
    expect(screen.queryByText("Fernanda Costa")).not.toBeInTheDocument();
  });

  it.each(["/leads", "/clientes", "/casos"])(
    "busca sem acentos e sem máscara de telefone em %s",
    async (path) => {
      const user = userEvent.setup();
      renderApp(path);
      await screen.findByText("Mariana Oliveira");
      const input = screen.getByLabelText("Buscar registros");
      for (const query of ["JOAO PEDRO", "91900000002"]) {
        await user.clear(input);
        await user.type(input, query);
        expect(screen.getByText("João Pedro Santos")).toBeVisible();
        expect(screen.queryByText("Mariana Oliveira")).not.toBeInTheDocument();
      }
    },
  );

  it("encontra a referência visível do caso e respeita a etapa selecionada", async () => {
    const user = userEvent.setup();
    const cases = await getCases();
    cases[1].id = "d3a249bc-0000-4000-8000-000000000002";
    getCases.mockResolvedValueOnce(cases);
    renderApp("/casos");
    const reference = await screen.findByText("NEK-D3A249BC");
    await user.type(
      screen.getByLabelText("Buscar registros"),
      reference.textContent!,
    );
    expect(screen.getByText("João Pedro Santos")).toBeVisible();
    expect(screen.queryByText("Mariana Oliveira")).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Etapa"), "triage");
    expect(screen.queryByText("João Pedro Santos")).not.toBeInTheDocument();
  });

  it("exibe os dois canais do lead e permite consultar a observação sob demanda", async () => {
    const user = userEvent.setup();
    const leads = await getLeads();
    leads[0].notes = "Retornar após as 15h.";
    getLeads.mockResolvedValueOnce(leads);
    renderApp("/leads");
    const row = within(
      (await screen.findByText("Mariana Oliveira")).closest("tr")!,
    );
    expect(row.getByText("(91) 90000-0001")).toBeVisible();
    expect(row.getByText("mariana@example.com")).toBeVisible();
    const notes = row.getByText("Retornar após as 15h.");
    expect(notes).not.toBeVisible();
    await user.click(row.getByText("Observações administrativas"));
    expect(notes).toBeVisible();
  });

  it("salva a conclusão de uma tarefa e filtra tarefas concluídas", async () => {
    const user = userEvent.setup();
    renderApp("/tarefas");

    await screen.findByRole("heading", { name: "Tarefas" });

    await user.click(
      await screen.findByRole("button", {
        name: "Concluir: Retornar contato para Mariana",
      }),
    );

    expect(
      await screen.findByRole("button", {
        name: "Reabrir: Retornar contato para Mariana",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: /Concluídas/ }));

    expect(
      await screen.findByText("Retornar contato para Mariana"),
    ).toBeInTheDocument();

    expect(
      screen.queryByText("Revisar documentação inicial"),
    ).not.toBeInTheDocument();
  });

  it("mostra as informações de segurança na central de ajuda", async () => {
    renderApp("/ajuda");

    await screen.findByRole("heading", { name: "Central de ajuda" });

    expect(screen.getByText(/Não cadastre CPF/)).toBeInTheDocument();

    expect(
      screen.getByText("Como entro ou recupero minha senha?"),
    ).toBeInTheDocument();
  });
});
