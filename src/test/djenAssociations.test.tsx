import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { renderApp } from "./renderApp";

const org = "org-test-001";
const npu = "00000011020268140001";
const formatted = "0000001-10.2026.8.14.0001";
const other = "00000029220268140001";
const cases = [
  { id: "a", protocol_reference: npu, benefit_type: "Caso Alfa" },
  { id: "b", protocol_reference: formatted, benefit_type: "Caso Beta" },
  { id: "c", protocol_reference: other, benefit_type: "Caso Gama" },
];
const watches = [
  { id: "beta", case_id: "b", npu, enabled: true },
  { id: "gama", case_id: "c", npu: other, enabled: true },
  { id: "oab", case_id: null, npu: null, oab: "123", uf: "PA", enabled: true },
  {
    id: "oculto",
    case_id: "oculto",
    npu: "00000037720268140001",
    enabled: true,
  },
];
function notice(watch_id: string, source_id: string, process_number = npu) {
  return {
    watch_id,
    source_id,
    process_number,
    court: "TJPA",
    available_on: "2026-01-14",
    reviewed: false,
    canceled: false,
  };
}

function setup(path = "/intimacoes", rows: ReturnType<typeof notice>[] = []) {
  const user = userEvent.setup();
  const { mock } = renderApp(path);
  const from = mock.client.from.bind(mock.client);
  const add = vi.fn();
  const review = vi.fn();
  const invoke = vi.fn(async () => ({
    data: { history: [], start_day: "2026-01-01", end_day: "2026-01-14" },
    error: null,
  }));
  Object.assign(mock.client, {
    functions: { invoke },
    from(table: string) {
      if (!["cases", "djen_watches", "djen_notices"].includes(table))
        return from(table);
      const filters: Record<string, unknown> = {};
      let update: { reviewed: boolean } | undefined;
      return {
        select() {
          return this;
        },
        order() {
          return this;
        },
        eq(key: string, value: unknown) {
          filters[key] = value;
          return this;
        },
        range() {
          if (table === "cases") return { data: cases, error: null };
          if (table === "djen_watches")
            return { data: rows.length ? watches : [], error: null };
          return {
            data: rows.filter((r) => r.reviewed === filters.reviewed),
            error: null,
          };
        },
        insert(value: unknown) {
          add(table, value);
          return this;
        },
        update(value: { reviewed: boolean }) {
          update = value;
          return this;
        },
        single() {
          if (update) {
            review(table, filters, update);
            rows = rows.map((row) =>
              row.source_id === filters.source_id &&
              row.watch_id === filters.watch_id
                ? { ...row, ...update }
                : row,
            );
          }
          return { data: {}, error: null };
        },
      };
    },
  });
  async function prepare() {
    await user.click(screen.getByText("Consultar publicações"));
    await user.click(await screen.findByText("Preparar acompanhamento"));
    return screen.getByLabelText("Caso do escritório");
  }
  return { user, add, review, prepare };
}

it("conserva o caso de origem entre protocolos equivalentes e só cadastra com autorização", async () => {
  const { user, add, prepare } = setup("/intimacoes?caso=b");
  await screen.findByDisplayValue(/Caso Beta/);
  expect(screen.getByLabelText(/Consultar pelo número/)).toHaveValue(formatted);
  expect(await prepare()).toHaveValue("b");
  const start = screen.getByText("Iniciar acompanhamento");
  await user.click(start);
  expect(add).not.toHaveBeenCalled();
  await user.click(screen.getByLabelText(/Confirmo que o processo/));
  await user.click(start);
  await waitFor(() =>
    expect(add).toHaveBeenCalledWith("djen_watches", {
      organization_id: org,
      case_id: "b",
      npu,
    }),
  );
});

it("exige que se escolha um caso para um CNJ ambíguo sem origem válida", async () => {
  const { user, add, prepare } = setup("/intimacoes?caso=inexistente");
  const input = await screen.findByLabelText(/Consultar pelo número/);
  expect(input).toHaveValue("");
  await user.type(input, npu);
  const choice = await prepare();
  expect(choice).toHaveValue("");
  expect(choice).toHaveAccessibleDescription(/mais de um caso.*Escolha/);
  expect(screen.getByLabelText("Número CNJ")).toHaveValue(formatted);
  const start = screen.getByText("Iniciar acompanhamento");
  expect(start).toBeDisabled();
  await user.click(screen.getByLabelText(/Confirmo que o processo/));
  await user.selectOptions(choice, "b");
  expect(screen.getByLabelText(/Confirmo que o processo/)).not.toBeChecked();
  await user.click(screen.getByLabelText(/Confirmo que o processo/));
  await user.click(start);
  await waitFor(() =>
    expect(add).toHaveBeenCalledWith("djen_watches", {
      organization_id: org,
      case_id: "b",
      npu,
    }),
  );
});

it("descarta a origem ao consultar outro CNJ e não reaproveita a seleção automática ao editar", async () => {
  const { user, prepare } = setup("/intimacoes?caso=b");
  await screen.findByDisplayValue(/Caso Beta/);
  const input = screen.getByLabelText(/Consultar pelo número/);
  await user.clear(input);
  await user.type(input, other);
  const choice = await prepare();
  expect(choice).toHaveValue("c");
  const field = screen.getByLabelText("Número CNJ");
  await user.clear(field);
  await user.type(field, npu);
  expect(choice).toHaveValue("");
  expect(screen.getByText("Iniciar acompanhamento")).toBeDisabled();
});

it("mostra o caso do acompanhamento sem atribuir publicações pela OAB ou com vínculo ausente ou conflitante", async () => {
  setup("/intimacoes", [
    notice("beta", "101"),
    notice("gama", "102", other),
    notice("oab", "103"),
    notice("ausente", "104"),
    notice("gama", "105"),
    notice("oculto", "106", "00000037720268140001"),
  ]);
  await screen.findByText(/DJEN #101/);
  const row = (id: string) =>
    screen.getByText(new RegExp("DJEN #" + id)).closest("article");
  await waitFor(() => expect(row("101")).toHaveTextContent("Caso Beta"));
  expect(row("102")).toHaveTextContent("Caso Gama");
  expect(row("103")).toHaveTextContent(/Recebida pela OAB/);
  for (const id of ["104", "105"])
    expect(row(id)).toHaveTextContent(/não confirmado/);
  expect(row("106")).toHaveTextContent("Caso indisponível");
  for (const id of ["103", "104", "105", "106"])
    expect(row(id)).not.toHaveTextContent(/Caso (Alfa|Beta|Gama)/);
});

it("impede um segundo acompanhamento do mesmo CNJ em outro caso do escritório", async () => {
  const { user, add } = setup("/intimacoes?caso=a", [notice("beta", "101")]);
  await screen.findByText(/Processo já cadastrado/);
  expect(screen.getByLabelText("Caso do escritório")).toHaveValue("a");
  await user.click(screen.getByLabelText(/Confirmo que o processo/));
  expect(screen.getByText("Iniciar acompanhamento")).toBeDisabled();
  expect(add).not.toHaveBeenCalled();
});

it("explica o efeito na caixa da equipe e desfaz a conferência da mesma publicação", async () => {
  const { user, review } = setup("/intimacoes", [notice("beta", "101")]);
  const button = await screen.findByRole("button", {
    name: "Marcar como conferida",
  });
  expect(button).toHaveAccessibleDescription(/toda a equipe.*desfazer/);
  await user.click(button);
  await screen.findByText(/Nenhum registro nesta lista/);
  await user.click(screen.getByText("Conferidas"));
  await user.click(
    await screen.findByRole("button", { name: "Voltar para conferência" }),
  );
  const filters = { organization_id: org, watch_id: "beta", source_id: "101" };
  await waitFor(() =>
    expect(review.mock.calls).toEqual([
      ["djen_notices", filters, { reviewed: true }],
      ["djen_notices", filters, { reviewed: false }],
    ]),
  );
  await user.click(screen.getByText("Por conferir"));
  expect(await screen.findByText(/DJEN #101/)).toBeVisible();
});
