import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadCaseDocument } from "../repositories/documentRepository";

const db = vi.hoisted(() => ({
  insert: vi.fn(),
  select: vi.fn(),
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
  vi.clearAllMocks();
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
    db.rpc.mockResolvedValueOnce({ error: { message: "Publicação recusada" } });
    await expect(
      uploadCaseDocument("org-1", "cliente-1", null, file),
    ).rejects.toThrow("Publicação recusada");
    const record = db.insert.mock.calls[0][0];
    expect(db.remove).toHaveBeenCalledWith([record.storage_path]);
    expect(db.rpc).toHaveBeenLastCalledWith("finalize_case_document_deletion", {
      p_document_id: record.id,
    });
  });
});
