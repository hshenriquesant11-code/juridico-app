import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";

interface Props {
  org: string;
  source: string;
  watchId: string;
  fixedCase: string;
  candidates: { id: string; label: string }[];
  tasks: string[];
  canCreate: boolean;
}
type Draft = { request: string; count: number };
interface FormValues {
  p_org: string;
  p_source: string;
  p_watch: string;
  p_case: string;
  p_title: string;
  p_date: string;
  p_responsible: string;
  p_request: string;
  p_expected_count: number;
}

export function NoticeTasks({
  org,
  source,
  watchId,
  fixedCase,
  candidates,
  tasks,
  canCreate,
}: Props) {
  const { authClient, user } = useAuth();
  const cache = useQueryClient();
  const busy = useRef(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const save = useMutation({
    retry: false,
    gcTime: 0,
    networkMode: "always",
    mutationFn: async (values: FormValues) => {
      const { data, error } = await authClient!.rpc("create_djen_task", values);
      if (error || typeof data !== "string" || !data)
        throw new Error("Não foi possível confirmar a gravação.");
      return data;
    },
    onSuccess: async () => {
      setDraft(null);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["djen", org, user?.id] }),
        cache.invalidateQueries({
          queryKey: ["djen-task-links", org, user?.id],
        }),
        cache.invalidateQueries({ queryKey: ["tasks", org] }),
        cache.invalidateQueries({ queryKey: ["dashboard", org] }),
      ]);
    },
    onSettled: () => {
      busy.current = false;
    },
  });
  const ids =
    save.data && !tasks.includes(save.data) ? [...tasks, save.data] : tasks;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft || !user || busy.current || !canCreate) return;
    const data = new FormData(e.currentTarget);
    const caseId = fixedCase || String(data.get("case") ?? "");
    const title = String(data.get("title") ?? "").trim();
    const due = String(data.get("due") ?? "");
    if (
      !data.has("confirmed") ||
      !due ||
      !candidates.some((c) => c.id === caseId)
    )
      return;
    if (title.length < 3) {
      const input = e.currentTarget.querySelector<HTMLInputElement>(
        'input[name="title"]',
      )!;
      input.setCustomValidity("Digite ao menos três caracteres.");
      input.reportValidity();
      return;
    }
    busy.current = true;
    save.mutate({
      p_org: org,
      p_source: source,
      p_watch: watchId,
      p_case: caseId,
      p_title: title,
      p_date: due,
      p_responsible: user.id,
      p_request: draft.request,
      p_expected_count: draft.count,
    });
  }
  return (
    <div className="dj-linked-tasks">
      {save.isSuccess && (
        <p role="status">
          Tarefa salva na agenda. A conferência da publicação não mudou.
        </p>
      )}
      <div className="dj-actions">
        {ids.map((id, i) => (
          <Link key={id} to={"/tarefas?tarefa=" + encodeURIComponent(id)}>
            Ver tarefa{ids.length > 1 ? " " + (i + 1) : ""}
          </Link>
        ))}
        {canCreate && candidates.length > 0 && !draft && (
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              setDraft({ request: crypto.randomUUID(), count: ids.length });
            }}
          >
            {ids.length ? "Criar outra tarefa" : "Criar tarefa"}
          </button>
        )}
      </div>
      {canCreate && !candidates.length && (
        <p>Para criar uma tarefa, confira o caso e o número CNJ em Casos.</p>
      )}
      {canCreate && draft && (
        <form onSubmit={submit} aria-label="Tarefa da intimação">
          <p>
            Confira a publicação e escolha a data. A NEKA não calcula prazos
            legais.
          </p>
          {fixedCase ? (
            <p>Caso confirmado pelo acompanhamento · {candidates[0]?.label}</p>
          ) : (
            <label>
              Processo desta intimação
              <select
                required
                name="case"
                defaultValue=""
                disabled={save.isPending}
              >
                <option value="">Selecione o caso conferido</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Título da tarefa
            <input
              name="title"
              required
              minLength={3}
              maxLength={160}
              disabled={save.isPending}
              defaultValue="Conferir publicação"
              onInput={(e) => e.currentTarget.setCustomValidity("")}
            />
          </label>
          <label>
            Vencimento conferido
            <input name="due" type="date" required disabled={save.isPending} />
          </label>
          <label className="dj-check">
            <input
              type="checkbox"
              name="confirmed"
              required
              disabled={save.isPending}
            />
            Sou responsável por esta tarefa e conferi o caso e a data.
          </label>
          {save.isError && (
            <p role="alert">
              Não consegui confirmar a gravação. Confira as tarefas existentes
              ou tente novamente com os mesmos dados.
              <span data-nia-recovery="" />
            </p>
          )}
          <div className="dj-actions">
            <button type="submit" disabled={save.isPending}>
              {save.isPending
                ? "Salvando…"
                : save.isError
                  ? "Tentar novamente"
                  : "Salvar tarefa"}
            </button>
            <button
              type="button"
              disabled={save.isPending}
              onClick={() => {
                save.reset();
                setDraft(null);
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
