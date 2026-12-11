import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { renderApp } from "./renderApp";

const organizations = [
  { id: "org-alpha", name: "Escritório Alfa", role: "owner" },
  { id: "org-beta", name: "Escritório Beta", role: "lawyer" },
];

beforeEach(() => {
  window.localStorage.clear();
});

describe("seleção de múltiplos escritórios", () => {
  it("exibe as organizações e troca o escritório ativo", async () => {
    const user = userEvent.setup();
    renderApp("/", { organizations });

    expect(
      await screen.findByText("Escritório Alfa", {
        selector: ".breadcrumb span",
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Selecionar escritório" }),
    );
    await user.click(screen.getByRole("button", { name: /Escritório Beta/ }));

    await waitFor(() => {
      expect(
        screen.getByText("Escritório Beta", {
          selector: ".breadcrumb span",
        }),
      ).toBeInTheDocument();
    });

    expect(
      window.localStorage.getItem("neka.active-organization.user-test-001"),
    ).toBe("org-beta");
  });

  it("restaura a última organização selecionada para o mesmo usuário", async () => {
    const user = userEvent.setup();
    const firstRender = renderApp("/", { organizations });

    await screen.findByText("Escritório Alfa", {
      selector: ".breadcrumb span",
    });
    await user.click(
      screen.getByRole("button", { name: "Selecionar escritório" }),
    );
    await user.click(screen.getByRole("button", { name: /Escritório Beta/ }));
    await screen.findByText("Escritório Beta", {
      selector: ".breadcrumb span",
    });

    firstRender.unmount();
    renderApp("/", { organizations });

    expect(
      await screen.findByText("Escritório Beta", {
        selector: ".breadcrumb span",
      }),
    ).toBeInTheDocument();
  });
});
