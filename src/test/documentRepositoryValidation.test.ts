import { describe, expect, it } from "vitest";
import {
  CASE_DOCUMENT_MAX_BYTES,
  validateCaseDocumentFile,
} from "../repositories/documentRepository";

describe("Validação de arquivos de documentos", () => {
  it("aceita PDF com extensão, MIME e assinatura compatíveis", async () => {
    const file = new File(["%PDF-1.7 conteúdo de teste"], "contrato.pdf", {
      type: "application/pdf",
    });

    await expect(validateCaseDocumentFile(file)).resolves.toEqual({
      mimeType: "application/pdf",
      storageExtension: "pdf",
    });
  });

  it("rejeita extensão que não corresponde ao MIME declarado", async () => {
    const file = new File(["%PDF-1.7 conteúdo de teste"], "contrato.exe", {
      type: "application/pdf",
    });

    await expect(validateCaseDocumentFile(file)).rejects.toThrow(
      /Formato não permitido/,
    );
  });

  it("rejeita arquivo cujo conteúdo não corresponde ao formato declarado", async () => {
    const file = new File(["isto não é um PDF"], "contrato.pdf", {
      type: "application/pdf",
    });

    await expect(validateCaseDocumentFile(file)).rejects.toThrow(
      /conteúdo do arquivo não corresponde/,
    );
  });

  it("rejeita arquivos vazios", async () => {
    const file = new File([], "vazio.pdf", { type: "application/pdf" });

    await expect(validateCaseDocumentFile(file)).rejects.toThrow(
      /até 20 MB e não pode estar vazio/,
    );
  });

  it("rejeita arquivos acima do limite de 20 MB", async () => {
    const file = new File(
      [new Uint8Array(CASE_DOCUMENT_MAX_BYTES + 1)],
      "grande.pdf",
      {
        type: "application/pdf",
      },
    );

    await expect(validateCaseDocumentFile(file)).rejects.toThrow(/até 20 MB/);
  });
});
