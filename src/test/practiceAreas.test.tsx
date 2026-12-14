import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCase,
  enableOrganizationPracticeArea,
  resetPracticeAreaFixtures,
  resetOperationalFixtures,
} from "./operationalRepositoryMock";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);

import { renderApp } from "./renderApp";

beforeEach(() => {
  resetOperationalFixtures();
  resetPracticeAreaFixtures();
  vi.clearAllMocks();
});

describe("Especialidades jurídicas por escritório", () => {
  it("permite ao proprietário habilitar uma área do catálogo", async () => {
    const user = userEvent.setup();
    renderApp("/configuracoes");

    expect(
      await screen.findByRole("heading", { name: "Áreas jurídicas" }),
    ).toBeInTheDocument();
    const activateButton = await screen.findByRole("button", {
      name: "Ativar Trabalhista",
    });

    await user.click(activateButton);

    await waitFor(() => {
      expect(enableOrganizationPracticeArea).toHaveBeenCalledWith(
        "org-test-001",
        "trabalhista",
        expect.any(String),
      );
    });
  });

  it("mantém a configuração de especialidades somente para leitura de colaboradores", async () => {
    renderApp("/configuracoes", {
      organizations: [
        {
          id: "org-test-001",
          name: "Escritório de Teste",
          role: "collaborator",
        },
      ],
    });

    expect(
      await screen.findByRole("heading", { name: "Áreas jurídicas" }),
    ).toBeInTheDocument();
    const activateButton = await screen.findByRole("button", {
      name: "Ativar Trabalhista",
    });

    const deactivateButton = await screen.findByRole("button", {
      name: "Desativar Previdenciário",
    });

    expect(activateButton).toBeDisabled();
    expect(deactivateButton).toBeDisabled();
  });

  it("apresenta apenas áreas habilitadas no cadastro de casos", async () => {
    const user = userEvent.setup();
    renderApp("/casos");

    const newCaseButton = await screen.findByRole("button", {
      name: /Novo caso/i,
    });
    await waitFor(() => expect(newCaseButton).toBeEnabled());
    await user.click(newCaseButton);

    const areaSelect = await screen.findByLabelText("Área jurídica");
    expect(areaSelect).toHaveValue("");
    expect(
      screen.getByRole("option", { name: "Previdenciário" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: "Trabalhista" }),
    ).not.toBeInTheDocument();
  });

  it("envia a área escolhida ao cadastrar um caso", async () => {
    const user = userEvent.setup();
    renderApp("/casos");

    const newCaseButton = await screen.findByRole("button", {
      name: /Novo caso/i,
    });
    await waitFor(() => expect(newCaseButton).toBeEnabled());
    await user.click(newCaseButton);
    await user.selectOptions(
      await screen.findByLabelText("Cliente"),
      "client-001",
    );
    await user.selectOptions(
      await screen.findByLabelText("Área jurídica"),
      "previdenciario",
    );
    const subjectInput = screen.getByLabelText("Assunto do caso");
    await user.type(subjectInput, "Revisão de benefício");
    const caseForm = subjectInput.closest("form") as HTMLFormElement;
    const submitButton = caseForm.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    );
    expect(submitButton).not.toBeNull();
    await user.click(submitButton!);

    await waitFor(() => {
      expect(createCase).toHaveBeenCalledWith(
        "org-test-001",
        expect.objectContaining({
          client_id: "client-001",
          practice_area_code: "previdenciario",
          benefit_type: "Revisão de benefício",
        }),
      );
    });
  });
});
