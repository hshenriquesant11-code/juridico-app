import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import {
  AuthContext,
  type AuthContextValue,
} from "../app/providers/auth-context";
import {
  OrganizationContext,
  type OrganizationContextValue,
} from "../app/providers/OrganizationContext";
import { FeeReminder } from "../features/finance/FeeReminder";
import FinancePage from "../features/finance/FinancePage";
import { financePeriod } from "../features/finance/ledger";
import { renderApp } from "./renderApp";

function fixture() {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const rows = [
    {
      id: "f",
      description: "Parcela de exemplo",
      kind: "fee",
      amount_minor: 101,
      settled: false,
    },
    {
      id: "r",
      description: "Receita de exemplo",
      kind: "income",
      amount_minor: 1002,
      settled: false,
    },
    {
      id: "e",
      description: "Despesa fictícia",
      kind: "expense",
      amount_minor: 1,
      settled: false,
    },
    {
      id: "p",
      description: "Despesa paga",
      kind: "expense",
      amount_minor: 249,
      settled: true,
    },
    {
      id: "q",
      description: "Honorário recebido",
      kind: "fee",
      amount_minor: 25,
      settled: true,
    },
  ].map((r) => ({
    ...r,
    installment: 1,
    installments: 1,
    due_on: "2027-12-01",
    organization_id: "office-a",
  }));
  const count = vi.fn(async () => ({ error: null, count: 1 as number | null }));
  const requests: Array<{
    fields: string;
    head: boolean;
    filters: Record<string, unknown>;
  }> = [];
  const from = vi.fn((table: string) => {
    expect(table).toBe("finance_entries");
    const filters: Record<string, unknown> = {};
    let head = false;
    const builder = {
      select(fields: string, options?: { count: string; head: boolean }) {
        head = options?.head === true;
        requests.push({ fields, head, filters });
        return builder;
      },
      eq(name: string, value: unknown) {
        filters[name] = value;
        return builder;
      },
      gte(name: string, value: unknown) {
        filters["gte." + name] = value;
        return builder;
      },
      lt(name: string, value: unknown) {
        filters["lt." + name] = value;
        return builder;
      },
      order() {
        return builder;
      },
      range() {
        return builder;
      },
      async abortSignal() {
        if (head) return count();
        return {
          data: rows.filter((r) =>
            Object.entries(filters).every(
              ([key, value]) =>
                key.includes(".") || r[key as keyof typeof r] === value,
            ),
          ),
          error: null,
        };
      },
    };
    return builder;
  });
  const auth = {
    authClient: { from },
    user: { id: "user-a" },
  } as unknown as AuthContextValue;
  function app(role: string, subscriptionStatus = "active") {
    const office = {
      organization: { id: "office-a", role },
      subscriptionStatus,
    } as OrganizationContextValue;
    return (
      <QueryClientProvider client={cache}>
        <AuthContext.Provider value={auth}>
          <OrganizationContext.Provider value={office}>
            <MemoryRouter>
              <Routes>
                <Route index element={<FeeReminder month="2027-12" />} />
                <Route path="/financeiro" element={<FinancePage />} />
              </Routes>
            </MemoryRouter>
          </OrganizationContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>
    );
  }
  return { app, count, from, requests };
}

it("consulta apenas a contagem de honorários e abre o mesmo filtro com valores em centavos", async () => {
  const { app, requests } = fixture();
  const { rerender } = render(app("admin"));
  const link = await screen.findByRole("link", {
    name: /Honorários em aberto.*1 parcela/,
  });
  expect(screen.queryByText("Parcela de exemplo")).toBeNull();
  expect(requests).toEqual([
    {
      fields: "id",
      head: true,
      filters: {
        organization_id: "office-a",
        kind: "fee",
        settled: false,
        "gte.due_on": "2027-12-01",
        "lt.due_on": "2028-01-01",
      },
    },
  ]);
  fireEvent.click(link);
  expect(await screen.findByText("Parcela de exemplo")).toBeInTheDocument();
  expect(requests[1].filters).toEqual(requests[0].filters);
  expect(screen.queryByText("Receita de exemplo")).toBeNull();
  expect(screen.queryByText("Honorário recebido")).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: /Ver todos os lançamentos/ }),
  );
  expect(await screen.findByText("Receita de exemplo")).toBeInTheDocument();
  const totals = screen
    .getAllByRole("article")
    .map((el) => el.textContent?.replace(/\s/g, ""));
  expect(totals).toEqual([
    "AreceberR$11,03",
    "ApagarR$0,01",
    "RecebidoR$0,25",
    "PagoR$2,49",
  ]);
  rerender(app("lawyer"));
  expect(screen.queryByText("Parcela de exemplo")).toBeNull();
  expect(screen.queryByRole("article")).toBeNull();
});
it("não consulta honorários sem papel e assinatura e oculta a contagem ao revogar", async () => {
  const { app, from } = fixture();
  const { rerender } = render(app("lawyer"));
  rerender(app("collaborator"));
  rerender(app("owner", "inactive"));
  expect(from).not.toHaveBeenCalled();
  rerender(app("owner"));
  expect(await screen.findByRole("link")).toHaveTextContent("1 parcela");
  rerender(app("collaborator"));
  expect(screen.queryByText(/Honorários/)).toBeNull();
});
it("contagem ausente falha sem inventar zero e permite repetir", async () => {
  const { app, count } = fixture();
  count.mockResolvedValueOnce({ count: null, error: null });
  render(app("owner"));
  fireEvent.click(
    await screen.findByRole("button", { name: "Tentar de novo" }),
  );
  expect(await screen.findByRole("link")).toHaveTextContent("1 parcela");
  expect(count).toHaveBeenCalledTimes(2);
});
it("preserva o calendário civil em dezembro e rejeita mês fora do contrato", () => {
  expect(financePeriod("2026-12")).toEqual({
    start: "2026-12-01",
    end: "2027-01-01",
  });
  expect(() => financePeriod("2027-13")).toThrow();
});

it("descarta destino externo e mensagem imprevista sem recriar a cobrança", async () => {
  const { mock } = renderApp("/configuracoes?aba=assinatura", {
    subscriptionActive: false,
  });
  const invoke = vi.fn(async () => ({
    data: {
      success: true,
      paymentUrl: "https://pagamento.example.test/i/exemplo",
      message: "Conteúdo técnico confidencial",
    },
    error: null,
  }));
  Object.assign(mock.client, { functions: { invoke } });
  fireEvent.click(
    await screen.findByRole("button", { name: /^Mensal/ }, { timeout: 5000 }),
  );
  fireEvent.change(screen.getByPlaceholderText("Digite o CPF ou CNPJ"), {
    target: { value: "12345678900" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Revisar assinatura/ }));
  fireEvent.click(screen.getByRole("button", { name: /Confirmar e gerar/ }));
  await waitFor(() =>
    expect(
      screen.getByText(/Não inicie outra contratação/),
    ).toBeInTheDocument(),
  );
  expect(screen.queryByRole("link", { name: /Abrir cobrança/ })).toBeNull();
  expect(screen.queryByText("Conteúdo técnico confidencial")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Verificar ativação/ }));
  expect(
    await screen.findByText(/Ainda não identificamos/),
  ).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledTimes(1);
});
