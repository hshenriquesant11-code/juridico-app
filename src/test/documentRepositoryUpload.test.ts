import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  uploadCaseDocument,
  PendingPublication,
  verifyCaseDocumentPublication,
} from "../repositories/documentRepository";

const db = vi.hoisted(() => ({
  insert: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("../lib/supabase/client", () => ({
  supabase: {
    from: () => ({ insert: db.insert, select: db.select }),
    storage: { from: () => ({ upload: db.upload, remove: db.remove }) },
    rpc: db.rpc,
  },
}));

const file = new File(["%PDF-1.7 test"], "laudo.pdf", {
  type: "application/pdf",
});

beforeEach(() => {
  vi.resetAllMocks();
  db.select.mockReturnValue(db);
  db.eq.mockReturnValue(db);
  db.maybeSingle.mockResolvedValue({
    data: { status: "pending" },
    error: null,
  });
  for (const operation of [db.insert, db.upload, db.remove, db.rpc]) {
    operation.mockResolvedValue({ error: null });
  }
});

describe("Publicação de documentos", () => {
  it("conclui com a publicação e não depende de uma nova leitura", async () => {
    await uploadCaseDocument("org-1", "cliente-1", "caso-1", file);
    const record = db.insert.mock.calls[0][0];
    expect(record).toMatchObject({
      organization_id: "org-1",
      client_id: "cliente-1",
      case_id: "caso-1",
      status: "pending",
      storage_path: `org-1/cliente-1/${record.id}.pdf`,
    });
    expect(db.upload).toHaveBeenCalledWith(
      record.storage_path,
      file,
      expect.objectContaining({ upsert: false }),
    );
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith(
      "publish_case_document_upload",
      {
        p_document_id: record.id,
      },
    );
    expect(db.select).not.toHaveBeenCalled();
    expect(db.remove).not.toHaveBeenCalled();
  });

  it("limpa o envio pendente se a publicação for recusada", async () => {
    db.rpc.mockResolvedValueOnce({
      error: { message: "Publicação recusada", code: "23514" },
    });
    await expect(
      uploadCaseDocument("org-1", "cliente-1", null, file),
    ).rejects.toThrow("Publicação recusada");
    const record = db.insert.mock.calls[0][0];
    expect(db.remove).toHaveBeenCalledWith([record.storage_path]);
    expect(db.rpc).toHaveBeenLastCalledWith("finalize_case_document_deletion", {
      p_document_id: record.id,
    });
  });

  it("não apaga um documento publicado quando a resposta se perde", async () => {
    db.rpc.mockRejectedValueOnce(new TypeError("falha de conexão"));
    db.maybeSingle.mockResolvedValueOnce({
      data: { status: "available" },
      error: null,
    });
    await uploadCaseDocument("org-1", "cliente-1", null, file);
    expect(db.eq).toHaveBeenCalledWith("organization_id", "org-1");
    expect(db.eq).toHaveBeenCalledWith("id", db.insert.mock.calls[0][0].id);
    expect(db.remove).not.toHaveBeenCalled();
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });

  it("preserva o objeto quando a situação é incerta e só publica o mesmo ID na nova tentativa", async () => {
    db.rpc.mockResolvedValueOnce({
      error: { code: "", message: "detalhe confidencial" },
    });
    db.maybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "erro privado" },
    });
    const operation = uploadCaseDocument("org-1", "cliente-1", null, file);
    await expect(operation).rejects.toBeInstanceOf(PendingPublication);
    await expect(operation).rejects.not.toThrow(/confidencial|privado/);
    const id = db.insert.mock.calls[0][0].id;
    await verifyCaseDocumentPublication("org-1", id);
    expect(db.rpc).toHaveBeenLastCalledWith("publish_case_document_upload", {
      p_document_id: id,
    });
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(db.upload).toHaveBeenCalledTimes(1);
    expect(db.remove).not.toHaveBeenCalled();
  });

  it("não publica nem exclui sem confirmar acesso ao documento", async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      verifyCaseDocumentPublication("org-2", "doc-1"),
    ).rejects.toBeInstanceOf(PendingPublication);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.remove).not.toHaveBeenCalled();
  });

  it("uma recusa de metadados após confirmação perdida não autoriza exclusão", async () => {
    db.rpc.mockResolvedValueOnce({
      error: { code: "23514", message: "detalhe privado" },
    });
    await expect(
      verifyCaseDocumentPublication("org-1", "doc-1"),
    ).rejects.toBeInstanceOf(PendingPublication);
    expect(db.remove).not.toHaveBeenCalled();
  });

  it("mantém detalhes internos do Storage fora da resposta", async () => {
    db.upload.mockResolvedValueOnce({
      error: { message: "token-secreto-abc" },
    });
    await expect(
      uploadCaseDocument("org-1", "cliente-1", null, file),
    ).rejects.toThrow(/^Falha no envio$/);
    expect(db.remove).toHaveBeenCalledTimes(1);
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
});
