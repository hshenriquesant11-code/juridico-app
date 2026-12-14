import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { supabase } from "../../lib/supabase/client";
import {
  splitEntry,
  kindLabels,
  type EntryKind,
  type FinanceEntry,
} from "./ledger";

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fieldList =
  "id,kind,description,amount_minor,due_on,installment,installments,settled";
function localMonth() {
  const now = new Date();
  return (
    String(now.getFullYear()) +
    "-" +
    String(now.getMonth() + 1).padStart(2, "0")
  );
}

export default function FinancePage() {
  const { organization } = useOrganization();
  if (!organization || !["owner", "admin"].includes(organization.role))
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
  return <Ledger key={organization.id} org={organization.id} />;
}

function Ledger({ org }: { org: string }) {
  const cache = useQueryClient();
  const [month, setMonth] = useState(localMonth);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [series, setSeries] = useState(() => crypto.randomUUID());
  const ledger = useQuery({
    queryKey: ["finance", org, month],
    queryFn: async () => {
      if (!supabase) throw new Error();
      const end = new Date(month + "-01T00:00:00Z");
      end.setUTCMonth(end.getUTCMonth() + 1);
      const rows: FinanceEntry[] = [];
      for (let from = 0; ; from += 500) {
        const { data, error } = await supabase
          .from("finance_entries")
          .select(fieldList)
          .eq("organization_id", org)
          .gte("due_on", month + "-01")
          .lt("due_on", end.toISOString().slice(0, 10))
          .order("due_on")
          .order("id")
          .range(from, from + 499);
        if (error) throw error;
        rows.push(...(data as FinanceEntry[]));
        if (data.length < 500) return rows;
      }
    },
  });
  const refresh = () => cache.invalidateQueries({ queryKey: ["finance", org] });
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !supabase) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setProblem("");
    setNotice("");
    try {
      const due = String(fields.get("due"));
      const rows = splitEntry(
        org,
        series,
        String(fields.get("kind")) as EntryKind,
        String(fields.get("description")),
        String(fields.get("amount")),
        due,
        Number(fields.get("count")),
      );
      const { error } = await supabase.from("finance_entries").insert(rows);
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
        throw new Error(
          "Não foi possível confirmar o lançamento. Tente novamente.",
        );
      }
      setOpen(false);
      setSeries(crypto.randomUUID());
      setMonth(due.slice(0, 7));
      setNotice("Lançamento registrado.");
      await refresh();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Falha ao registrar.");
    } finally {
      setBusy(false);
    }
  }
  async function settle(row: FinanceEntry) {
    if (!supabase || busy) return;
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
      if (error || !data) throw new Error();
      setNotice(row.settled ? "Baixa desfeita." : "Baixa registrada.");
    } catch {
      setProblem(
        "Não foi possível confirmar a alteração. Confira o estado atual.",
      );
    } finally {
      await refresh();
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
      {problem && <p role="alert">{problem}</p>}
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
          onChange={(e) => {
            if (/^\d{4}-\d{2}$/.test(e.target.value)) setMonth(e.target.value);
          }}
        />
      </label>
      {ledger.isPending ? (
        <p role="status">Carregando lançamentos…</p>
      ) : ledger.isError ? (
        <div role="alert">
          Falha ao carregar o financeiro.{" "}
          <button onClick={() => void ledger.refetch()}>
            Tentar novamente
          </button>
        </div>
      ) : (
        <>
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
          <section className="panel ledger-list">
            <h2>Lançamentos do mês</h2>
            {rows.length === 0 ? (
              <p>Nenhum lançamento com vencimento neste mês.</p>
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
                      className="text-button"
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
