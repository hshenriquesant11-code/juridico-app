import { ProcessNotebook } from "./ProcessNotebook";
import { NiaDocuments } from "./NiaDocuments";
import { LinkedClient } from "../workspace/ClientProfile";
import { saveDocumentDownload } from "./saveDocumentDownload";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { useSections } from "../../app/providers/useSections";
import { Icon } from "../../components/ui/Icon";
import {
  createTask,
  getTasks,
  getCases,
  getClients,
  type CaseRecord,
} from "../../repositories/operationalRepository";
import {
  deleteCaseDocument,
  getCaseDocumentSignedUrl,
  getCaseDocuments,
  uploadCaseDocument,
  verifyCaseDocumentPublication,
  DocumentOperationError,
  PendingPublication,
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
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function caseLabel(item: CaseRecord) {
  return [
    `NEK-${item.id.slice(0, 8).toUpperCase()}`,
    item.protocol_reference,
    item.benefit_type,
  ]
    .filter(Boolean)
    .join(" · ");
}

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof DocumentOperationError ? error.message : fallback;
}

export function DocumentsPage() {
  const { organization } = useOrganization();
  const { user } = useAuth();
  const { can } = useSections();
  const canTasks = can("tarefas");
  const canDownload = can("documentos");
  const canViewClients = can("clientes");
  const canViewCases = can("casos");
  const organizationId = organization?.id ?? "";
  const canDelete =
    organization?.role === "owner" || organization?.role === "admin";
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filterOwner =
    canViewClients && params.get("filtrar") === "1"
      ? params.get("cliente")
      : null;
  const filterCase = filterOwner && canViewCases ? params.get("caso") : null;
  const linkedList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (filterOwner) linkedList.current?.focus();
  }, [filterOwner, filterCase]);
  const [clientId, setClientId] = useState(
    canViewClients ? (params.get("cliente") ?? "") : "",
  );
  const [caseId, setCaseId] = useState(
    canViewClients && canViewCases ? (params.get("caso") ?? "") : "",
  );
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<{
    source: File | CaseDocumentRecord;
    scope: AbortSignal;
    initial?: File[];
    compare?: boolean;
  }>();
  const pairPdf = useRef<HTMLInputElement>(null);
  const [pairError, setPairError] = useState("");
  const localPdf = useRef<HTMLInputElement>(null);
  const launch = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (
      canDownload &&
      organizationId &&
      window.location.hash === "#nia-documentos"
    ) {
      launch.current?.focus();
    }
  }, [organizationId, canDownload]);
  function analyze(
    source: File | CaseDocumentRecord,
    initial?: File[],
    compare = false,
  ) {
    setPairError("");
    const scope = downloads.current?.signal;
    if (scope && !scope.aborted && canDownload)
      setAnalysis({ source, scope, initial, compare });
  }
  const downloads = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    downloads.current = controller;
    const clear = () => setAnalysis(undefined);
    controller.signal.addEventListener("abort", clear, { once: true });
    return () => {
      controller.abort();
      downloads.current = null;
    };
  }, [
    organizationId,
    organization?.role,
    user?.id,
    canDownload,
    canTasks,
    canViewClients,
    canViewCases,
  ]);

  const clientsQuery = useQuery({
    queryKey: ["clients", organizationId],
    queryFn: () => getClients(organizationId),
    enabled: Boolean(organizationId) && canViewClients,
  });
  const casesQuery = useQuery({
    queryKey: ["cases", organizationId],
    queryFn: () => getCases(organizationId),
    enabled: Boolean(organizationId) && canViewCases,
  });
  const documentsQuery = useQuery({
    queryKey: ["case-documents", organizationId],
    queryFn: () => getCaseDocuments(organizationId),
    enabled: Boolean(organizationId) && canDownload,
  });

  const clients = useMemo(
    () =>
      canViewClients && !clientsQuery.isError ? (clientsQuery.data ?? []) : [],
    [canViewClients, clientsQuery.data, clientsQuery.isError],
  );
  const cases = useMemo(
    () => (canViewCases && !casesQuery.isError ? (casesQuery.data ?? []) : []),
    [canViewCases, casesQuery.data, casesQuery.isError],
  );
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

  const documents =
    canDownload && !documentsQuery.isError ? (documentsQuery.data ?? []) : [];
  const saved = analysis?.source instanceof File ? undefined : analysis?.source;
  const linkedCases = cases.filter(
    (c) =>
      c.organization_id === organizationId &&
      (!saved ||
        (c.client_id === saved.client_id &&
          (!saved.case_id || saved.case_id === c.id))),
  );
  const reviewContext = {
    user: user?.id,
    client: saved?.client_id,
    org: organizationId,
    cases: canViewCases ? linkedCases : [],
    fixed: saved?.case_id ?? undefined,
    documents: documents.filter(
      (d) =>
        d.id !== saved?.id &&
        d.organization_id === organizationId &&
        d.status === "available",
    ),
    loadTasks:
      canTasks && canViewCases && analysis
        ? async (id: string) => {
            if (analysis.scope.aborted || !linkedCases.some((c) => c.id === id))
              throw Error();
            const rows = await getTasks(organizationId, id);
            analysis.scope.throwIfAborted();
            return rows.filter(
              (t) => t.organization_id === organizationId && t.case_id === id,
            );
          }
        : undefined,
  };
  const options =
    canTasks && canViewClients && canViewCases && linkedCases.length
      ? {
          fixed: saved?.case_id ?? undefined,
          cases: linkedCases.map((c) => ({ id: c.id, name: caseLabel(c) })),
          async save(id: string, title: string, date: string) {
            const entry = linkedCases.find((c) => c.id === id);
            if (
              !entry ||
              !analysis ||
              analysis.scope.aborted ||
              !canDownload ||
              !canTasks
            )
              throw Error();
            const task = await createTask(organizationId, {
              title,
              case_id: id,
              client_id: entry.client_id,
              due_date: date || null,
            });
            await queryClient.invalidateQueries({
              queryKey: ["tasks", organizationId],
            });
            void queryClient.invalidateQueries({
              queryKey: ["dashboard", organizationId],
            });
            return task?.id;
          },
        }
      : undefined;
  const term = normalize(search.trim());
  const searchedDocuments = term
    ? documents.filter((record) => {
        const linkedCase = record.case_id && caseById.get(record.case_id);
        return normalize(
          [
            record.original_name,
            clientById.get(record.client_id)?.full_name,
            linkedCase && caseLabel(linkedCase),
          ].join(" "),
        ).includes(term);
      })
    : documents;

  const visibleDocuments = filterOwner
    ? searchedDocuments.filter(
        (d) =>
          d.client_id === filterOwner &&
          (!filterCase || d.case_id === filterCase),
      )
    : searchedDocuments;
  function clearFile() {
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  const uploadMutation = useMutation({
    mutationFn: (
      input:
        | { documentId: string }
        | {
            clientId: string;
            caseId: string | null;
            file: File;
          },
    ) =>
      "documentId" in input
        ? verifyCaseDocumentPublication(organizationId, input.documentId)
        : uploadCaseDocument(
            organizationId,
            input.clientId,
            input.caseId,
            input.file,
          ),
    onSuccess: async () => {
      clearFile();
      setActionError(null);
      await queryClient.invalidateQueries({
        queryKey: ["case-documents", organizationId],
      });
    },
    onError: (error) => setActionError(errorMessage(error, "Falha no envio")),
  });
  const pendingPublication =
    uploadMutation.error instanceof PendingPublication
      ? uploadMutation.error
      : null;
  const verifying =
    uploadMutation.isPending && "documentId" in uploadMutation.variables;
  const uploadLocked = uploadMutation.isPending || !!pendingPublication;
  const submitting = useRef(false);

  const deleteMutation = useMutation({
    mutationFn: (record: CaseDocumentRecord) =>
      deleteCaseDocument(organizationId, record.id, record.storage_path),
    onMutate: () => {
      if (uploadMutation.isSuccess) uploadMutation.reset();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["case-documents", organizationId],
      });
      setConfirmDeleteId(null);
      setActionError(null);
    },
    onError: () => {
      setConfirmDeleteId(null);
      setActionError(null);
    },
  });

  const handleUpload = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !canDownload ||
      !canViewClients ||
      uploadMutation.isPending ||
      submitting.current
    )
      return;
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
    submitting.current = true;
    uploadMutation.mutate(
      pendingPublication
        ? { documentId: pendingPublication.documentId }
        : { clientId, caseId: caseId || null, file },
      {
        onSettled: () => {
          submitting.current = false;
        },
      },
    );
  };

  const handleDownload = async (record: CaseDocumentRecord) => {
    const signal = downloads.current?.signal;
    if (
      !signal ||
      signal.aborted ||
      !canDownload ||
      record.organization_id !== organizationId
    )
      return;
    setActionError(null);
    try {
      const signedUrl = await getCaseDocumentSignedUrl(record);
      if (signal.aborted) return;
      await saveDocumentDownload(signedUrl, record.original_name, signal);
    } catch (error) {
      if (!signal.aborted)
        setActionError(
          errorMessage(
            error,
            "Não foi possível baixar o documento. Tente novamente.",
          ),
        );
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

      {canDownload && organizationId && (
        <>
          <section
            id="nia-documentos"
            tabIndex={-1}
            ref={launch}
            className="nia-launch"
            aria-label="NIA Documentos"
          >
            <div>
              <strong>NIA Documentos</strong>
              <span className="nd-version">1.6</span>
              <p>
                Reúna até 6 PDFs no dossiê, compare argumentos e faça perguntas
                em sequência. Salve o que importa por processo. Leitura local de
                até 20 MB e 600 páginas por PDF.
              </p>
            </div>
            <input
              hidden
              ref={localPdf}
              multiple
              type="file"
              accept=".pdf,application/pdf"
              aria-label="PDF para análise local"
              onChange={(e) => {
                const selected = Array.from(e.currentTarget.files ?? []);
                e.currentTarget.value = "";
                if (selected[0]) analyze(selected[0], selected.slice(1));
              }}
            />
            <input
              hidden
              type="file"
              accept="application/pdf,.pdf"
              multiple
              ref={pairPdf}
              aria-label="Dois PDFs para comparação"
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                if (!files.length) return;
                if (
                  files.length !== 2 ||
                  files.some(
                    (file) =>
                      !(
                        /\.pdf$/i.test(file.name) ||
                        file.type === "application/pdf"
                      ),
                  )
                ) {
                  setPairError(
                    "Selecione exatamente dois PDFs. Para reunir mais arquivos, use Analisar PDF do dispositivo.",
                  );
                  return;
                }
                analyze(files[0], [files[1]], true);
              }}
            />
            <button
              type="button"
              className="nia-pair-link"
              onClick={() => pairPdf.current?.click()}
            >
              <Icon name="compare" size={17} /> Comparar duas versões
            </button>
            {pairError && <p role="alert">{pairError}</p>}
            <button type="button" onClick={() => localPdf.current?.click()}>
              Analisar PDF do dispositivo
            </button>
            {canViewCases && !analysis && (
              <ProcessNotebook
                key={JSON.stringify([user?.id, organizationId])}
                cases={cases}
                user={user?.id}
                org={organizationId}
              />
            )}
          </section>
          {analysis &&
            !analysis.scope.aborted &&
            (analysis.source instanceof File ||
              documents.some(
                (d) =>
                  d.id === (analysis.source as CaseDocumentRecord).id &&
                  d.case_id ===
                    (analysis.source as CaseDocumentRecord).case_id &&
                  d.client_id ===
                    (analysis.source as CaseDocumentRecord).client_id &&
                  d.storage_path ===
                    (analysis.source as CaseDocumentRecord).storage_path &&
                  d.status === "available" &&
                  d.organization_id === organizationId,
              )) && (
              <NiaDocuments
                record={analysis.source}
                initial={analysis.initial}
                compare={analysis.compare}
                context={reviewContext}
                options={options}
                close={() => setAnalysis(undefined)}
              />
            )}
        </>
      )}
      {!canViewClients ? (
        <p className="mb-5 text-sm" role="status">
          Para enviar documentos, solicite acesso à seção Clientes.
        </p>
      ) : (
        <form
          className="panel feature-panel documents-upload-panel mb-5 grid gap-4 p-5 md:grid-cols-2"
          onSubmit={handleUpload}
        >
          <div className="md:col-span-2">
            <h2 className="text-base font-semibold">Enviar documento</h2>
            <p className="documents-help">
              {canViewCases
                ? "Escolha o cliente e, opcionalmente, o processo relacionado."
                : "Sem acesso a Casos, o documento será vinculado apenas ao cliente."}
            </p>
            <LinkedClient key={clientId} client={clientById.get(clientId)} />
          </div>

          <label className={canViewCases ? "text-sm" : "text-sm md:col-span-2"}>
            Cliente
            <select
              className="field-input"
              aria-label="Cliente"
              required
              disabled={
                clientsQuery.isPending || clients.length === 0 || uploadLocked
              }
              value={clientById.has(clientId) ? clientId : ""}
              onChange={(event) => {
                clearFile();
                setActionError(null);
                uploadMutation.reset();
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

          {canViewCases && (
            <label className="text-sm">
              Processo (opcional)
              <select
                className="field-input"
                aria-label="Processo (opcional)"
                value={clientCases.some((c) => c.id === caseId) ? caseId : ""}
                disabled={!clientId || clientCases.length === 0 || uploadLocked}
                onChange={(event) => {
                  setActionError(null);
                  uploadMutation.reset();
                  setCaseId(event.target.value);
                }}
              >
                <option value="">Sem processo vinculado</option>
                {clientCases.map((item) => (
                  <option key={item.id} value={item.id}>
                    {caseLabel(item)}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="text-sm md:col-span-2">
            Arquivo
            <input
              ref={fileInput}
              id="case-document-file"
              className="field-input documents-file-input"
              type="file"
              accept={acceptedFileTypes}
              aria-label="Arquivo"
              required
              disabled={!clientById.has(clientId) || uploadLocked}
              onChange={(event) => {
                setActionError(null);
                uploadMutation.reset();
                setFile(event.target.files?.[0] ?? null);
              }}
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
              {verifying
                ? "Verificando envio…"
                : pendingPublication
                  ? "Verificar envio"
                  : uploadMutation.isPending
                    ? file
                      ? "Enviando…"
                      : "Atualizando lista…"
                    : "Enviar documento"}
            </button>
            {pendingPublication && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  clearFile();
                  uploadMutation.reset();
                  setActionError(
                    "Confira a lista antes de reenviar o mesmo arquivo.",
                  );
                  void documentsQuery.refetch();
                }}
              >
                Fechar sem reenviar
              </button>
            )}
          </div>
        </form>
      )}

      {actionError && (
        <div className="documents-alert" role="alert">
          <span>{actionError}</span>
          {actionError === "Falha no envio" && (
            <p>
              Confira a conexão e a lista de documentos antes de reenviar.
              Verifique se o cliente e o arquivo selecionados estão corretos.
            </p>
          )}
          {uploadMutation.isError && !pendingPublication && (
            <button
              type="button"
              className="text-button"
              disabled={
                clientsQuery.isFetching ||
                casesQuery.isFetching ||
                documentsQuery.isFetching
              }
              onClick={() => {
                if (canViewClients) void clientsQuery.refetch();
                if (canViewCases) void casesQuery.refetch();
                void documentsQuery.refetch();
              }}
            >
              Atualizar vínculos e lista
            </button>
          )}
          <span data-nia-recovery="" />
        </div>
      )}
      {(canViewClients && clientsQuery.isError) ||
      (canViewCases && casesQuery.isError) ? (
        <p className="documents-alert" role="alert">
          Não foi possível carregar os dados vinculados aos documentos. Atualize
          a página.
          <span data-nia-recovery="" />
        </p>
      ) : null}
      {documentsQuery.isError ? (
        <div className="documents-alert" role="alert">
          {uploadMutation.isSuccess
            ? "Documento enviado. Não foi possível atualizar a lista. Não reenvie o arquivo."
            : "Não foi possível carregar a lista de documentos."}{" "}
          <button
            className="text-button"
            type="button"
            disabled={documentsQuery.isFetching}
            onClick={() => void documentsQuery.refetch()}
          >
            {documentsQuery.isFetching ? "Atualizando…" : "Atualizar lista"}
          </button>
          <span data-nia-recovery="" />
        </div>
      ) : uploadMutation.isSuccess ? (
        <p className="mb-3 text-sm" role="status">
          Documento enviado.
        </p>
      ) : null}

      <section
        className="panel feature-panel documents-list-panel"
        data-nia="document-list"
      >
        {filterOwner && (
          <div ref={linkedList} tabIndex={-1} className="task-selection">
            <span>
              {filterCase
                ? "Documentos vinculados ao caso"
                : "Documentos vinculados ao cliente"}
            </span>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setSearch("");
                setParams({});
              }}
            >
              Ver todos os documentos
            </button>
          </div>
        )}
        <div className="documents-list-heading">
          <div>
            <h2 className="text-base font-semibold">Arquivos do escritório</h2>
            <p className="documents-help">
              Somente documentos disponíveis para este escritório.
            </p>
          </div>
          {canDownload && !documentsQuery.isError && documentsQuery.data && (
            <span className="soft-badge">
              {visibleDocuments.length === 1
                ? "1 documento"
                : visibleDocuments.length + " documentos"}
            </span>
          )}
        </div>
        {documents.length > 0 && (
          <input
            className="field-input mt-3"
            type="search"
            data-nia="document-search"
            aria-label="Buscar documentos"
            placeholder={[
              "Nome do arquivo",
              canViewClients && "cliente",
              canViewCases && "processo ou protocolo",
            ]
              .filter(Boolean)
              .join(", ")}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setConfirmDeleteId(null);
            }}
          />
        )}

        {documentsQuery.isPending ? (
          <p className="documents-empty" role="status">
            Carregando documentos…
          </p>
        ) : documents.length === 0 ? (
          !documentsQuery.isError && (
            <div className="empty-state">
              <Icon name="documents" size={28} />
              <strong>Nenhum documento enviado</strong>
              <span>
                Os arquivos enviados aparecerão aqui, vinculados aos clientes.
              </span>
            </div>
          )
        ) : visibleDocuments.length === 0 ? (
          <p className="documents-empty" role="status">
            {filterOwner && !term
              ? "Nenhum documento disponível neste vínculo. Se a exclusão continuar bloqueada, peça ao suporte para verificar os registros pendentes."
              : "Nenhum documento corresponde à busca."}
          </p>
        ) : (
          <div className="documents-list">
            {visibleDocuments.map((record) => {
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
                    {confirmDeleteId === record.id && (
                      <p role="status">
                        Excluir este arquivo do escritório? A exclusão é
                        permanente. Cancele para manter o documento.
                      </p>
                    )}
                    {deleteMutation.isError &&
                      deleteMutation.variables.id === record.id && (
                        <div className="documents-alert" role="alert">
                          {errorMessage(
                            deleteMutation.error,
                            "Não foi possível confirmar a exclusão. Confira a lista antes de repetir.",
                          )}{" "}
                          <button
                            className="text-button"
                            type="button"
                            disabled={documentsQuery.isFetching}
                            onClick={() => void documentsQuery.refetch()}
                          >
                            Atualizar lista
                          </button>
                          <span data-nia-recovery="" />
                        </div>
                      )}
                    {canViewClients && (
                      <span>
                        {client?.full_name ?? "Cliente não encontrado"}
                      </span>
                    )}
                    {linkedCase && (
                      <div className="wrap-anywhere text-xs text-slate-600">
                        {caseLabel(linkedCase)}
                      </div>
                    )}
                    <small>
                      {formatBytes(record.size_bytes)} · Enviado em{" "}
                      {formatDate(record.created_at)}
                    </small>
                  </div>
                  <div className="document-actions">
                    {record.mime_type === "application/pdf" &&
                      record.status === "available" &&
                      record.organization_id === organizationId && (
                        <button
                          type="button"
                          className="text-button nia-analyze"
                          onClick={() => analyze(record)}
                          aria-label={`Analisar com a NIA: ${record.original_name}`}
                        >
                          Analisar com a NIA
                        </button>
                      )}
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
                          onClick={() => {
                            deleteMutation.reset();
                            setConfirmDeleteId(record.id);
                          }}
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
