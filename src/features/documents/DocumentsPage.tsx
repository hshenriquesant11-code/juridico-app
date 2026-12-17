import { LinkedClient } from "../workspace/ClientProfile";
import { saveDocumentDownload } from "./saveDocumentDownload";
import { useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { Icon } from "../../components/ui/Icon";
import { getCases, getClients } from "../../repositories/operationalRepository";
import {
  deleteCaseDocument,
  getCaseDocumentSignedUrl,
  getCaseDocuments,
  uploadCaseDocument,
  type CaseDocumentRecord,
} from "../../repositories/documentRepository";

const acceptedFileTypes = ".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png";

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Não foi possível concluir a operação. Tente novamente.";
}

export function DocumentsPage() {
  const { organization } = useOrganization();
  const organizationId = organization?.id ?? "";
  const canDelete =
    organization?.role === "owner" || organization?.role === "admin";
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [clientId, setClientId] = useState(params.get("cliente") ?? "");
  const [caseId, setCaseId] = useState(params.get("caso") ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const clientsQuery = useQuery({
    queryKey: ["clients", organizationId],
    queryFn: () => getClients(organizationId),
    enabled: Boolean(organizationId),
  });
  const casesQuery = useQuery({
    queryKey: ["cases", organizationId],
    queryFn: () => getCases(organizationId),
    enabled: Boolean(organizationId),
  });
  const documentsQuery = useQuery({
    queryKey: ["case-documents", organizationId],
    queryFn: () => getCaseDocuments(organizationId),
    enabled: Boolean(organizationId),
  });

  const clients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);
  const cases = useMemo(() => casesQuery.data ?? [], [casesQuery.data]);
  const clientById = useMemo(
    () => new Map(clients.map((client) => [client.id, client] as const)),
    [clients],
  );
  const caseById = useMemo(
    () => new Map(cases.map((item) => [item.id, item] as const)),
    [cases],
  );
  const clientCases = useMemo(
    () => cases.filter((item) => item.client_id === clientId),
    [cases, clientId],
  );

  const uploadMutation = useMutation({
    mutationFn: (input: {
      clientId: string;
      caseId: string | null;
      file: File;
    }) =>
      uploadCaseDocument(
        organizationId,
        input.clientId,
        input.caseId,
        input.file,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["case-documents", organizationId],
      });
      setFile(null);
      setCaseId("");
      setActionError(null);
      const input = document.getElementById(
        "case-document-file",
      ) as HTMLInputElement | null;
      if (input) input.value = "";
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: (record: CaseDocumentRecord) =>
      deleteCaseDocument(organizationId, record.id, record.storage_path),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["case-documents", organizationId],
      });
      setConfirmDeleteId(null);
      setActionError(null);
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  const handleUpload = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActionError(null);
    if (!clientId) {
      setActionError("Selecione o cliente relacionado ao documento.");
      return;
    }
    if (!file) {
      setActionError("Selecione um arquivo para enviar.");
      return;
    }
    if (
      !clientById.has(clientId) ||
      (caseId && !clientCases.some((c) => c.id === caseId))
    ) {
      setActionError("Confira o vínculo de cliente e processo.");
      return;
    }
    uploadMutation.mutate({ clientId, caseId: caseId || null, file });
  };

  const handleDownload = async (record: CaseDocumentRecord) => {
    setActionError(null);
    try {
      const signedUrl = await getCaseDocumentSignedUrl(record);
      await saveDocumentDownload(signedUrl, record.original_name);
    } catch (error) {
      setActionError(errorMessage(error));
    }
  };

  return (
    <>
      <section className="feature-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" /> NEKA · GESTÃO JURÍDICA
          </div>
          <h1>Documentos</h1>
          <p>
            Arquivos dos clientes e processos, protegidos pelo acesso do
            escritório.
          </p>
        </div>
      </section>

      <form
        className="panel feature-panel documents-upload-panel mb-5 grid gap-4 p-5 md:grid-cols-2"
        onSubmit={handleUpload}
      >
        <div className="md:col-span-2">
          <h2 className="text-base font-semibold">Enviar documento</h2>
          <p className="documents-help">
            Escolha o cliente e, opcionalmente, o processo relacionado.
          </p>
          <LinkedClient key={clientId} client={clientById.get(clientId)} />
        </div>

        <label className="text-sm">
          Cliente
          <select
            className="field-input"
            aria-label="Cliente"
            required
            disabled={
              clientsQuery.isPending ||
              clients.length === 0 ||
              uploadMutation.isPending
            }
            value={clientById.has(clientId) ? clientId : ""}
            onChange={(event) => {
              setClientId(event.target.value);
              setCaseId("");
            }}
          >
            <option value="">Selecione um cliente</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.full_name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm">
          Processo (opcional)
          <select
            className="field-input"
            aria-label="Processo (opcional)"
            value={clientCases.some((c) => c.id === caseId) ? caseId : ""}
            disabled={
              !clientId || clientCases.length === 0 || uploadMutation.isPending
            }
            onChange={(event) => setCaseId(event.target.value)}
          >
            <option value="">Sem processo vinculado</option>
            {clientCases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.benefit_type}
                {item.protocol_reference ? ` · ${item.protocol_reference}` : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm md:col-span-2">
          Arquivo
          <input
            id="case-document-file"
            className="field-input documents-file-input"
            type="file"
            accept={acceptedFileTypes}
            aria-label="Arquivo"
            required
            disabled={clients.length === 0 || uploadMutation.isPending}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
          <span className="documents-help">
            PDF, Word, Excel, JPG ou PNG. Tamanho máximo: 20 MB. O formato
            também é conferido antes do envio.
          </span>
        </label>

        {!clientsQuery.isPending &&
          clients.length === 0 &&
          !clientsQuery.isError && (
            <p className="documents-empty md:col-span-2" role="status">
              Cadastre um cliente antes de enviar documentos.{" "}
              <Link to="/clientes">Ir para Clientes</Link>
            </p>
          )}

        <div className="documents-upload-footer md:col-span-2">
          <p className="documents-help">
            Os arquivos ficam em armazenamento privado. Links de download
            expiram em 60 segundos.
          </p>
          <button
            className="primary-button"
            type="submit"
            disabled={
              uploadMutation.isPending ||
              clients.length === 0 ||
              !clientId ||
              !file
            }
          >
            <Icon name="plus" size={16} />
            {uploadMutation.isPending ? "Enviando…" : "Enviar documento"}
          </button>
        </div>
      </form>

      {actionError && (
        <p className="documents-alert" role="alert">
          {actionError}
        </p>
      )}
      {clientsQuery.isError || casesQuery.isError || documentsQuery.isError ? (
        <p className="documents-alert" role="alert">
          Não foi possível carregar os dados de documentos. Atualize a página ou
          tente novamente.
        </p>
      ) : null}

      <section className="panel feature-panel documents-list-panel">
        <div className="documents-list-heading">
          <div>
            <h2 className="text-base font-semibold">Arquivos do escritório</h2>
            <p className="documents-help">
              Somente documentos disponíveis para este escritório.
            </p>
          </div>
          <span className="soft-badge">
            {documentsQuery.data?.length === 1
              ? "1 documento"
              : (documentsQuery.data?.length ?? 0) + " documentos"}
          </span>
        </div>

        {documentsQuery.isPending ? (
          <p className="documents-empty" role="status">
            Carregando documentos…
          </p>
        ) : (documentsQuery.data?.length ?? 0) === 0 ? (
          <div className="empty-state">
            <Icon name="documents" size={28} />
            <strong>Nenhum documento enviado</strong>
            <span>
              Os arquivos enviados aparecerão aqui, vinculados aos clientes.
            </span>
          </div>
        ) : (
          <div className="documents-list">
            {documentsQuery.data?.map((record) => {
              const client = clientById.get(record.client_id);
              const linkedCase = record.case_id
                ? caseById.get(record.case_id)
                : null;
              return (
                <article className="document-row" key={record.id}>
                  <div className="document-file-icon" aria-hidden="true">
                    <Icon name="documents" size={20} />
                  </div>
                  <div className="document-copy">
                    <strong title={record.original_name}>
                      {record.original_name}
                    </strong>
                    <span>
                      {client?.full_name ?? "Cliente não encontrado"}
                      {linkedCase ? ` · ${linkedCase.benefit_type}` : ""}
                    </span>
                    <small>
                      {formatBytes(record.size_bytes)} · Enviado em{" "}
                      {formatDate(record.created_at)}
                    </small>
                  </div>
                  <div className="document-actions">
                    <button
                      className="text-button"
                      type="button"
                      aria-label={`Baixar documento: ${record.original_name}`}
                      onClick={() => void handleDownload(record)}
                    >
                      <Icon name="download" size={16} /> Baixar
                    </button>
                    {canDelete &&
                      (confirmDeleteId === record.id ? (
                        <div
                          className="document-confirm"
                          role="group"
                          aria-label={`Confirmar exclusão de ${record.original_name}`}
                        >
                          <button
                            className="text-button text-red-700"
                            type="button"
                            disabled={deleteMutation.isPending}
                            onClick={() => deleteMutation.mutate(record)}
                          >
                            Confirmar
                          </button>
                          <button
                            className="text-button"
                            type="button"
                            disabled={deleteMutation.isPending}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          className="text-button text-red-700"
                          type="button"
                          aria-label={`Excluir documento: ${record.original_name}`}
                          disabled={deleteMutation.isPending}
                          onClick={() => setConfirmDeleteId(record.id)}
                        >
                          <Icon name="trash" size={16} /> Excluir
                        </button>
                      ))}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
