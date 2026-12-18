import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetOperationalFixtures } from "./operationalRepositoryMock";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);
beforeEach(() => resetOperationalFixtures());
import { renderApp } from "./renderApp";

function getSidebar() {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) throw new Error("Menu lateral (#sidebar) não encontrado");
  return sidebar;
}

function getNav() {
  return screen.getByRole("navigation", { name: "Navegação principal" });
}

describe("Visão geral — dados do escritório", () => {
  it("apresenta a marca NEKA no menu lateral", async () => {
    renderApp("/");
    await screen.findByRole("navigation", { name: "Navegação principal" });
    expect(document.querySelector(".brand-name")).toHaveTextContent("neka.");
  });

  it("identifica o escritório autenticado sem exibir dados demonstrativos", async () => {
    renderApp("/clientes");
    await screen.findByRole("heading", { name: "Clientes" });
    expect(
      screen.getByText("Escritório de Teste", { selector: ".breadcrumb span" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Os registros são fictícios/i),
    ).not.toBeInTheDocument();
  });

  it("mostra o estado de carregamento antes dos dados chegarem", async () => {
    renderApp("/");

    expect(await screen.findByText("Carregando painel…")).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Resumo do escritório" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Carregando painel…")).not.toBeInTheDocument();
  });

  it("mostra os quatro indicadores calculados do escritório", async () => {
    renderApp("/");

    const resumo = await screen.findByRole("region", {
      name: "Resumo do escritório",
    });

    for (const label of [
      "Leads ativos",
      "Clientes",
      "Casos em andamento",
      "Tarefas abertas",
    ]) {
      expect(within(resumo).getByText(label)).toBeInTheDocument();
    }
  });

  it("lista os leads recentes em uma tabela com cabeçalho e três linhas", async () => {
    renderApp("/");

    const tabela = await screen.findByRole("table");

    expect(within(tabela).getAllByRole("row")).toHaveLength(4);
    for (const nome of [
      "Mariana Oliveira",
      "João Pedro Santos",
      "Fernanda Costa",
    ]) {
      expect(within(tabela).getByText(nome)).toBeInTheDocument();
    }
    for (const status of ["Novo", "Contatado", "Qualificado"]) {
      expect(within(tabela).getByText(status)).toBeInTheDocument();
    }
  });

  it("lista as tarefas com um botão de concluir acessível por tarefa", async () => {
    renderApp("/");

    expect(
      await screen.findAllByRole("button", { name: /^Concluir:/ }),
    ).toHaveLength(3);
    expect(
      screen.getByRole("button", {
        name: "Concluir: Revisar documentação inicial",
      }),
    ).toBeInTheDocument();
  });
});

describe("Navegação lateral", () => {
  it("marca 'Visão geral' como página atual ao iniciar", async () => {
    renderApp("/");
    await screen.findByRole("navigation", { name: "Navegação principal" });

    expect(
      within(getNav()).getByRole("link", { name: "Visão geral" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(getNav()).getByRole("link", { name: "Leads" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("muda a página, o item atual e o breadcrumb ao clicar em um item", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await screen.findByRole("navigation", { name: "Navegação principal" });

    await user.click(within(getNav()).getByRole("link", { name: "Clientes" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Clientes" }),
    ).toBeInTheDocument();
    expect(
      within(getNav()).getByRole("link", { name: "Clientes" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(getNav()).getByRole("link", { name: "Visão geral" }),
    ).not.toHaveAttribute("aria-current");
    expect(
      screen.getByText("Clientes", { selector: ".breadcrumb strong" }),
    ).toBeInTheDocument();
  });
});

describe("Menu responsivo", () => {
  it("abre e fecha o menu, refletindo o estado em aria-expanded", async () => {
    const user = userEvent.setup();
    renderApp("/clientes");
    const abrir = await screen.findByRole("button", { name: "Abrir menu" });
    expect(abrir).toHaveAttribute("aria-expanded", "false");
    expect(abrir).toHaveAttribute("aria-controls", "sidebar");
    expect(getSidebar()).not.toHaveClass("sidebar-open");

    await user.click(abrir);

    expect(abrir).toHaveAttribute("aria-expanded", "true");
    expect(getSidebar()).toHaveClass("sidebar-open");

    // Existem dois controles "Fechar menu": o véu escuro e o botão do menu.
    const fechar = screen.getAllByRole("button", { name: "Fechar menu" });
    expect(fechar).toHaveLength(2);

    await user.click(fechar[0]);

    expect(abrir).toHaveAttribute("aria-expanded", "false");
    expect(getSidebar()).not.toHaveClass("sidebar-open");
  });

  it("mantém a navegação por teclado no menu aberto e devolve o foco ao fechar", async () => {
    const user = userEvent.setup();
    renderApp("/ajuda");
    const opener = await screen.findByRole("button", { name: "Abrir menu" });
    await user.click(opener);
    const menu = within(
      screen.getByRole("dialog", { name: "Menu do escritório" }),
    );
    const close = menu.getByRole("button", { name: "Fechar menu" });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(menu.getByRole("button", { name: "Sair da conta" })).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("search")).toBeNull();
    await user.keyboard("{Escape}");
    expect(opener).toHaveFocus();
  });

  it("fecha o menu aberto ao pressionar Escape", async () => {
    const user = userEvent.setup();
    renderApp("/clientes");

    await user.click(await screen.findByRole("button", { name: "Abrir menu" }));
    expect(getSidebar()).toHaveClass("sidebar-open");

    await user.keyboard("{Escape}");

    expect(getSidebar()).not.toHaveClass("sidebar-open");
    expect(screen.getByRole("button", { name: "Abrir menu" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("fecha o menu ao escolher um item de navegação", async () => {
    const user = userEvent.setup();
    renderApp("/clientes");

    await user.click(await screen.findByRole("button", { name: "Abrir menu" }));
    await user.click(within(getNav()).getByRole("link", { name: "Casos" }));

    expect(getSidebar()).not.toHaveClass("sidebar-open");
  });
});

describe("Busca rápida", () => {
  it("abre o campo de busca com foco e fecha com Escape", async () => {
    const user = userEvent.setup();
    renderApp("/clientes");

    expect(
      screen.queryByRole("textbox", { name: "Buscar" }),
    ).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Buscar" }));

    expect(screen.getByRole("textbox", { name: "Buscar" })).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(
      screen.queryByRole("textbox", { name: "Buscar" }),
    ).not.toBeInTheDocument();
  });

  it("filtra sem acentos e preserva a página quando a busca não encontra módulos", async () => {
    const { router } = renderApp("/clientes");
    await screen.findByRole("button", { name: "Buscar" });

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const search = screen.getByRole("textbox", { name: "Buscar" });
    const form = screen.getByRole("search", { name: "Navegação rápida" });
    fireEvent.change(search, { target: { value: "inexistente" } });
    fireEvent.submit(form);
    expect(screen.getByText("Nenhum módulo encontrado.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/clientes");

    fireEvent.change(search, { target: { value: "configuracoes" } });
    fireEvent.submit(form);
    await screen.findByText("Configurações", {
      selector: ".breadcrumb strong",
    });
    expect(router.state.location.pathname).toBe("/configuracoes");
    expect(search).not.toBeInTheDocument();
  });
});
