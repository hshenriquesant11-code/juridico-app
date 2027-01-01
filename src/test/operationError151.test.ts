import { describe, it, expect } from "vitest";
import { dependency, operationError } from "../lib/operationError";
describe("NEKA 1.5.1 • avisos públicos", () => {
  it.each([
    ["cases_client_organization_fkey", "cases"],
    ["tasks_client_organization_fkey", "tasks"],
    ["tasks_case_organization_fkey", "tasks"],
    ["leads_converted_client_organization_fkey", "leads"],
    ["case_documents_client_organization_fkey", "documents"],
    ["case_documents_case_client_organization_fkey", "documents"],
    ["private_fkey", "other"],
  ])("classifica %s sem mostrar SQL", (constraint, kind) => {
    const err = {
      code: "23503",
      message:
        'update or delete violates foreign key constraint "' + constraint + '"',
      details: "chave secreta",
    };
    expect(dependency(err)).toBe(kind);
    expect(operationError(err)).not.toMatch(/fkey|constraint|chave secreta/);
  });
  it.each([
    "23505",
    "23514",
    "42501",
    "PGRST301",
    "PGRST116",
    "40001",
    "57014",
    "XX000",
  ])("não ecoa erro %s", (code) => {
    const s = operationError({
      code,
      message: "conta@interno.example trace secreta",
    });
    expect(s).not.toMatch(/trace|secreta|@|XX000/);
    expect(s.length).toBeGreaterThan(30);
  });
  it("distingue vínculo inválido de exclusão bloqueada", () => {
    const err = {
      code: "23503",
      message:
        "insert or update violates foreign key constraint cases_client_organization_fkey",
    };
    expect(dependency(err)).toBeNull();
    expect(operationError(err)).toContain("selecione");
  });
});
