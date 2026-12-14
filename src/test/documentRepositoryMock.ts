import { vi } from "vitest";
import type { CaseDocumentRecord } from "../repositories/documentRepository";

const organizationId = "org-test-001";
let documents: CaseDocumentRecord[] = [];

export function resetDocumentFixtures() {
  documents = [
    {
      id: "document-test-001",
      organization_id: organizationId,
      client_id: "client-001",
      case_id: null,
      storage_path: `${organizationId}/client-001/document-test-001.pdf`,
      original_name: "Contrato de honorários.pdf",
      mime_type: "application/pdf",
      size_bytes: 24576,
      status: "available",
      uploaded_by: "user-test-001",
      created_at: "2026-12-03T12:00:00.000Z",
    },
  ];
}

resetDocumentFixtures();
const clone = <T>(value: T): T => structuredClone(value);

export const getCaseDocuments = vi.fn(async (requestedOrganizationId: string) =>
  clone(
    documents.filter(
      (item) =>
        item.organization_id === requestedOrganizationId &&
        item.status === "available",
    ),
  ),
);

export const uploadCaseDocument = vi.fn(
  async (
    requestedOrganizationId: string,
    clientId: string,
    caseId: string | null,
    file: File,
  ) => {
    const record: CaseDocumentRecord = {
      id: `document-test-${documents.length + 1}`,
      organization_id: requestedOrganizationId,
      client_id: clientId,
      case_id: caseId,
      storage_path: `${requestedOrganizationId}/${clientId}/document-test-${documents.length + 1}.pdf`,
      original_name: file.name,
      mime_type: file.type,
      size_bytes: file.size,
      status: "available",
      uploaded_by: "user-test-001",
      created_at: new Date().toISOString(),
    };
    documents.push(record);
    return clone(record);
  },
);

export const getCaseDocumentSignedUrl = vi.fn(
  async () => "https://storage.test/signed-document",
);

export const deleteCaseDocument = vi.fn(
  async (requestedOrganizationId: string, documentId: string) => {
    documents = documents.filter(
      (item) =>
        !(
          item.organization_id === requestedOrganizationId &&
          item.id === documentId
        ),
    );
  },
);
