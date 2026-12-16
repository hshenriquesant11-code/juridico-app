import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { useOrganization } from "../../app/providers/OrganizationContext";

type Choice = { id: string; label: string };
type Personal = {
  follow_all: boolean;
  case_ids: string[];
  notify_notices: boolean;
  notify_movements: boolean;
  notify_deadlines: boolean;
};
const initial: Personal = {
  follow_all: true,
  case_ids: [],
  notify_notices: true,
  notify_movements: true,
  notify_deadlines: true,
};
const titles = {
  notice: "Intimação nova ou alterada",
  movement: "Movimentação registrada",
  deadline: "Tarefa com vencimento amanhã",
};
type Entry = {
  id: string;
  category: keyof typeof titles;
  case_id: string | null;
  created_at: string;
  seen: boolean;
  item: string;
};
const preferences =
  "follow_all,case_ids,notify_notices,notify_movements,notify_deadlines";
export function PersonalAlerts({ cases }: { cases: Choice[] }) {
  const { authClient: client, user } = useAuth();
  const { organization } = useOrganization();
  const org = organization!.id;
  const uid = user!.id;
  const key = ["djen", org, uid];
  const cache = useQueryClient();
  const refresh = () => cache.invalidateQueries({ queryKey: key });
  const [draft, change] = useState<Personal | null>(null);
  const [filter, setFilter] = useState("");
  const settings = useQuery({
    queryKey: [...key, "settings"],
    queryFn: async () => {
      const { data, error } = await client!
        .from("judicial_preferences")
        .select(preferences)
        .eq("organization_id", org)
        .eq("user_id", uid)
        .maybeSingle();
      if (error) throw error;
      return { prefs: (data ?? initial) as Personal, active: !!data };
    },
  });
  const feed = useQuery({
    queryKey: [...key, "personal"],
    refetchInterval: 120000,
    queryFn: async () => {
      const { data, error } = await client!
        .from("personal_judicial_alerts")
        .select("id,case_id,category,item,created_at,seen")
        .eq("organization_id", org)
        .eq("user_id", uid)
        .eq("seen", false)
        .order("created_at", { ascending: false })
        .limit(21);
      if (error) throw error;
      return (data ?? []) as Entry[];
    },
  });
  const save = useMutation({
    mutationFn: async (value: Personal) => {
      const { error } = await client!
        .from("judicial_preferences")
        .upsert(
          {
            organization_id: org,
            user_id: uid,
            ...value,
            case_ids: value.follow_all ? [] : value.case_ids,
          },
          { onConflict: "organization_id,user_id" },
        )
        .select("user_id")
        .single();
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      change(null);
    },
  });
  const seen = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await client!
        .from("personal_judicial_alerts")
        .update({ seen: true })
        .eq("id", id)
        .eq("organization_id", org)
        .eq("user_id", uid)
        .select("id")
        .single();
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  const data = draft ?? settings.data?.prefs ?? initial;
  function edit(update: Partial<Personal>) {
    save.reset();
    change({ ...data, ...update });
  }
  const count = feed.data?.length ?? 0;
  const missing =
    !data.follow_all &&
    (!data.case_ids.length ||
      data.case_ids.some((id) => !cases.find((c) => c.id === id)));
  return (
    <section className="dj-personal">
      <h2>
        Meus avisos {count > 0 && <span>{count > 20 ? "20+" : count}</span>}
      </h2>
      <p>
        Só você vê esta lista. Marcar um aviso como lido aqui não altera a
        conferência da equipe. Os avisos ficam dentro da NEKA.
      </p>
      {feed.isError && (
        <p role="alert">
          Falha ao carregar avisos. Confira as fontes oficiais.
        </p>
      )}
      {settings.data?.active && feed.data && !count && (
        <p>Sem avisos pessoais pendentes.</p>
      )}
      {feed.data?.slice(0, 20).map((x) => (
        <article key={x.id}>
          <div>
            <strong>
              {x.category === "deadline"
                ? "Vencimento em " +
                  x.item.split("/")[1]?.split("-").reverse().join("/")
                : titles[x.category]}
            </strong>
            <p>
              {cases.find((c) => c.id === x.case_id)?.label ??
                "Caixa do escritório"}{" "}
              ·{" "}
              {new Date(x.created_at).toLocaleDateString("pt-BR", {
                timeZone: "America/Sao_Paulo",
              })}
            </p>
            {x.category === "notice" && (
              <small>DJEN #{x.item.split("/")[0]}</small>
            )}
          </div>
          <button disabled={seen.isPending} onClick={() => seen.mutate(x.id)}>
            Marcar como lido
          </button>
        </article>
      ))}
      {seen.isError && <p role="alert">Aviso ainda não confirmado.</p>}
      <details>
        <summary>
          {settings.data?.active
            ? "Configurar meus avisos"
            : "Escolher o que quero receber"}
        </summary>
        {settings.isError && (
          <p role="alert">Não foi possível consultar suas preferências.</p>
        )}
        {settings.data && (
          <>
            <p>
              Salve para acompanhar novas atualizações deste escritório. A
              seleção não muda as permissões da equipe.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!missing && !save.isPending) save.mutate(data);
              }}
            >
              <fieldset disabled={save.isPending}>
                <legend>Quais casos?</legend>
                <label className="dj-check">
                  <input
                    type="radio"
                    name="scope"
                    checked={data.follow_all}
                    onChange={() => edit({ follow_all: true })}
                  />
                  Todo o escritório, inclusive publicações sem caso vinculado
                </label>
                <label className="dj-check">
                  <input
                    type="radio"
                    name="scope"
                    checked={!data.follow_all}
                    onChange={() => edit({ follow_all: false })}
                  />
                  Somente os casos que eu escolher
                </label>
                {!data.follow_all && (
                  <>
                    <p>
                      Para intimações, vincule o número CNJ em Processos e
                      inscrições acompanhados. A busca isolada pela OAB pode
                      retornar publicações sem caso vinculado.
                    </p>
                    <label>
                      Localizar caso
                      <input
                        type="search"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                      />
                    </label>
                    <div className="dj-scope">
                      {cases
                        .filter((c) =>
                          c.label
                            .toLowerCase()
                            .includes(filter.trim().toLowerCase()),
                        )
                        .map((c) => (
                          <label className="dj-check" key={c.id}>
                            <input
                              type="checkbox"
                              checked={data.case_ids.includes(c.id)}
                              onChange={(e) =>
                                edit({
                                  case_ids: e.target.checked
                                    ? [...data.case_ids, c.id]
                                    : data.case_ids.filter((id) => id !== c.id),
                                })
                              }
                            />
                            {c.label}
                          </label>
                        ))}
                    </div>
                    <p>{data.case_ids.length} selecionado(s) de até 500.</p>
                    {missing && (
                      <p role="alert">
                        Escolha pelo menos um caso válido.{" "}
                        <button
                          type="button"
                          onClick={() => edit({ case_ids: [] })}
                        >
                          Limpar seleção
                        </button>
                      </p>
                    )}
                  </>
                )}
              </fieldset>
              <fieldset disabled={save.isPending}>
                <legend>Quais eventos?</legend>
                {(
                  [
                    ["notify_notices", "Novas intimações e alterações"],
                    ["notify_movements", "Movimentações do caso"],
                    [
                      "notify_deadlines",
                      "Véspera de tarefas com caso ou intimação vinculada",
                    ],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="dj-check">
                    <input
                      type="checkbox"
                      checked={data[k]}
                      onChange={(e) => edit({ [k]: e.target.checked })}
                    />
                    {label}
                  </label>
                ))}
                <p>Desmarque os três para pausar novos avisos pessoais.</p>
              </fieldset>
              <button
                type="submit"
                disabled={
                  save.isPending ||
                  missing ||
                  (!data.follow_all && data.case_ids.length > 500)
                }
              >
                {save.isPending ? "Salvando…" : "Salvar meus avisos"}
              </button>
              {save.isError && (
                <p role="alert">
                  As preferências não foram salvas. Confira os casos
                  selecionados.
                </p>
              )}
              {save.isSuccess && (
                <p role="status">Preferências salvas para este escritório.</p>
              )}
            </form>
          </>
        )}
      </details>
    </section>
  );
}
