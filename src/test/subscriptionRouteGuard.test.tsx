import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp } from "./renderApp";

describe("controle visual de acesso por assinatura", () => {
  it("libera módulos operacionais quando o RPC confirma assinatura ativa", async () => {
    const { mock } = renderApp("/leads", { subscriptionActive: true });

    expect(
      await screen.findByRole("heading", { name: "Leads" }),
    ).toBeInTheDocument();
    expect(mock.client.rpc).toHaveBeenCalledWith(
      "has_active_organization_subscription",
      { p_organization_id: "org-test-001" },
    );
  });

  it("bloqueia módulos operacionais quando não há assinatura vigente", async () => {
    const { mock } = renderApp("/", { subscriptionActive: false });

    expect(
      await screen.findByRole("heading", { name: "Assinatura necessária" }),
    ).toBeInTheDocument();
    expect(mock.client.rpc).toHaveBeenCalledWith(
      "has_active_organization_subscription",
      { p_organization_id: "org-test-001" },
    );
  });

  it("mantém configurações acessíveis para regularização", async () => {
    renderApp("/configuracoes", { subscriptionActive: false });

    expect(
      await screen.findByRole("heading", { name: "Configurações" }),
    ).toBeInTheDocument();
  });

  it("mantém documentos acessíveis quando não há assinatura vigente", async () => {
    renderApp("/documentos", { subscriptionActive: false });

    expect(
      await screen.findByRole("heading", { name: "Documentos" }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("heading", { name: "Assinatura necessária" }),
    ).not.toBeInTheDocument();
  });

  it("bloqueia módulos operacionais quando a validação falha", async () => {
    renderApp("/leads", { subscriptionError: true });

    expect(
      await screen.findByRole(
        "heading",
        { name: "Não foi possível verificar sua assinatura" },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
  });
});
