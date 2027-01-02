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

/** Only locally authored text may be surfaced to the user. */
export class DocumentOperationError extends Error {}

export class PendingPublication extends DocumentOperationError {
  readonly documentId: string;
  constructor(documentId: string) {
    super(
      "Não foi possível confirmar a publicação. Use Verificar envio para conferir o mesmo documento sem reenviar o arquivo.",
    );
    this.documentId = documentId;
  }
}

function getClient() {
  if (!supabase) {
    throw new DocumentOperationError(
      "A conexão com o banco não está configurada.",
    );
  }
  return supabase;
}

function throwIfError(error: { message: string } | null) {
  if (error)
    throw new DocumentOperationError(
      "Não foi possível concluir a operação. Tente novamente.",
    );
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
    throw new DocumentOperationError(
      "O arquivo deve ter até 20 MB e não pode estar vazio.",
    );
  }

  const extension =
    file.name.split(".").pop()?.toLocaleLowerCase("en-US") ?? "";
  const definition = extensionDefinitions.get(extension);
  if (!definition) {
    throw new DocumentOperationError(
      "Formato não permitido. Envie PDF, Word, Excel, JPG ou PNG.",
    );
  }

  if (
    file.type &&
    file.type.toLocaleLowerCase("en-US") !== definition.mimeType
  ) {
    throw new DocumentOperationError(
      "A extensão e o tipo informado do arquivo não correspondem.",
    );
  }

  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (!definition.hasValidSignature(header)) {
    throw new DocumentOperationError(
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
    throw new DocumentOperationError(
      "Selecione um escritório para consultar documentos.",
    );
  const pageSize = 500;
  const rows: CaseDocumentRecord[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await getClient()
      .from("case_documents")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("status", "available")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    throwIfError(error);
    rows.push(...((data ?? []) as CaseDocumentRecord[]));
    if (!data || data.length < pageSize) return rows;
  }
}

async function cleanupPendingUpload(documentId: string, storagePath: string) {
  // Only for an upload that has not been published. The RPC refuses to
  // remove metadata if Storage still has the object.
  const db = getClient();
  try {
    await db.storage.from(CASE_DOCUMENT_BUCKET).remove([storagePath]);
    const { error } = await db.rpc("finalize_case_document_deletion", {
      p_document_id: documentId,
    });
    throwIfError(error);
  } catch {
    throw new DocumentOperationError(
      "Não foi possível concluir a limpeza do envio pendente. Atualize a lista antes de tentar novamente.",
    );
  }
}

async function publicationStatus(organizationId: string, documentId: string) {
  try {
    const { data, error } = await getClient()
      .from("case_documents")
      .select("status")
      .eq("organization_id", organizationId)
      .eq("id", documentId)
      .maybeSingle();
    if (
      !error &&
      (data?.status === "available" || data?.status === "pending")
    ) {
      return data.status;
    }
  } catch {
    // A failed or forbidden read is not evidence that the object is absent.
  }
  throw new PendingPublication(documentId);
}

async function publishUpload(
  organizationId: string,
  documentId: string,
  initialPath?: string,
) {
  let rejectedMetadata = false;
  try {
    const { error } = await getClient().rpc("publish_case_document_upload", {
      p_document_id: documentId,
    });
    if (!error) return;
    // Only this explicit metadata rejection confirms a refused first write.
    rejectedMetadata = error.code === "23514";
  } catch {
    // The server may have committed before the network failed.
  }
  if ((await publicationStatus(organizationId, documentId)) === "available")
    return;
  if (initialPath && rejectedMetadata) {
    await cleanupPendingUpload(documentId, initialPath);
    throw new DocumentOperationError(
      "Publicação recusada. Confira o arquivo e tente novamente.",
    );
  }
  throw new PendingPublication(documentId);
}

export async function verifyCaseDocumentPublication(
  organizationId: string,
  documentId: string,
) {
  if ((await publicationStatus(organizationId, documentId)) === "pending") {
    // The original request and this retry both lock the same pending row.
    // Only the initial upload may trigger cleanup.
    await publishUpload(organizationId, documentId);
  }
}

export async function uploadCaseDocument(
  organizationId: string,
  clientId: string,
  caseId: string | null,
  file: File,
): Promise<void> {
  if (!organizationId || !clientId) {
    throw new DocumentOperationError(
      "Selecione um cliente antes de enviar o documento.",
    );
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
  if (insertError?.code === "23503")
    throw new DocumentOperationError(
      "Não foi possível vincular o arquivo. Atualize os vínculos e confira o cliente e o caso antes de enviar.",
    );
  if (insertError?.code === "42501")
    throw new DocumentOperationError(
      "Seu acesso não permite enviar documentos. Peça ao responsável pelo escritório para conferir suas permissões.",
    );
  throwIfError(insertError);

  try {
    const { error: uploadError } = await db.storage
      .from(CASE_DOCUMENT_BUCKET)
      .upload(storagePath, file, {
        cacheControl: "0",
        contentType: validated.mimeType,
        upsert: false,
      });
    throwIfError(uploadError);
  } catch {
    await cleanupPendingUpload(documentId, storagePath);
    throw new DocumentOperationError("Falha no envio");
  }

  await publishUpload(organizationId, documentId, storagePath);
}

async function authorizeDocument(
  organizationId: string,
  id: string,
  expectedPath: string,
  purpose: "nia" | "download" | "remove",
) {
  try {
    const { data, error } = await getClient().rpc("request_document", {
      p_org: organizationId,
      p_document: id,
      p_purpose: purpose,
    });
    if (!error && typeof data === "string" && data && data === expectedPath)
      return data;
    if (error?.code === "P0017")
      throw new DocumentOperationError(
        "Muitas solicitações. Aguarde um minuto e tente de novo.",
      );
  } catch (error) {
    if (error instanceof DocumentOperationError) throw error;
  }
  throw new DocumentOperationError(
    "Não foi possível confirmar o acesso ao documento. Atualize a página e tente novamente.",
  );
}

export async function getCaseDocumentSignedUrl(
  record: CaseDocumentRecord,
  purpose: "download" | "nia" = "download",
): Promise<string> {
  if (record.status !== "available") {
    throw new DocumentOperationError(
      "Este documento ainda não está disponível.",
    );
  }
  const approved = await authorizeDocument(
    record.organization_id,
    record.id,
    record.storage_path,
    purpose,
  );
  const { data, error } = await getClient()
    .storage.from(CASE_DOCUMENT_BUCKET)
    .createSignedUrl(approved, 60, {
      download: true,
    });
  throwIfError(error);
  if (!data?.signedUrl)
    throw new DocumentOperationError("Não foi possível preparar o download.");
  return data.signedUrl;
}

export async function deleteCaseDocument(
  organizationId: string,
  documentId: string,
  storagePath: string,
): Promise<void> {
  if (!organizationId || !documentId || !storagePath) {
    throw new DocumentOperationError(
      "Não foi possível identificar o documento para exclusão.",
    );
  }

  const db = getClient();
  const { data: record, error: lookupError } = await db
    .from("case_documents")
    .select("storage_path")
    .eq("id", documentId)
    .eq("organization_id", organizationId)
    .eq("status", "available")
    .single();
  if (lookupError)
    throw new DocumentOperationError(
      "Não consegui verificar o documento para exclusão. Atualize a lista e confira seu acesso.",
    );

  if (!record) {
    throw new DocumentOperationError(
      "Documento não encontrado ou indisponível para exclusão.",
    );
  }

  if (record.storage_path !== storagePath) {
    throw new DocumentOperationError(
      "O documento mudou desde que a lista foi aberta. Atualize a lista e confira o arquivo antes de excluir.",
    );
  }

  await authorizeDocument(organizationId, documentId, storagePath, "remove");
  await db.storage.from(CASE_DOCUMENT_BUCKET).remove([storagePath]);

  // Finalize only if the object no longer exists, even on a repeated request.
  const { error: finalizeError } = await db.rpc(
    "finalize_case_document_deletion",
    {
      p_document_id: documentId,
    },
  );

  if (finalizeError) {
    throw new DocumentOperationError(
      "Não foi possível confirmar a exclusão. Atualize a lista antes de tentar novamente.",
    );
  }
}
