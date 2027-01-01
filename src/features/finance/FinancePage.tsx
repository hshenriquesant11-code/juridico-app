import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { useAuth } from "../../app/providers/useAuth";
import { useSearchParams } from "react-router-dom";
import {
  financePeriod,
  validMonth,
  splitEntry,
  kindLabels,
  settlementContext,
  settlementLabel,
  type EntryKind,
  type FinanceEntry,
} from "./ledger";

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fieldList =
  "id,kind,description,amount_minor,due_on,installment,installments,settled";
function localMonth() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

export default function FinancePage() {
  const { organization, subscriptionStatus } = useOrganization();
  const { user } = useAuth();
  if (
    !organization ||
    !user ||
    subscriptionStatus !== "active" ||
    !["owner", "admin"].includes(organization.role)
  )
    return (
      <section>
        <div className="eyebrow">
          <span className="eyebrow-dot" /> NEKA · GESTÃO JURÍDICA
        </div>
        <h1>Financeiro</h1>
        <p>
          Somente proprietários e administradores podem consultar o financeiro
          do escritório.
        </p>
      </section>
    );
  return (
    <Ledger
      key={user.id + ":" + organization.id}
      org={organization.id}
      userId={user.id}
    />
  );
}

function Ledger({ org, userId }: { org: string; userId: string }) {
  const cache = useQueryClient();
  const { authClient: supabase } = useAuth();
  const [params, setParams] = useSearchParams();
  const selected = params.get("mes");
  const month = validMonth(selected) ? selected : localMonth();
  const feesOnly = params.get("filtro") === "honorarios";
  const writing = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [series, setSeries] = useState(() => crypto.randomUUID());
  const ledger = useQuery({
    queryKey: ["finance", org, "ledger", userId, month, feesOnly],
    queryFn: async ({ signal }) => {
      if (!supabase) throw new Error();
      const { start, end } = financePeriod(month);
      const rows: FinanceEntry[] = [];
      for (let from = 0; ; from += 500) {
        const request = supabase
          .from("finance_entries")
          .select(fieldList)
          .eq("organization_id", org)
          .gte("due_on", start)
          .lt("due_on", end);
        if (feesOnly) request.eq("kind", "fee").eq("settled", false);
        const { data, error } = await request
          .order("due_on")
          .order("id")
          .range(from, from + 499)
          .abortSignal(signal);
        if (error || !data) throw new Error("Lançamentos indisponíveis.");
        rows.push(...(data as FinanceEntry[]));
        if (data.length < 500) return rows;
      }
    },
  });
  const refresh = () => cache.invalidateQueries({ queryKey: ["finance", org] });
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (writing.current || !supabase) return;
    writing.current = true;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setProblem("");
    setNotice("");
    try {
      const due = String(fields.get("due"));
      let rows;
      try {
        rows = splitEntry(
          org,
          series,
          String(fields.get("kind")) as EntryKind,
          String(fields.get("description")),
          String(fields.get("amount")),
          due,
          Number(fields.get("count")),
        );
      } catch (e) {
        setProblem(e instanceof Error ? e.message : "Confira o lançamento.");
        return;
      }
      const { error } = await supabase.from("finance_entries").insert(rows);
      // Não navegue para a data desta série depois de sair ou trocar o escritório.
      if (!mounted.current) return;
      if (error) {
        if (error.code === "23505") {
          setOpen(false);
          setSeries(crypto.randomUUID());
          await refresh();
          setProblem(
            "Esta série já foi registrada. Confira os lançamentos antes de iniciar outra.",
          );
          return;
        }
        if (error.code === "42501") {
          setProblem(
            "Seu acesso não permite registrar o lançamento. Confira a permissão de Financeiro com o responsável pelo escritório.",
          );
          return;
        }
        throw new Error();
      }
      setOpen(false);
      setSeries(crypto.randomUUID());
      setParams({ mes: due.slice(0, 7) });
      setNotice("Lançamento registrado.");
      await refresh();
    } catch {
      setProblem(
        "Não foi possível confirmar o lançamento. Confira o mês do primeiro vencimento antes de repetir para evitar duplicidade.",
      );
      if (mounted.current) await refresh();
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  async function settle(row: FinanceEntry) {
    if (!supabase || writing.current) return;
    writing.current = true;
    setBusy(true);
    setNotice("");
    setProblem("");
    try {
      const { error, data } = await supabase
        .from("finance_entries")
        .update({ settled: !row.settled })
        .eq("organization_id", org)
        .eq("id", row.id)
        .eq("settled", row.settled)
        .select("id")
        .maybeSingle();
      if (error?.code === "42501") {
        setProblem(
          "Seu acesso não permite alterar a baixa. Confira a permissão de Financeiro com o responsável pelo escritório.",
        );
        return;
      }
      if (error || !data) throw new Error();
      setNotice(
        `${row.settled ? "Baixa desfeita" : "Baixa registrada"}: ${settlementContext(row)}.`,
      );
    } catch {
      setProblem(
        "Não foi possível confirmar a alteração. Confira se a parcela aparece como paga antes de mudar a baixa novamente.",
      );
    } finally {
      if (mounted.current) await refresh();
      writing.current = false;
      setBusy(false);
    }
  }
  const rows = ledger.data ?? [];
  const total = (expense: boolean, settled: boolean) =>
    rows
      .filter(
        (row) =>
          (row.kind === "expense") === expense && row.settled === settled,
      )
      .reduce((sum, row) => sum + row.amount_minor, 0);
  return (
    <section className="feature-page">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" /> NEKA · GESTÃO JURÍDICA
          </div>
          <h1>Financeiro</h1>
          <p className="welcome-subtitle">
            Honorários, receitas e despesas do escritório.
          </p>
        </div>
        <button
          className="primary-button"
          aria-expanded={open}
          disabled={busy}
          onClick={() => {
            setOpen(!open);
            setProblem("");
            setNotice("");
          }}
        >
          {open ? "Fechar formulário" : "Novo lançamento"}
        </button>
      </div>
      {problem && (
        <p role="alert">
          {problem}
          <span data-nia-recovery="" />
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {open && (
        <form className="panel ledger-form" onSubmit={save}>
          <h2>Novo lançamento</h2>
          <label>
            Tipo
            <select name="kind">
              {Object.entries(kindLabels).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Descrição
            <input required name="description" maxLength={160} />
          </label>
          <label>
            Valor total (R$)
            <input
              name="amount"
              inputMode="decimal"
              required
              placeholder="1250,50"
            />
          </label>
          <label>
            Primeiro vencimento
            <input type="date" name="due" required />
          </label>
          <label>
            Parcelas mensais
            <input
              type="number"
              name="count"
              min="1"
              max="60"
              defaultValue="1"
              required
            />
          </label>
          <button className="primary-button" disabled={busy}>
            Salvar lançamento
          </button>
        </form>
      )}
      <label className="ledger-month">
        Mês de vencimento
        <input
          type="month"
          value={month}
          min="2000-01"
          max="2199-12"
          onChange={(e) => {
            if (validMonth(e.target.value)) {
              const next = new URLSearchParams(params);
              next.set("mes", e.target.value);
              setParams(next);
            }
          }}
        />
      </label>
      {feesOnly && (
        <button
          type="button"
          className="text-button"
          onClick={() => setParams({ mes: month })}
        >
          Ver todos os lançamentos do mês
        </button>
      )}
      {ledger.isPending ? (
        <p role="status">Carregando lançamentos…</p>
      ) : ledger.isError ? (
        <div role="alert">
          Falha ao carregar o financeiro.{" "}
          <button onClick={() => void ledger.refetch()}>
            Tentar novamente
          </button>
          <span data-nia-recovery="" />
        </div>
      ) : (
        <>
          {!feesOnly && (
            <div className="stats-grid ledger-totals">
              {[
                ["A receber", total(false, false)],
                ["A pagar", total(true, false)],
                ["Recebido", total(false, true)],
                ["Pago", total(true, true)],
              ].map(([label, value]) => (
                <article key={label} className="stat-card">
                  <span className="stat-label">{label}</span>
                  <strong className="stat-value">{money(Number(value))}</strong>
                </article>
              ))}
            </div>
          )}
          <section className="panel ledger-list">
            <h2>
              {feesOnly ? "Honorários em aberto no mês" : "Lançamentos do mês"}
            </h2>
            {rows.length === 0 ? (
              <p>
                {feesOnly
                  ? "Nenhum honorário em aberto com vencimento neste mês."
                  : "Nenhum lançamento com vencimento neste mês."}
              </p>
            ) : (
              <ul>
                {rows.map((row) => (
                  <li key={row.id}>
                    <div>
                      <strong>{row.description}</strong>
                      <small>
                        {kindLabels[row.kind]} ·{" "}
                        {row.due_on.split("-").reverse().join("/")} · Parcela{" "}
                        {row.installment}/{row.installments}
                      </small>
                    </div>
                    <div>
                      <strong>{money(row.amount_minor)}</strong>
                      <small>
                        {row.settled
                          ? row.kind === "expense"
                            ? "Pago"
                            : "Recebido"
                          : "Em aberto"}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="text-button"
                      aria-label={settlementLabel(row)}
                      disabled={busy}
                      onClick={() => void settle(row)}
                    >
                      {row.settled ? "Desfazer baixa" : "Dar baixa"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </section>
  );
}
