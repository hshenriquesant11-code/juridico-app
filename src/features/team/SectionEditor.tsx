import { teamError } from "./teamError";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { sections } from "../../app/providers/useSections";

export function SectionEditor({
  org,
  id,
  name,
}: {
  org: string;
  id: string;
  name: string;
}) {
  const { authClient } = useAuth();
  const [open, toggle] = useState(false);
  const [draft, set] = useState<string[] | null>(null);
  async function request(values?: string[]) {
    const { data, error } = await authClient!.rpc("office_sections", {
      p_org: org,
      p_user: id,
      ...(values ? { p_sections: values } : {}),
    });
    if (error) throw error;
    if (!Array.isArray(data)) throw Error();
    return data as string[];
  }
  const q = useQuery({
    queryKey: ["member-sections", org, id],
    enabled: open,
    queryFn: () => request(),
    retry: 1,
  });
  const selected = draft ?? q.data ?? [];
  const save = useMutation({
    mutationFn: () => request(selected),
    onSuccess: async () => {
      await q.refetch();
      set(null);
    },
  });
  return (
    <div className="section-editor">
      <button
        type="button"
        aria-label={"Permissões de " + name}
        aria-expanded={open}
        className="text-button"
        onClick={() => {
          toggle(!open);
          set(null);
          save.reset();
        }}
      >
        Permissões por seção
      </button>
      {open && (
        <fieldset disabled={save.isPending || q.isFetching}>
          <legend>Acesso de {name}</legend>
          <p>
            A função define o que a pessoa pode fazer em cada seção. O
            financeiro é exclusivo da administração.
          </p>
          {q.isPending ? (
            <p>Consultando…</p>
          ) : q.isError ? (
            <p role="alert">
              Não foi possível carregar as permissões.{" "}
              <button onClick={() => void q.refetch()}>Tentar novamente</button>
              <span data-nia-recovery="team" />
            </p>
          ) : (
            <>
              {Object.entries(sections).map(([key, label]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={selected.includes(key)}
                    disabled={
                      key === "identidade" && !selected.includes("clientes")
                    }
                    onChange={(e) => {
                      save.reset();
                      set(
                        e.target.checked
                          ? [...selected, key]
                          : selected.filter(
                              (x) =>
                                x !== key &&
                                (key !== "clientes" || x !== "identidade"),
                            ),
                      );
                    }}
                  />
                  {label}
                </label>
              ))}
              {!selected.includes("clientes") && (
                <p>
                  Libere Clientes para vincular novos casos e arquivos. A
                  identificação pessoal é opcional.
                </p>
              )}
              <button
                className="team-button team-button-primary"
                disabled={!draft}
                onClick={() => save.mutate()}
                type="button"
              >
                {save.isPending ? "Salvando…" : "Salvar permissões"}
              </button>
              {save.isSuccess && <p role="status">Permissões salvas.</p>}
              {save.isError && (
                <p role="alert">
                  {teamError(save.error, "sections")}
                  <span data-nia-recovery="team" />
                </p>
              )}
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}
