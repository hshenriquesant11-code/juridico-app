import { screen, fireEvent } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderApp } from "./renderApp";
it("ativa uma única vez sem cartão e mantém a contratação disponível", async () => {
  const { mock } = renderApp("/leads", {
    trialEligible: true,
    subscriptionActive: false,
  });
  fireEvent.click(
    await screen.findByRole("button", { name: "Ativar 7 dias grátis" }),
  );
  expect(
    await screen.findByRole("heading", { name: "Leads" }),
  ).toBeInTheDocument();
  expect(await screen.findByText(/Teste grátis até/)).toBeInTheDocument();
  expect(mock.client.rpc).toHaveBeenCalledWith("office_trial", {
    p_org: "org-test-001",
    p_start: true,
  });
  fireEvent.click(screen.getByRole("link", { name: "Ver planos" }));
  expect(
    await screen.findByRole("heading", { name: "Escolha seu plano" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Assinatura ativa")).not.toBeInTheDocument();
});
