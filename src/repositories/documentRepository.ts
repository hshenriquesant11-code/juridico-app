import { supabase } from "../lib/supabase/client";

export const CASE_DOCUMENT_BUCKET = "neka-case-documents";
export const CASE_DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;

interface FileTypeDefinition {
  mimeType: string;
  storageExtension: string;
  allowedExtensions: readonly string[];
  hasValidSignature: (header: Uint8Array) => boolean;
}

const fileTypes: Record<string, FileTypeDefinition> = {
  pdf: {
    mimeType: "application/pdf",
    storageExtension: "pdf",
    allowedExtensions: ["pdf"],
    hasValidSignature: (header) =>
      header.length >= 5 &&
      header[0] === 0x25 &&
      header[1] === 0x50 &&
      header[2] === 0x44 &&
      header[3] === 0x46 &&
      header[4] === 0x2d,
  },
  doc: {
    mimeType: "application/msword",
    storageExtension: "doc",
    allowedExtensions: ["doc"],
    hasValidSignature: (header) =>
      header.length >= 8 &&
      [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(
        (value, index) => header[index] === value,
      ),
  },
  docx: {
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    storageExtension: "docx",
    allowedExtensions: ["docx"],
    hasValidSignature: (header) =>
      header.length >= 4 &&
      header[0] === 0x50 &&
      header[1] === 0x4b &&
      header[2] === 0x03 &&
      header[3] === 0x04,
  },
  xls: {
    mimeType: "application/vnd.ms-excel",
    storageExtension: "xls",
    allowedExtensions: ["xls"],
    hasValidSignature: (header) =>
      header.length >= 8 &&
      [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(
        (value, index) => header[index] === value,
      ),
  },
  xlsx: {
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    storageExtension: "xlsx",
    allowedExtensions: ["xlsx"],
    hasValidSignature: (header) =>
      header.length >= 4 &&
      header[0] === 0x50 &&
      header[1] === 0x4b &&
      header[2] === 0x03 &&
      header[3] === 0x04,
  },
  jpg: {
    mimeType: "image/jpeg",
    storageExtension: "jpg",
    allowedExtensions: ["jpg", "jpeg"],
    hasValidSignature: (header) =>
      header.length >= 3 &&
      header[0] === 0xff &&
      header[1] === 0xd8 &&
      header[2] === 0xff,
  },
  png: {
    mimeType: "image/png",
    storageExtension: "png",
    allowedExtensions: ["png"],
    hasValidSignature: (header) =>
      header.length >= 8 &&
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
        (value, index) => header[index] === value,
      ),
  },
};

const extensionDefinitions = new Map<string, FileTypeDefinition>();
for (const definition of Object.values(fileTypes)) {
  for (const extension of definition.allowedExtensions) {
    extensionDefinitions.set(extension, definition);
  }
}

export interface ValidatedCaseDocumentFile {
  mimeType: string;
  storageExtension: string;
}

export interface CaseDocumentRecord {
  id: string;
  organization_id: string;
  client_id: string;
  case_id: string | null;
  storage_path: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  status: "pending" | "available";
  uploaded_by: string;
  created_at: string;
}

function getClient() {
  if (!supabase) {
    throw new Error("A conexão com o banco não está configurada.");
  }
  return supabase;
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function errorText(error: unknown) {
  if (error instanceof Error) return error.message;
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return "Erro desconhecido.";
}

function safeOriginalName(value: string) {
  const cleaned = value
    // eslint-disable-next-line no-control-regex -- remove caracteres de controle de nomes de arquivos enviados
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/]/g, "_")
    .trim()
    .slice(0, 180);
  return cleaned || "documento";
}

/**
 * Browser-side defense-in-depth validation. This checks extension, declared
 * MIME type and common file signatures; it is not antivirus/malware scanning.
 */
export async function validateCaseDocumentFile(
  file: File,
): Promise<ValidatedCaseDocumentFile> {
  if (file.size < 1 || file.size > CASE_DOCUMENT_MAX_BYTES) {
    throw new Error("O arquivo deve ter até 20 MB e não pode estar vazio.");
  }

  const extension =
    file.name.split(".").pop()?.toLocaleLowerCase("en-US") ?? "";
  const definition = extensionDefinitions.get(extension);
  if (!definition) {
    throw new Error(
      "Formato não permitido. Envie PDF, Word, Excel, JPG ou PNG.",
    );
  }

  if (
    file.type &&
    file.type.toLocaleLowerCase("en-US") !== definition.mimeType
  ) {
    throw new Error(
      "A extensão e o tipo informado do arquivo não correspondem.",
    );
  }

  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (!definition.hasValidSignature(header)) {
    throw new Error(
      "O conteúdo do arquivo não corresponde ao formato informado.",
    );
  }

  return {
    mimeType: definition.mimeType,
    storageExtension: definition.storageExtension,
  };
}

export async function getCaseDocuments(
  organizationId: string,
): Promise<CaseDocumentRecord[]> {
  if (!organizationId)
    throw new Error("Selecione um escritório para consultar documentos.");
  const { data, error } = await getClient()
    .from("case_documents")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("status", "available")
    .order("created_at", { ascending: false });
  throwIfError(error);
  return (data ?? []) as CaseDocumentRecord[];
}

async function finalizeDocumentDeletion(documentId: string): Promise<void> {
  const { error } = await getClient().rpc("finalize_case_document_deletion", {
    p_document_id: documentId,
  });
  throwIfError(error);
}

async function cleanupPendingUpload(
  documentId: string,
  storagePath: string,
): Promise<string | null> {
  const db = getClient();
  const { error: storageError } = await db.storage
    .from(CASE_DOCUMENT_BUCKET)
    .remove([storagePath]);

  // Always ask the guarded RPC to finish cleanup. Its database-side trigger
  // refuses to delete metadata if the object still exists.
  try {
    await finalizeDocumentDeletion(documentId);
  } catch (cleanupError) {
    const reason = storageError
      ? `${storageError.message}; ${errorText(cleanupError)}`
      : errorText(cleanupError);
    return reason;
  }

  return null;
}

export async function uploadCaseDocument(
  organizationId: string,
  clientId: string,
  caseId: string | null,
  file: File,
): Promise<CaseDocumentRecord> {
  if (!organizationId || !clientId) {
    throw new Error("Selecione um cliente antes de enviar o documento.");
  }

  const validated = await validateCaseDocumentFile(file);
  const db = getClient();
  const documentId = crypto.randomUUID();
  const storagePath = `${organizationId}/${clientId}/${documentId}.${validated.storageExtension}`;
  const { error: insertError } = await db.from("case_documents").insert({
    id: documentId,
    organization_id: organizationId,
    client_id: clientId,
    case_id: caseId || null,
    storage_path: storagePath,
    original_name: safeOriginalName(file.name),
    mime_type: validated.mimeType,
    size_bytes: file.size,
    status: "pending",
  });
  throwIfError(insertError);

  try {
    const { error: uploadError } = await db.storage
      .from(CASE_DOCUMENT_BUCKET)
      .upload(storagePath, file, {
        cacheControl: "3600",
        contentType: validated.mimeType,
        upsert: false,
      });
    throwIfError(uploadError);

    const { error: publishError } = await db.rpc(
      "publish_case_document_upload",
      {
        p_document_id: documentId,
      },
    );
    throwIfError(publishError);
  } catch (operationError) {
    const cleanupError = await cleanupPendingUpload(documentId, storagePath);
    if (cleanupError) {
      throw new Error(
        `${errorText(operationError)} A limpeza automática não pôde ser confirmada. O registro e/ou arquivo pode ter permanecido no armazenamento; atualize a listagem antes de tentar novamente. Detalhe: ${cleanupError}`,
        { cause: operationError },
      );
    }
    throw operationError;
  }

  // Fetch after publication. If this read fails, keep the valid available
  // document; deleting it here could cause data loss after a successful upload.
  const { data, error } = await db
    .from("case_documents")
    .select("*")
    .eq("id", documentId)
    .eq("organization_id", organizationId)
    .eq("status", "available")
    .single();
  throwIfError(error);
  return data as CaseDocumentRecord;
}

export async function getCaseDocumentSignedUrl(
  record: CaseDocumentRecord,
): Promise<string> {
  if (record.status !== "available") {
    throw new Error("Este documento ainda não está disponível.");
  }
  const { data, error } = await getClient()
    .storage.from(CASE_DOCUMENT_BUCKET)
    .createSignedUrl(record.storage_path, 60, {
      download: record.original_name,
    });
  throwIfError(error);
  if (!data?.signedUrl)
    throw new Error("Não foi possível preparar o download.");
  return data.signedUrl;
}

export async function deleteCaseDocument(
  organizationId: string,
  documentId: string,
  storagePath: string,
): Promise<void> {
  if (!organizationId || !documentId || !storagePath) {
    throw new Error("Não foi possível identificar o documento para exclusão.");
  }

  const db = getClient();
  const { data: record, error: lookupError } = await db
    .from("case_documents")
    .select("storage_path")
    .eq("id", documentId)
    .eq("organization_id", organizationId)
    .eq("status", "available")
    .single();
  throwIfError(lookupError);

  if (!record) {
    throw new Error("Documento não encontrado ou indisponível para exclusão.");
  }

  if (record.storage_path !== storagePath) {
    throw new Error(
      "O caminho do arquivo não corresponde ao registro selecionado.",
    );
  }

  const { error: storageError } = await db.storage
    .from(CASE_DOCUMENT_BUCKET)
    .remove([storagePath]);

  // The finalize RPC checks that the object is absent. It also makes retries
  // safe when the object was removed but a transient DB error interrupted the
  // previous request. If the object still exists, deletion is refused.
  const { error: finalizeError } = await db.rpc(
    "finalize_case_document_deletion",
    {
      p_document_id: documentId,
    },
  );

  if (finalizeError) {
    if (storageError) {
      throw new Error(
        `Não foi possível excluir o arquivo: ${storageError.message}. O registro foi preservado: ${finalizeError.message}`,
      );
    }
    throwIfError(finalizeError);
  }
}
