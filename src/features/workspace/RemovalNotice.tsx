import { useRef, useEffect } from "react";
import { Link } from "react-router-dom";
import { useSections } from "../../app/providers/useSections";
import { dependency, operationError } from "../../lib/operationError";
import "./removal.css";

export function RemovalNotice({
  error,
  id,
  client,
  close,
  ownerId,
}: {
  error: Error;
  id: string;
  client: boolean;
  close: () => void;
  ownerId?: string;
}) {
  const { can } = useSections();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [error]);
  const reason = dependency(error);
  const key = encodeURIComponent(id);
  const route =
    reason === "cases" && client && can("casos")
      ? ["/casos?vinculo=" + key, "Ver casos vinculados"]
      : reason === "tasks" && can("tarefas")
        ? [
            "/tarefas?" + (client ? "doCliente" : "doCaso") + "=" + key,
            "Ver tarefas vinculadas",
          ]
        : reason === "documents" &&
            can("documentos") &&
            can("clientes") &&
            (client || ownerId)
          ? [
              "/documentos?filtrar=1&cliente=" +
                encodeURIComponent(client ? id : ownerId!) +
                (client ? "" : "&caso=" + key),
              "Consultar documentos",
            ]
          : reason === "leads" && can("leads")
            ? ["/leads?origemCliente=" + key, "Ver lead de origem"]
            : null;
  return (
    <div className="removal-notice" role="alert" tabIndex={-1} ref={ref}>
      <strong>
        {reason
          ? client
            ? "Não foi possível excluir este cliente"
            : "Não foi possível excluir este caso"
          : "Não foi possível confirmar a exclusão"}
      </strong>
      <p>
        {operationError(
          error,
          "Atualize a lista para verificar se o cadastro ainda aparece. Se a dúvida continuar, fale com o suporte.",
        )}
      </p>
      {reason && (
        <p>
          {client
            ? "A ficha continua inativa e o histórico foi preservado."
            : "O caso foi mantido. Para preservar o histórico, você pode arquivá-lo alterando a etapa."}
        </p>
      )}
      {route && (
        <Link className="text-button" to={route[0]}>
          {route[1]}
        </Link>
      )}
      <button type="button" className="text-button" onClick={close}>
        {reason && client ? "Manter inativo" : "Fechar aviso"}
      </button>
      <span data-nia-recovery={reason ?? ""} />
    </div>
  );
}
