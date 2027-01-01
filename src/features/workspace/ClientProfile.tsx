import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { useSections } from "../../app/providers/useSections";
import type { ClientRecord } from "../../repositories/operationalRepository";
type Identity = {
  cpf?: string;
  rg?: string;
  street?: string;
  neighborhood?: string;
  complement?: string;
  cep?: string;
  revision?: string;
};

function useIdentity(org: string, client?: ClientRecord) {
  const { authClient, user } = useAuth();
  return useQuery({
    queryKey: ["client-identity", org, user?.id, client?.id],
    enabled: !!client,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await authClient!.rpc("client_identity", {
        p_org: org,
        p_client: client!.id,
      });
      if (error || !data || data.revision !== client!.updated_at) throw Error();
      return data as Identity;
    },
  });
}
function ClientDetails({ client }: { client: ClientRecord }) {
  const q = useIdentity(client.organization_id, client);
  const [show, set] = useState(false);
  if (q.isPending) return <p role="status">Consultando ficha…</p>;
  if (q.isError)
    return (
      <p role="alert">
        Não foi possível abrir a ficha. Atualize a página.
        <span data-nia-recovery="" />
      </p>
    );
  const { cpf, rg, street, neighborhood, complement, cep } = q.data;
  const place = [
    street,
    complement,
    neighborhood,
    client.city,
    client.state,
    cep,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <p>{client.full_name}</p>
      <p>
        CPF{" "}
        {cpf
          ? show
            ? cpf.replace(/^(...)(...)(...)(..)$/, "$1.$2.$3-$4")
            : "•••.•••.•••-" + cpf.slice(-2)
          : "não cadastrado"}
      </p>
      <p>RG {rg ? (show ? rg : "••••••") : "não cadastrado"}</p>
      {show && <p>{place || "Sem endereço"}</p>}
      <button type="button" className="text-button" onClick={() => set(!show)}>
        {show ? "Ocultar dados" : "Mostrar identificação e endereço"}
      </button>
    </>
  );
}
export function LinkedClient({ client }: { client?: ClientRecord }) {
  const { can } = useSections();
  const [open, set] = useState(false);
  if (!client || !can("identidade") || !can("clientes")) return null;
  return (
    <details
      className="office-linked"
      onToggle={(e) => set(e.currentTarget.open)}
    >
      <summary>Ficha do cliente</summary>
      {open && <ClientDetails key={client.id} client={client} />}
    </details>
  );
}
export function ClientProfile({
  org,
  client,
  finish,
}: {
  org: string;
  client?: ClientRecord;
  finish: (id?: string) => void;
}) {
  const { can } = useSections();
  const { authClient } = useAuth();
  const cache = useQueryClient();
  const sensitive = can("identidade");
  const q = useIdentity(org, sensitive ? client : undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (client && sensitive && (q.isPending || q.isError))
    return (
      <div className="office-profile">
        <p role="status">
          {q.isPending
            ? "Abrindo ficha…"
            : "A ficha mudou ou está indisponível. Atualize a página antes de editar."}
        </p>
        <button onClick={() => finish()}>Fechar</button>
      </div>
    );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await authClient!.rpc("save_client_profile", {
        p_org: org,
        p_client: client?.id ?? null,
        p_revision: client?.updated_at ?? null,
        p_form: form,
      });
      if (error || typeof data !== "string") {
        setMessage(
          error?.code === "40001"
            ? "A ficha mudou. Atualize a página antes de editar."
            : error?.code === "22023"
              ? "Confira o CPF, o nome e o estado."
              : "Não foi possível salvar. Confira os campos e suas permissões.",
        );
        return;
      }
      await Promise.all(
        ["clients", "dashboard", "client-identity", "documents-clients"].map(
          (key) => cache.invalidateQueries({ queryKey: [key, org] }),
        ),
      );
      finish(data);
    } catch {
      setMessage(
        "Falha na conexão. Atualize a lista antes de tentar novamente.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="office-profile" onSubmit={save} autoComplete="off">
      <h2>{client ? "Editar cliente" : "Cadastrar cliente"}</h2>
      <div className="office-fields">
        <label>
          Nome completo
          <input
            autoFocus
            required
            minLength={3}
            maxLength={120}
            className="field-input"
            name="full_name"
            defaultValue={client?.full_name}
          />
        </label>
        <label>
          Telefone
          <input
            type="tel"
            maxLength={24}
            className="field-input"
            name="phone"
            defaultValue={client?.phone ?? ""}
          />
        </label>
        <label>
          E-mail
          <input
            type="email"
            maxLength={254}
            className="field-input"
            name="email"
            defaultValue={client?.email ?? ""}
          />
        </label>
        <label>
          Cidade
          <input
            maxLength={100}
            className="field-input"
            name="city"
            defaultValue={client?.city ?? ""}
          />
        </label>
        <label>
          UF
          <input
            maxLength={2}
            pattern="[A-Za-z]{2}"
            placeholder="PA"
            className="field-input"
            name="state"
            defaultValue={client?.state ?? ""}
          />
        </label>
      </div>
      {sensitive && (
        <fieldset>
          <legend>Identificação e endereço · opcionais</legend>
          <p>
            Preencha apenas o necessário. Quem tiver permissão poderá consultar
            a mesma ficha em Casos e Documentos.
          </p>
          <div className="office-fields">
            <label>
              CPF
              <input
                name="cpf"
                inputMode="numeric"
                className="field-input"
                maxLength={14}
                pattern="[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}-?[0-9]{2}"
                defaultValue={q.data?.cpf ?? ""}
                placeholder="000.000.000-00"
              />
            </label>
            <label>
              RG
              <input
                name="rg"
                className="field-input"
                maxLength={30}
                defaultValue={q.data?.rg ?? ""}
              />
            </label>
            <label>
              CEP
              <input
                name="cep"
                className="field-input"
                inputMode="numeric"
                maxLength={9}
                pattern="[0-9]{5}-?[0-9]{3}"
                defaultValue={q.data?.cep ?? ""}
                placeholder="00000-000"
              />
            </label>
            <label>
              Logradouro e número
              <input
                name="street"
                className="field-input"
                maxLength={180}
                defaultValue={q.data?.street ?? ""}
              />
            </label>
            <label>
              Bairro
              <input
                name="neighborhood"
                className="field-input"
                maxLength={90}
                defaultValue={q.data?.neighborhood ?? ""}
              />
            </label>
            <label>
              Complemento
              <input
                name="complement"
                className="field-input"
                maxLength={100}
                defaultValue={q.data?.complement ?? ""}
              />
            </label>
          </div>
        </fieldset>
      )}
      {message && (
        <p role="alert">
          {message}
          <span data-nia-recovery="" />
        </p>
      )}
      <div className="office-actions">
        <button type="submit" disabled={busy} className="primary-button">
          {busy ? "Salvando…" : client ? "Salvar alterações" : "Salvar cliente"}
        </button>
        <button
          type="button"
          disabled={busy}
          className="text-button"
          onClick={() => finish()}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
