import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { renderApp } from "./renderApp";
const path = "/configuracoes?aba=assinatura";
const button = (name: RegExp) => screen.getByRole("button", { name });
function renderWithTrial(readTrial: () => unknown, subscriptionActive = true) {
  const options = { subscriptionActive };
  const { mock } = renderApp(path, options);
  const originalRpc = mock.client.rpc;
  const rpc = vi.fn((name: string, args?: Record<string, unknown>) =>
    name === "office_trial" ? readTrial() : originalRpc(name, args),
  );
  const invoke = vi.fn(async () => ({
    data: { success: true, status: "pending", paymentUrl: null },
    error: null,
  }));
  Object.assign(mock.client, { rpc, functions: { invoke } });
  return { rpc, invoke, options };
}
beforeEach(() => window.localStorage.clear());
describe("Contratação do escritório", () => {
  it("aguarda o tipo de acesso e permite consultar o teste após falha sem ativá-lo", async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let failed = true;
    const { rpc, invoke } = renderWithTrial(async () => {
      await pending;
      return failed
        ? { data: null, error: new Error("Falha simulada") }
        : { data: { state: "trial" }, error: null };
    });
    expect(
      await screen.findByText(/Consultando tipo de acesso/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Assinatura ativa")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Fundador/ }),
    ).not.toBeInTheDocument();
    release();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /tipo de acesso/,
    );
    expect(screen.queryByText("Assinatura ativa")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Fundador/ }),
    ).not.toBeInTheDocument();
    failed = false;
    await user.click(button(/Tentar novamente/));
    expect(
      await screen.findByRole("button", { name: /Fundador/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Assinatura ativa")).not.toBeInTheDocument();
    const reads = rpc.mock.calls.filter(([name]) => name === "office_trial");
    expect(reads.length).toBeGreaterThanOrEqual(2);
    for (const [, args] of reads) {
      expect(args).toEqual({ p_org: "org-test-001", p_start: false });
    }
    expect(invoke).not.toHaveBeenCalled();
  });
  it("não presume pagamento se a resposta do teste vier vazia e reconhece o acesso interno na nova consulta", async () => {
    let state: string | null = null;
    const { invoke } = renderWithTrial(() => ({
      data: state && { state },
      error: null,
    }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Assinatura ativa")).not.toBeInTheDocument();
    state = "internal";
    await userEvent.click(button(/Tentar novamente/));
    expect(
      await screen.findByRole("heading", { name: "Acesso interno da NEKA" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Assinatura ativa")).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "acompanha a ativação sem recriar a cobrança sem link (teste ativo: %s)",
    async (testing) => {
      const user = userEvent.setup();
      let state = testing ? "trial" : "unavailable";
      let failure = false;
      const { rpc, invoke, options } = renderWithTrial(
        () =>
          failure
            ? { data: null, error: new Error("Falha simulada") }
            : { data: { state }, error: null },
        testing,
      );
      await user.click(await screen.findByRole("button", { name: /^Mensal/ }));
      await user.type(
        screen.getByPlaceholderText("Digite o CPF ou CNPJ"),
        "12345678900",
      );
      await user.click(button(/Revisar assinatura/));
      await user.click(button(/Confirmar e gerar/));
      expect(
        await screen.findByText(/Não inicie outra contratação/),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /suporte/ })).toHaveAttribute(
        "href",
        "mailto:prismaa.agency@gmail.com",
      );
      expect(
        screen.queryByRole("link", { name: /Abrir cobrança/ }),
      ).not.toBeInTheDocument();
      rpc.mockClear();
      await user.click(button(/Verificar ativação/));
      expect(
        await screen.findByText(/Ainda não identificamos a ativação/),
      ).toBeInTheDocument();
      expect(screen.queryByText("Assinatura ativa")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Confirmar e gerar/ }),
      ).not.toBeInTheDocument();
      expect(rpc).toHaveBeenCalledWith("has_active_organization_subscription", {
        p_organization_id: "org-test-001",
      });
      if (testing) {
        expect(rpc).toHaveBeenCalledWith("office_trial", {
          p_org: "org-test-001",
          p_start: false,
        });
        failure = true;
        await user.click(button(/Verificar ativação/));
        expect(await screen.findByRole("alert")).toHaveTextContent(
          /tipo de acesso/,
        );
        expect(
          screen.getByRole("link", { name: /suporte/ }),
        ).toBeInTheDocument();
        expect(screen.queryByText("Assinatura ativa")).not.toBeInTheDocument();
        expect(
          screen.queryByRole("button", { name: /Confirmar e gerar/ }),
        ).not.toBeInTheDocument();
        failure = false;
        state = "ended";
        await user.click(button(/Tentar novamente/));
      } else {
        options.subscriptionActive = true;
        await user.click(button(/Verificar ativação/));
      }
      expect(
        await screen.findByRole("heading", { name: "Assinatura ativa" }),
      ).toBeInTheDocument();
      expect(invoke).toHaveBeenCalledTimes(1);
    },
  );
  it("abre a assinatura pelo bloqueio e só chama o Asaas após a confirmação explícita", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/", {
      subscriptionActive: false,
      founderAvailability: 7,
    });
    const invoke = vi.fn(async () => ({
      data: { success: true, paymentUrl: "https://www.asaas.com/i/teste" },
      error: null,
    }));
    Object.assign(mock.client, { functions: { invoke } });
    await user.click(await screen.findByRole("button", { name: /Ver planos/ }));
    expect(
      await screen.findByText("7 de 20 vagas disponíveis"),
    ).toBeInTheDocument();
    expect(button(/Fundador/)).toHaveAttribute("aria-pressed", "false");
    await user.click(button(/Fundador/));
    await user.click(button(/^Pix$/));
    const input = screen.getByPlaceholderText("Digite o CPF ou CNPJ");
    await user.type(input, "123");
    expect(button(/Revisar assinatura/)).toBeDisabled();
    await user.type(input, "45678900");
    await user.click(button(/Revisar assinatura/));
    expect(screen.getByText("R$ 597,00")).toBeInTheDocument();
    expect(screen.getByText(/997,00 por ano/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("12345678900");
    await user.click(button(/Editar escolha/));
    await user.click(button(/Revisar assinatura/));
    expect(invoke).not.toHaveBeenCalled();
    await user.dblClick(button(/Confirmar e gerar/));
    expect(
      await screen.findByRole("link", { name: /Abrir cobrança/ }),
    ).toHaveAttribute("href", "https://www.asaas.com/i/teste");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(
      "create-asaas-subscription",
      expect.objectContaining({
        body: {
          organizationId: "org-test-001",
          planCode: "founder_annual",
          billingType: "PIX",
          customerDocument: "12345678900",
        },
      }),
    );
  });
  it("mantém a oferta sem inventar a contagem se a consulta falhar", async () => {
    renderApp(path, { subscriptionActive: false });
    expect(
      await screen.findByText("Oferta limitada a 20 escritórios"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/vagas disponíveis/)).not.toBeInTheDocument();
  });
  it("diferencia o limite esgotado de uma consulta indisponível", async () => {
    renderApp(path, { subscriptionActive: false, founderAvailability: 0 });
    expect(
      await screen.findByText("Todas as vagas estão reservadas"),
    ).toBeInTheDocument();
    expect(button(/Fundador/)).toHaveTextContent("Retomar reserva existente");
  });
  it("mostra os três planos para o assinante sem permitir nova cobrança", async () => {
    const { mock } = renderApp(path, { founderAvailability: 12 });
    const invoke = vi.fn();
    Object.assign(mock.client, { functions: { invoke } });
    expect(
      await screen.findByRole("heading", { name: "Assinatura ativa" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("12 de 20 vagas disponíveis"),
    ).toBeInTheDocument();
    for (const name of ["Fundador", "Mensal", "Anual"]) {
      const card = screen.getByRole("article", { name });
      await userEvent.click(card);
      expect(card.querySelector("button")).toBeNull();
    }
    expect(
      screen.queryByPlaceholderText("Digite o CPF ou CNPJ"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Selecionar plano")).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /Revisar assinatura/ }),
    ).not.toBeInTheDocument();
  });
  it("permite consultar os planos sem oferecer contratação ao colaborador ativo", async () => {
    const { mock } = renderApp(path, {
      organizations: [{ id: "e", name: "Equipe", role: "collaborator" }],
    });
    expect(
      await screen.findByRole("article", { name: "Fundador" }),
    ).toHaveTextContent("R$ 597,00");
    expect(screen.queryByText(/Peça ao proprietário/)).not.toBeInTheDocument();
    expect(mock.client.rpc).not.toHaveBeenCalledWith(
      "neka_founder_availability",
      expect.anything(),
    );
    expect(
      screen.queryByRole("button", { name: /Fundador/ }),
    ).not.toBeInTheDocument();
  });
  it("limpa o documento ao trocar de escritório e não oferece contratação a colaboradores", async () => {
    const user = userEvent.setup();
    renderApp(path, {
      subscriptionActive: false,
      organizations: [
        { id: "a", role: "owner", name: "Alfa" },
        { id: "b", role: "lawyer", name: "Beta" },
      ],
    });
    await user.type(
      await screen.findByPlaceholderText("Digite o CPF ou CNPJ"),
      "123",
    );
    await user.click(button(/Selecionar escritório/));
    await user.click(button(/Beta/));
    expect(await screen.findByText(/Peça ao proprietário/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Revisar assinatura/ }),
    ).not.toBeInTheDocument();
    await user.click(button(/Selecionar escritório/));
    await user.click(button(/Alfa/));
    expect(
      await screen.findByPlaceholderText("Digite o CPF ou CNPJ"),
    ).toHaveValue("");
  });
});

it.each([
  [/^Mensal/, "R$ 59,90", "Depois, R$ 115,00 por mês"],
  [/^Anual/, "R$ 997,00", "Renovação de R$ 997,00 por ano"],
] as const)(
  "revisa valor e renovação do plano %s sem criar cobrança",
  async (name, price, renewal) => {
    const user = userEvent.setup();
    const { mock } = renderApp(path, { subscriptionActive: false });
    const invoke = vi.fn();
    Object.assign(mock.client, { functions: { invoke } });
    await user.click(await screen.findByRole("button", { name }));
    await user.type(
      screen.getByPlaceholderText("Digite o CPF ou CNPJ"),
      "12345678900",
    );
    await user.click(button(/Revisar assinatura/));
    expect(screen.getByText(price)).toBeInTheDocument();
    expect(screen.getByText(renewal)).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  },
);
it("mantém a escolha após erro e não reenvia a cobrança automaticamente", async () => {
  const user = userEvent.setup();
  const { mock } = renderApp(path, { subscriptionActive: false });
  const invoke = vi.fn(async () => ({
    error: new Error("Falha de teste"),
    data: null,
  }));
  Object.assign(mock.client, { functions: { invoke } });
  await user.click(await screen.findByRole("button", { name: /Fundador/ }));
  await user.type(
    screen.getByPlaceholderText("Digite o CPF ou CNPJ"),
    "12345678900",
  );
  await user.click(button(/Revisar assinatura/));
  await user.click(button(/Confirmar e gerar/));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Consulte a situação da assinatura");
  expect(alert).not.toHaveTextContent("Falha de teste");
  await user.click(button(/Editar escolha/));
  expect(button(/Fundador/)).toHaveAttribute("aria-pressed", "true");
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("revisa o ano em 12x sem débito automático e não coleta o cartão", async () => {
  const user = userEvent.setup();
  const { mock } = renderApp(path, {
    subscriptionActive: false,
    founderAvailability: 5,
  });
  const invoke = vi.fn(async () => ({
    data: { success: true, paymentUrl: "https://sandbox.asaas.com/i/qa" },
    error: null,
  }));
  Object.assign(mock.client, { functions: { invoke } });
  await user.click(await screen.findByRole("button", { name: /Fundador/ }));
  await user.click(button(/^Cartão de crédito$/));
  await user.selectOptions(screen.getByLabelText(/Parcelas sem juros/), "12");
  await user.type(
    screen.getByPlaceholderText("Digite o CPF ou CNPJ"),
    "12345678909",
  );
  await user.click(button(/Revisar assinatura/));
  expect(screen.getByText(/Manual após 12 meses/)).toBeInTheDocument();
  expect(screen.getByText("12x sem juros")).toBeInTheDocument();
  expect(screen.getByText(/12x de R\$ 49,75/)).toBeInTheDocument();
  await user.click(button(/Confirmar e gerar/));
  expect(invoke).toHaveBeenCalledWith(
    "create-asaas-subscription",
    expect.objectContaining({
      body: expect.objectContaining({
        billingType: "CREDIT_CARD",
        planCode: "founder_annual",
        installments: 12,
      }),
    }),
  );
});

it("mostra os centavos do Anual e separa pagamento mensal da compra parcelada", async () => {
  const user = userEvent.setup();
  renderApp(path, { subscriptionActive: false });
  await user.click(await screen.findByRole("button", { name: /^Anual/ }));
  await user.click(button(/^Cartão de crédito$/));
  await user.selectOptions(screen.getByLabelText(/Parcelas sem juros/), "12");
  expect(
    screen.getByText(/11x de R\$ 83,08 e a última de R\$ 83,12/),
  ).toBeInTheDocument();
  await user.click(button(/^Mensal/));
  expect(screen.queryByLabelText(/Parcelas sem juros/)).not.toBeInTheDocument();
  expect(screen.getByText(/mensal é recorrente/)).toBeInTheDocument();
});
