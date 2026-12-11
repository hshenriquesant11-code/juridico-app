import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteCaseDocument,
  uploadCaseDocument,
} from "../repositories/documentRepository";
import { resetDocumentFixtures } from "./documentRepositoryMock";
import { renderApp } from "./renderApp";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);

vi.mock(
  "../repositories/documentRepository",
  () => import("./documentRepositoryMock"),
);

beforeEach(() => {
  resetDocumentFixtures();
  vi.clearAllMocks();
});

describe("Módulo de documentos", () => {
  it("lista documentos vinculados aos clientes", async () => {
    renderApp("/documentos");

    const documentName = "Contrato de honorários.pdf";

    expect(
      await screen.findByRole("heading", { name: "Documentos" }),
    ).toBeInTheDocument();

    const document = await screen.findByText(documentName);
    const documentRow = document.closest(".document-row");

    expect(documentRow).not.toBeNull();
    expect(documentRow?.textContent).toContain("Mariana Oliveira");
  });

  it("envia um documento e atualiza a lista", async () => {
    const user = userEvent.setup();
    renderApp("/documentos");

    await screen.findByRole("heading", { name: "Documentos" });
    await screen.findByRole("option", { name: "Mariana Oliveira" });

    const clientSelect = screen.getByLabelText("Cliente");
    await user.selectOptions(clientSelect, "client-001");
    expect(clientSelect).toHaveValue("client-001");

    const fileInput = screen.getByLabelText("Arquivo") as HTMLInputElement;
    await user.upload(
      fileInput,
      new File(["%PDF-1.7 test"], "peticao-inicial.pdf", {
        type: "application/pdf",
      }),
    );
    expect(fileInput.files).toHaveLength(1);

    const submitButton = screen.getByRole("button", {
      name: "Enviar documento",
    });
    expect(submitButton).toBeEnabled();

    const form = submitButton.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    await waitFor(() => {
      expect(uploadCaseDocument).toHaveBeenCalledWith(
        "org-test-001",
        "client-001",
        null,
        expect.objectContaining({
          name: "peticao-inicial.pdf",
        }),
      );
    });

    expect(await screen.findByText("peticao-inicial.pdf")).toBeInTheDocument();
  });

  it("permite excluir documentos ao proprietário após confirmação", async () => {
    const user = userEvent.setup();
    renderApp("/documentos");

    const documentName = "Contrato de honorários.pdf";
    await screen.findByText(documentName);

    await user.click(
      screen.getByRole("button", {
        name: `Excluir documento: ${documentName}`,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => {
      expect(deleteCaseDocument).toHaveBeenCalledWith(
        "org-test-001",
        "document-test-001",
        "org-test-001/client-001/document-test-001.pdf",
      );
    });

    await waitFor(() => {
      expect(screen.queryByText(documentName)).not.toBeInTheDocument();
    });
  });

  it("não mostra a ação de exclusão para colaboradores", async () => {
    const documentName = "Contrato de honorários.pdf";

    renderApp("/documentos", {
      organizations: [
        {
          id: "org-test-001",
          name: "Escritório de Teste",
          role: "collaborator",
        },
      ],
    });

    await screen.findByText(documentName);

    expect(
      screen.queryByRole("button", {
        name: `Excluir documento: ${documentName}`,
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: `Baixar documento: ${documentName}`,
      }),
    ).toBeInTheDocument();
  });
});
