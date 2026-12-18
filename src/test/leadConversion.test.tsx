import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  convertLeadToClient,
  getClients,
  resetOperationalFixtures,
} from "./operationalRepositoryMock";
import { renderApp } from "./renderApp";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);
vi.mock(
  "../repositories/documentRepository",
  () => import("./documentRepositoryMock"),
);

beforeEach(() => {
  resetOperationalFixtures();
  vi.clearAllMocks();
});

const team = {
  organizations: [{ id: "org-test-001", name: "Equipe", role: "collaborator" }],
};

describe("Conversão de lead em cliente", () => {
  it("mantém a confirmação quando o lead sai do filtro e abre o caso do cliente certo mesmo com homônimo", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/leads");
    await screen.findByText("Fernanda Costa");
    const status = screen.getByLabelText("Status");
    await user.selectOptions(status, "qualified");
    await user.click(screen.getByRole("button", { name: "Converter" }));

    const confirmation = await screen.findByRole("status");
    expect(confirmation).toHaveTextContent("Lead convertido em cliente");
    expect(confirmation).toHaveTextContent("Fernanda Costa");
    expect(confirmation).toHaveFocus();
    expect(status).toHaveValue("qualified");
    expect(screen.getByText("Nenhum lead com estes filtros")).toBeVisible();
    expect(convertLeadToClient).toHaveBeenCalledExactlyOnceWith("lead-003");
    const next = within(confirmation);
    expect(
      next.getByRole("link", { name: "Enviar documento" }),
    ).toHaveAttribute("href", "/documentos?cliente=client-4");
    await user.click(next.getByRole("link", { name: "Novo caso" }));
    expect(
      await screen.findByRole("combobox", { name: "Cliente" }),
    ).toHaveValue("client-4");
    expect(router.state.location.search).toBe("?cliente=client-4");
  });

  it("preserva a ficha no lead convertido e só oferece as próximas seções permitidas", async () => {
    const user = userEvent.setup();
    const { router, mock } = renderApp("/leads", {
      ...team,
      sections: ["leads", "clientes"],
    });
    const row = within(
      (await screen.findByText("Mariana Oliveira")).closest("tr")!,
    );
    expect(row.queryByRole("button", { name: "Excluir" })).toBeNull();
    await user.click(row.getByRole("button", { name: "Converter" }));
    const next = within(await screen.findByRole("status"));
    expect(next.queryByRole("link", { name: "Novo caso" })).toBeNull();
    expect(next.queryByRole("link", { name: "Enviar documento" })).toBeNull();
    expect(next.getByRole("link", { name: "Ver cliente" })).toHaveAttribute(
      "href",
      "/clientes?cliente=client-4",
    );
    await user.click(next.getByRole("button", { name: "Fechar" }));
    expect(row.getByText("Convertido")).toBeVisible();
    expect(row.queryByRole("combobox")).toBeNull();
    expect(row.queryByRole("button", { name: "Converter" })).toBeNull();

    await user.click(row.getByRole("link", { name: "Ver cliente" }));
    await screen.findByRole("heading", { name: "Clientes", level: 1 });
    expect(await screen.findByText("Mariana Oliveira")).toBeVisible();
    expect(router.state.location.search).toBe("?cliente=client-4");
    expect(screen.queryByText("Fernanda Costa")).toBeNull();
    expect(mock.client.rpc).not.toHaveBeenCalledWith(
      "client_identity",
      expect.anything(),
    );
    await user.click(
      screen.getByRole("link", { name: "Ver todos os clientes" }),
    );
    expect(await screen.findByText("Fernanda Costa")).toBeVisible();
    expect(screen.getAllByText("Mariana Oliveira")).toHaveLength(2);
  });

  it("mantém o lead e permite repetir a operação após falha", async () => {
    const user = userEvent.setup();
    convertLeadToClient.mockRejectedValueOnce(new Error("Falha de conexão"));
    renderApp("/leads");
    const row = within(
      (await screen.findByText("Carlos Mendes")).closest("tr")!,
    );
    await user.click(row.getByRole("button", { name: "Converter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Falha de conexão",
    );
    expect(screen.queryByText(/Lead convertido/)).toBeNull();
    expect(row.getByRole("combobox")).toHaveValue("new");
    await user.click(row.getByRole("button", { name: "Converter" }));
    expect(await row.findByText("Convertido")).toBeVisible();
    expect(screen.queryByText("Falha de conexão")).toBeNull();
  });

  it("leva o cliente a Documentos sem depender do acesso a Casos", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/leads", {
      ...team,
      sections: ["leads", "clientes", "documentos"],
    });
    const row = within(
      (await screen.findByText("Carlos Mendes")).closest("tr")!,
    );
    await user.click(row.getByRole("button", { name: "Converter" }));
    const next = within(await screen.findByRole("status"));
    expect(next.queryByRole("link", { name: "Novo caso" })).toBeNull();
    await user.click(next.getByRole("link", { name: "Enviar documento" }));
    await screen.findByRole("option", { name: "Carlos Mendes" });
    expect(screen.getByLabelText("Cliente")).toHaveValue("client-4");
    expect(router.state.location.search).toBe("?cliente=client-4");
  });

  it("não substitui uma ficha ausente por outro cliente do escritório", async () => {
    const { mock } = renderApp("/clientes?cliente=indisponivel");
    expect(
      await screen.findByText("Cliente indisponível neste escritório."),
    ).toBeVisible();
    expect(screen.queryByText("Mariana Oliveira")).toBeNull();
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
    expect(mock.client.rpc).not.toHaveBeenCalledWith(
      "client_identity",
      expect.anything(),
    );
  });

  it("não oferece conversão nem exclusão para quem só tem Leads", async () => {
    renderApp("/leads", { ...team, sections: ["leads"] });
    await screen.findByText("Mariana Oliveira");
    expect(screen.queryByRole("button", { name: "Converter" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Excluir" })).toBeNull();
    expect(screen.getByLabelText("Status de Mariana Oliveira")).toBeEnabled();
  });

  it("mostra os casos sem consultar fichas nem oferecer exclusão a quem só tem Casos", async () => {
    renderApp("/casos?cliente=client-001", { ...team, sections: ["casos"] });
    expect(await screen.findByText("BPC/LOAS")).toBeVisible();
    expect(getClients).not.toHaveBeenCalled();
    expect(screen.queryByText("Mariana Oliveira")).toBeNull();
    expect(screen.queryByRole("button", { name: "Novo caso" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Excluir" })).toBeNull();
  });
});
