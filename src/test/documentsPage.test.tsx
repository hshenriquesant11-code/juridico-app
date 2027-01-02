import { focusManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteCaseDocument,
  getCaseDocumentSignedUrl,
  PendingPublication,
  verifyCaseDocumentPublication,
  getCaseDocuments,
  uploadCaseDocument,
} from "../repositories/documentRepository";
import { getCases, getClients } from "../repositories/operationalRepository";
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

const caseLink = "/documentos?cliente=client-001&caso=case-2026-0042";
const collaborator = {
  id: "org-test-001",
  name: "Escritório de Teste",
  role: "collaborator",
};
const pdf = (name: string) =>
  new File(["%PDF-1.7 test"], name, { type: "application/pdf" });

function submitUpload() {
  const submit = screen.getByRole("button", { name: "Enviar documento" });
  expect(submit).toBeEnabled();
  // No jsdom, user.upload preenche files, mas o campo required segue com valueMissing.
  fireEvent.submit(submit.closest("form")!);
}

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

  it.each(["office_sections", "has_active_organization_subscription"])(
    "aguarda %s antes de exibir os controles e preserva o anexo ao revalidar",
    async (pending) => {
      const user = userEvent.setup();
      const { mock } = renderApp("/documentos", {
        organizations: [collaborator],
        sections: ["documentos", "clientes"],
      });
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const rpc = mock.client.rpc.bind(mock.client);
      const request = vi.fn(
        async (name: string, args?: Record<string, unknown>) => {
          if (name === pending) await gate;
          return rpc(name, args);
        },
      );
      Object.assign(mock.client, { rpc: request });
      try {
        await waitFor(() =>
          expect(request).toHaveBeenCalledWith(pending, expect.anything()),
        );
        expect(
          screen.queryByRole("navigation", { name: "Navegação principal" }),
        ).toBeNull();
        expect(screen.queryByLabelText("Arquivo")).toBeNull();
        expect(getCaseDocuments).not.toHaveBeenCalled();
        await act(async () => release());
        await screen.findByRole("option", { name: "Mariana Oliveira" });
        await user.selectOptions(
          screen.getByLabelText("Cliente"),
          "client-001",
        );
        const input = screen.getByLabelText<HTMLInputElement>("Arquivo");
        const file = pdf("rascunho.pdf");
        await user.upload(input, file);
        request.mockClear();
        await act(async () => {
          focusManager.setFocused(false);
          focusManager.setFocused(true);
        });
        await waitFor(() =>
          expect(request).toHaveBeenCalledWith(pending, expect.anything()),
        );
        expect(screen.getByLabelText("Arquivo")).toBe(input);
        expect(input.files?.[0]).toBe(file);
        expect(screen.getByLabelText("Cliente")).toHaveValue("client-001");
        expect(uploadCaseDocument).not.toHaveBeenCalled();
      } finally {
        release();
        focusManager.setFocused(undefined);
      }
    },
  );

  it("exige exatamente dois PDFs no atalho de comparação, sem fazer upload", async () => {
    renderApp("/documentos");
    expect(
      await screen.findByRole("button", { name: "Comparar duas versões" }),
    ).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Dois PDFs para comparação"), {
      target: { files: [pdf("a.pdf")] },
    });
    expect(screen.getByText(/Selecione exatamente dois PDFs/)).toBeVisible();
    expect(uploadCaseDocument).not.toHaveBeenCalled();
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

    submitUpload();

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

  it("mantém o cliente e o processo ao anexar dois arquivos seguidos a partir de Casos", async () => {
    const user = userEvent.setup();
    renderApp(caseLink);
    await screen.findByRole("option", { name: /Aposentadoria por idade/ });
    const client = screen.getByLabelText("Cliente");
    const linkedCase = screen.getByLabelText("Processo (opcional)");
    const input = screen.getByLabelText<HTMLInputElement>("Arquivo");

    for (const name of ["peticao.pdf", "laudo.pdf"]) {
      const file = pdf(name);
      await user.upload(input, file);
      submitUpload();
      const row = (await screen.findByText(name)).closest(".document-row");
      expect(row).toHaveTextContent("Mariana Oliveira");
      expect(row).toHaveTextContent("Aposentadoria por idade");
      expect(uploadCaseDocument).toHaveBeenLastCalledWith(
        "org-test-001",
        "client-001",
        "case-2026-0042",
        file,
      );
      expect(client).toHaveValue("client-001");
      expect(linkedCase).toHaveValue("case-2026-0042");
      expect(input.files).toHaveLength(0);
    }
    expect(uploadCaseDocument).toHaveBeenCalledTimes(2);
  });

  it("descarta o processo e o arquivo quando o cliente muda", async () => {
    const user = userEvent.setup();
    renderApp(caseLink);
    await screen.findByRole("option", { name: /Aposentadoria por idade/ });
    const input = screen.getByLabelText<HTMLInputElement>("Arquivo");
    await user.upload(input, pdf("laudo.pdf"));
    expect(input.files).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText("Cliente"), "client-002");

    expect(screen.getByLabelText("Processo (opcional)")).toHaveValue("");
    expect(input.files).toHaveLength(0);
    expect(
      screen.getByRole("button", { name: "Enviar documento" }),
    ).toBeDisabled();
    expect(uploadCaseDocument).not.toHaveBeenCalled();
  });

  it("bloqueia alterações e nova submissão enquanto o envio está em andamento", async () => {
    const user = userEvent.setup();
    let finishUpload!: () => void;
    vi.mocked(uploadCaseDocument).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishUpload = resolve;
        }),
    );
    renderApp(caseLink);
    await screen.findByRole("option", { name: /Aposentadoria por idade/ });
    const input = screen.getByLabelText<HTMLInputElement>("Arquivo");
    await user.upload(input, pdf("laudo.pdf"));
    submitUpload();
    const pending = await screen.findByRole("button", { name: "Enviando…" });
    expect(pending).toBeDisabled();
    expect(screen.getByLabelText("Cliente")).toBeDisabled();
    expect(screen.getByLabelText("Processo (opcional)")).toBeDisabled();
    expect(input).toBeDisabled();
    fireEvent.submit(pending.closest("form")!);
    finishUpload();
    await screen.findByText("Documento enviado.");
    expect(uploadCaseDocument).toHaveBeenCalledTimes(1);
  });

  it("após a publicação, repete apenas a consulta se a atualização da lista falhar", async () => {
    const user = userEvent.setup();
    renderApp(caseLink);
    await screen.findByText("Contrato de honorários.pdf");
    const input = screen.getByLabelText<HTMLInputElement>("Arquivo");
    // A consulta da aplicação faz uma segunda tentativa automática.
    vi.mocked(getCaseDocuments)
      .mockRejectedValueOnce(new Error("Falha de leitura"))
      .mockRejectedValueOnce(new Error("Falha de leitura"));
    await user.upload(input, pdf("laudo.pdf"));
    submitUpload();

    await screen.findByText(
      /Documento enviado.*Não reenvie/,
      {},
      { timeout: 4000 },
    );
    expect(input.files).toHaveLength(0);
    expect(screen.getByLabelText("Processo (opcional)")).toHaveValue(
      "case-2026-0042",
    );
    expect(
      screen.getByRole("button", { name: "Enviar documento" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Atualizar lista" }));
    expect(await screen.findByText("laudo.pdf")).toBeInTheDocument();
    expect(screen.queryByText(/Não reenvie/)).not.toBeInTheDocument();
    expect(uploadCaseDocument).toHaveBeenCalledTimes(1);
  });

  it("preserva o arquivo e o vínculo quando o envio de fato falha", async () => {
    const user = userEvent.setup();
    renderApp(caseLink);
    await screen.findByRole("option", { name: /Aposentadoria por idade/ });
    vi.mocked(uploadCaseDocument).mockRejectedValueOnce(
      new Error("Falha no envio"),
    );
    const input = screen.getByLabelText<HTMLInputElement>("Arquivo");
    await user.upload(input, pdf("laudo.pdf"));
    submitUpload();
    await screen.findByText("Falha no envio");
    expect(input.files).toHaveLength(1);
    expect(screen.getByLabelText("Processo (opcional)")).toHaveValue(
      "case-2026-0042",
    );
    expect(
      screen.getByRole("button", { name: "Enviar documento" }),
    ).toBeEnabled();
    expect(screen.queryByText("Documento enviado.")).not.toBeInTheDocument();
  });

  it("distingue processos de mesmo assunto e filtra arquivos homônimos pelo protocolo", async () => {
    const user = userEvent.setup();
    const [item] = await getCases("org-test-001");
    vi.mocked(getCases).mockResolvedValueOnce([
      { ...item, protocol_reference: "PROC-001" },
      { ...item, id: "abcd1234-0002", protocol_reference: "PROC-002" },
    ]);
    renderApp("/documentos?cliente=client-001");
    await screen.findByRole("option", { name: /NEK-ABCD1234 · PROC-002/ });
    await user.selectOptions(
      screen.getByLabelText("Processo (opcional)"),
      "abcd1234-0002",
    );
    const name = "Contrato de honorários.pdf";
    await user.upload(screen.getByLabelText("Arquivo"), pdf(name));
    submitUpload();
    await screen.findByText("Documento enviado.");
    const search = screen.getByRole("searchbox", { name: "Buscar documentos" });
    await user.type(search, "honorarios");
    expect(screen.getAllByText(name)).toHaveLength(2);
    await user.clear(search);
    await user.type(search, "proc-002");
    expect(screen.getByText(name).closest(".document-row")).toHaveTextContent(
      "NEK-ABCD1234 · PROC-002",
    );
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

  it("lista e permite baixar com acesso só a Documentos, mesmo em um link de caso", async () => {
    const documentName = "Contrato de honorários.pdf";

    renderApp(caseLink, {
      organizations: [collaborator],
      sections: ["documentos"],
    });

    await screen.findByText(documentName);
    expect(getClients).not.toHaveBeenCalled();
    expect(getCases).not.toHaveBeenCalled();
    expect(screen.getByText(/solicite acesso à seção Clientes/)).toBeVisible();
    expect(screen.queryByLabelText("Arquivo")).not.toBeInTheDocument();
    expect(screen.queryByText(/Carregando documentos/)).not.toBeInTheDocument();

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

  it("ignora o processo da URL sem acesso a Casos e vincula somente ao cliente", async () => {
    const user = userEvent.setup();
    renderApp(caseLink, {
      organizations: [collaborator],
      sections: ["documentos", "clientes"],
    });
    await screen.findByRole("option", { name: "Mariana Oliveira" });
    expect(getCases).not.toHaveBeenCalled();
    expect(
      screen.queryByLabelText("Processo (opcional)"),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/apenas ao cliente/)).toBeVisible();
    const file = pdf("contrato.pdf");
    await user.upload(screen.getByLabelText("Arquivo"), file);
    submitUpload();
    await screen.findByText("contrato.pdf");
    expect(uploadCaseDocument).toHaveBeenCalledExactlyOnceWith(
      "org-test-001",
      "client-001",
      null,
      file,
    );
  });

  it("oculta nomes e processos já carregados quando o acesso é revogado", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp(caseLink, { sections: ["documentos"] });
    await screen.findByRole("option", { name: /Aposentadoria por idade/ });
    await user.upload(screen.getByLabelText("Arquivo"), pdf("laudo.pdf"));
    submitUpload();
    await screen.findByText("laudo.pdf");
    mock.state.organizations[0] = collaborator;
    try {
      await act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      await screen.findByText(/solicite acesso à seção Clientes/);
      expect(document.body).not.toHaveTextContent(
        /Mariana Oliveira|Aposentadoria por idade/,
      );
      // A lista permitida é consultada novamente no cache do novo perfil.
      expect(await screen.findByText("laudo.pdf")).toBeVisible();
      expect(screen.queryByText(/Mariana Oliveira/)).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Aposentadoria por idade/),
      ).not.toBeInTheDocument();
      await user.type(
        screen.getByRole("searchbox", { name: "Buscar documentos" }),
        "Mariana",
      );
      expect(screen.queryByText("laudo.pdf")).not.toBeInTheDocument();
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it("verifica o mesmo registro depois da perda da confirmação, sem repetir o upload", async () => {
    const user = userEvent.setup();
    renderApp(caseLink);
    await screen.findByRole("option", { name: /Aposentadoria por idade/ });
    vi.mocked(uploadCaseDocument).mockRejectedValueOnce(
      new PendingPublication("doc-42"),
    );
    const input = screen.getByLabelText<HTMLInputElement>("Arquivo");
    await user.upload(input, pdf("laudo.pdf"));
    submitUpload();
    const retry = await screen.findByRole("button", {
      name: "Verificar envio",
    });
    expect(input).toBeDisabled();
    expect(screen.getByLabelText("Processo (opcional)")).toBeDisabled();
    // jsdom does not update the required file constraint with user.upload.
    fireEvent.submit(retry.closest("form")!);
    await screen.findByText("Documento enviado.");
    expect(verifyCaseDocumentPublication).toHaveBeenCalledExactlyOnceWith(
      "org-test-001",
      "doc-42",
    );
    expect(uploadCaseDocument).toHaveBeenCalledTimes(1);
    expect(input.files).toHaveLength(0);
    expect(screen.getByLabelText("Processo (opcional)")).toHaveValue(
      "case-2026-0042",
    );
  });

  it("cancela o download assinado que chega após trocar de escritório", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    let finish!: (url: string) => void;
    vi.mocked(getCaseDocumentSignedUrl).mockReturnValueOnce(
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
    );
    renderApp("/documentos", {
      organizations: [
        { ...collaborator, role: "owner" },
        { id: "org-b", name: "Escritório B", role: "owner" },
      ],
    });
    const download = await screen.findByRole("button", {
      name: /Baixar documento/,
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await user.click(download);
      expect(getCaseDocumentSignedUrl).toHaveBeenCalledOnce();
      await user.click(
        screen.getByRole("button", { name: "Selecionar escritório" }),
      );
      await user.click(screen.getByRole("button", { name: /Escritório B/ }));
      await screen.findByText("Nenhum documento enviado");
      await act(async () => finish("https://example.invalid/privado"));
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      window.localStorage.clear();
    }
  });

  it("não exibe links assinados nem detalhes de servidor quando o download falha", async () => {
    const user = userEvent.setup();
    renderApp("/documentos");
    vi.mocked(getCaseDocumentSignedUrl).mockRejectedValueOnce(
      new Error("https://example.invalid/privado?token=segredo"),
    );
    await user.click(
      await screen.findByRole("button", { name: /Baixar documento/ }),
    );
    expect(await screen.findByText(/Não foi possível baixar/)).toBeVisible();
    expect(
      screen.queryByText(/segredo|example.invalid/),
    ).not.toBeInTheDocument();
  });
});
