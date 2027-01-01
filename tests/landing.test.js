import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function parse(file) {
  return new DOMParser().parseFromString(
    readFileSync(file, "utf8"),
    "text/html",
  );
}
const preview = parse("public/conheca.html");

describe("Apresentação pública da NEKA", () => {
  it("mantém a prévia no mesmo ambiente e todas as referências internas válidas", () => {
    expect(preview.querySelector('meta[name="robots"]').content).toContain(
      "noindex",
    );
    const ids = Array.from(preview.querySelectorAll("[id]"), (el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const el of preview.querySelectorAll('[href^="#"]'))
      expect(ids).toContain(el.getAttribute("href").slice(1));
    expect(preview.querySelectorAll('.plans a[href="/cadastro"]')).toHaveLength(
      3,
    );
    expect(preview.querySelector("form")).toBeNull();
  });
  it("leva à NIA pelo menu e pela demonstração e identifica os dados fictícios", () => {
    expect(preview.querySelector('#menu a[href="#nia"]')).not.toBeNull();
    expect(preview.querySelector('.demo a[href="#nia"]')).not.toBeNull();
    const nia = preview.querySelector("#nia");
    expect(nia.textContent).toMatch(/fictíci/i);
    expect(nia.querySelector('a[href="/cadastro"]')).not.toBeNull();
  });
  it("explica o salvamento opcional da memória por conta, escritório e processo", () => {
    const faq = preview
      .querySelector(".questions")
      .textContent.replace(/\s+/g, " ");
    expect(faq).toContain("Se você decidir salvar a memória do processo");
    expect(faq).toContain("guarda no servidor");
    expect(faq).toContain("à sua conta, ao escritório e ao processo");
    expect(faq).toContain("não envia uma cópia do PDF");
  });
  it("mostra os valores dos termos e as condições de renovação", () => {
    const plans = preview
      .querySelector(".plans")
      .textContent.replace(/\s+/g, " ");
    const terms = parse("public/termos.html").body.textContent.replace(
      /\s+/g,
      " ",
    );
    for (const value of [
      "R$ 59,90",
      "R$ 115,00",
      "R$ 597,00",
      "R$ 997,00",
      "20 escritórios",
    ]) {
      expect(terms).toContain(value);
      expect(plans).toContain(value);
    }
    expect(preview.querySelector("#fundador").textContent).toContain(
      "R$ 997,00",
    );
  });
  it("expõe parcelas, totais e economias com o mês promocional", () => {
    const cards = preview.querySelectorAll(".plans article");
    const money = (n) => "R$ " + (n / 100).toFixed(2).replace(".", ",");
    for (const [i, total] of [59700, 99700].entries()) {
      expect(cards[i].querySelector(".price strong").textContent).toContain(
        "12x de " + money(Math.round(total / 12)),
      );
      expect(cards[i].querySelector(".price small").textContent).toContain(
        money(total),
      );
    }
    expect(cards[1].querySelector(".price small").textContent).toContain(
      "aproximada",
    );
    expect(cards[1].querySelector(".savings").textContent).toContain(
      money(5990 + 11 * 11500 - 99700),
    );
    expect(cards[0].querySelector(".savings").textContent).toContain("R$ 400");
    expect(cards[2].querySelector(".price strong").textContent).toContain(
      "R$ 59,90",
    );
  });
  it("publica o site separado, com cadastro e entrada no aplicativo oficial", () => {
    execFileSync(process.execPath, ["scripts/build-landing.mjs"]);
    const page = parse("dist-site/index.html");
    expect(page.querySelector('link[rel="canonical"]').href).toBe(
      "https://nekajuridico.com.br/",
    );
    expect(page.querySelector('meta[name="robots"]')).toBeNull();
    expect(
      page.querySelector(
        '#nia a[href="https://app.nekajuridico.com.br/cadastro"]',
      ),
    ).not.toBeNull();
    const figures = page.querySelectorAll(".nia-figure img");
    expect(figures.length).toBeGreaterThanOrEqual(2);
    for (const path of [
      ...Array.from(figures, (img) => img.getAttribute("src")),
      "/nia/02-orientacao.webp",
      "/nia/03-anotacao.webp",
      "/nia/04-concentracao.webp",
      "/nia/05-conclusao.webp",
      "/nia/movimentos.webp",
    ]) {
      expect(path).toMatch(/^\/nia\/.*\.webp$/);
      expect(readFileSync(`dist-site${path}`)).toEqual(
        readFileSync(`public${path}`),
      );
    }
    for (const [ext, selector, attribute] of [
      ["css", 'link[rel="stylesheet"][href^="/marketing/"]', "href"],
      ["js", 'script[src^="/marketing/"]', "src"],
    ]) {
      const bytes = readFileSync(`public/marketing/neka.${ext}`);
      const hash = createHash("sha256")
        .update(bytes)
        .digest("hex")
        .slice(0, 16);
      const path = page.querySelector(selector).getAttribute(attribute);
      expect(path).toBe(`/marketing/neka.${hash}.${ext}`);
      expect(readFileSync(`dist-site${path}`).equals(bytes)).toBe(true);
      expect(
        readFileSync(`dist-site/marketing/neka.${ext}`).equals(bytes),
      ).toBe(true);
    }
    const arch = page.querySelector(".scene > img").getAttribute("src");
    expect(arch).toBe("/marketing/atrio.svg");
    expect(readFileSync(`dist-site${arch}`)).toEqual(
      readFileSync(`public${arch}`),
    );
    expect(page.querySelector("[data-nia-stage] img")).not.toBeNull();
    for (const [ext, selector, attribute] of [
      ["css", 'link[href^="/marketing/nia-motion."]', "href"],
      ["js", 'script[src^="/marketing/nia-motion."]', "src"],
    ]) {
      const bytes = readFileSync(`public/marketing/nia-motion.${ext}`);
      const digest = createHash("sha256")
        .update(bytes)
        .digest("hex")
        .slice(0, 16);
      const path = page.querySelector(selector).getAttribute(attribute);
      expect(path).toBe(`/marketing/nia-motion.${digest}.${ext}`);
      expect(readFileSync(`dist-site${path}`).equals(bytes)).toBe(true);
    }
    expect(page.querySelector("script:not([src]), style, [style]")).toBeNull();
    const links = Array.from(page.querySelectorAll("a"), (el) =>
      el.getAttribute("href"),
    ).filter((h) => !h.startsWith("#") && !h.startsWith("mailto:"));
    expect(new Set(links)).toEqual(
      new Set(
        ["cadastro", "entrar", "termos.html", "privacidade.html"].map(
          (path) => "https://app.nekajuridico.com.br/" + path,
        ),
      ),
    );
    expect(
      page.querySelectorAll(
        '.plans a[href="https://app.nekajuridico.com.br/cadastro"]',
      ),
    ).toHaveLength(3);
  });
});
it("apresenta DJEN, conferência humana e limites dos canais", () => {
  expect(preview.querySelector("#intimacoes").textContent).toContain(
    "Meus avisos",
  );
  expect(preview.querySelector("[data-open=intimacoes]")).not.toBeNull();
  expect(preview.querySelector("#readDemo")).not.toBeNull();
  expect(preview.querySelector("#checkDemo")).not.toBeNull();
  const faq = preview.querySelector(".questions").textContent;
  expect(faq).toContain("O advogado calcula");
  expect(faq).toContain("Meu INSS");
  expect(faq).toContain("não acessa inquéritos sigilosos");
  expect(faq).not.toContain("Não. A agenda organiza");
});
describe("Demonstração interativa", () => {
  const get = (selector) => document.querySelector(selector);
  const option = (id) => get(`#nia button[data-nia-demo="${id}"]`);
  const result = () => get("#niaResult [data-nia-panel]:not([hidden])");
  let events;

  beforeEach(async () => {
    // O script instala os eventos no documento ao carregar.
    vi.resetModules();
    document.body.innerHTML = preview.body.innerHTML;
    get(".demo").scrollIntoView = () => {};
    events = vi.spyOn(document, "addEventListener");
    await import("../public/marketing/neka.js");
  });
  afterEach(() => {
    for (const args of events.mock.calls) document.removeEventListener(...args);
    events.mockRestore();
    document.body.replaceChildren();
  });

  it("distingue o retorno da visão geral e devolve o foco ao módulo", () => {
    const overview = get('.modules [data-open="resumo"]');
    get('.modules [data-open="agenda"]').click();
    const back = get('#detail button[data-open="resumo"]');
    expect(overview).toHaveAccessibleName("Visão geral");
    expect(back).toHaveAccessibleName("Voltar à visão geral");
    back.focus();
    back.click();
    expect(get("#detail")).not.toBeVisible();
    expect(overview).toHaveAttribute("aria-pressed", "true");
    expect(overview).toHaveFocus();
  });

  it("liga a página dos autos ao recibo e à defesa", () => {
    expect(get("#lead-title")).toHaveTextContent("Você tem um dia.");
    expect(get("#evidence-title")).toHaveTextContent("página 347");
    for (const link of [
      get(".ctas [data-compare]"),
      get(".spread [data-compare]"),
    ]) {
      link.addEventListener("click", (event) => event.preventDefault());
      link.click();
      expect(result().dataset.niaPanel).toBe("compare");
      expect(result().querySelector("details").open).toBe(true);
      get("#reset").click();
    }
  });
  it("atualiza a agenda ao conferir o recibo e mostra a equipe", () => {
    for (let i = 0; i < 4; i++) get("#turn").click();
    get('[data-open="agenda"]').click();
    expect(get(".records")).toHaveTextContent("Conferir comprovante de abril");
    get('.modules [data-open="tarefas"]').click();
    get(".records .todos label:last-child input").click();
    get('[data-open="agenda"]').click();
    expect(get(".records")).not.toHaveTextContent(
      "Conferir comprovante de abril",
    );
    get('[data-open="equipe"]').click();
    expect(get(".records")).toHaveTextContent("Ana Lima");
  });
  it("revela a divergência por página sem cadastrar nada até a confirmação", () => {
    const page = () => get("[data-sheet]:not([hidden])");
    const turn = get("#turn");
    expect(get(".archive")).toHaveAccessibleName(/fictício/);
    expect(get("#fileStory")).toHaveAttribute("aria-live", "polite");
    expect(get(".file-actions")).toBeVisible();
    expect(get("#rewind")).toBeDisabled();
    expect(page()).toHaveTextContent("Intimação");
    expect(page()).toHaveTextContent("recibo de pagamento");
    turn.click();
    expect(page()).toHaveTextContent("Contestação · p. 3");
    expect(page().querySelector("mark")).toHaveTextContent("abril");
    get("#rewind").click();
    expect(get("#rewind")).toBeDisabled();
    expect(turn).toHaveFocus();
    turn.click();
    turn.click();
    expect(page()).toHaveTextContent("Recibo · p. 1");
    expect(page().querySelector("mark")).toHaveTextContent("março");
    turn.click();
    expect(
      document.querySelectorAll("[data-sheet]:not([hidden])"),
    ).toHaveLength(1);
    expect(page()).toHaveTextContent("Março ou abril?");
    expect(get(".todos")).not.toHaveTextContent(
      "Conferir comprovante de abril",
    );
    expect(turn).toHaveTextContent("Simular tarefa");
    turn.click();
    expect(get(".records .todos")).toHaveTextContent(
      "Conferir comprovante de abril",
    );
    expect(get(".records .todos label:last-child input")).toHaveFocus();
    expect(get("[data-count]")).toHaveTextContent("04");
    expect(get("[data-nia-next]")).toHaveTextContent("2");
    expect(turn).toHaveTextContent("Ver tarefa");
    turn.click();
    expect(get("[data-count]")).toHaveTextContent("04");
    option("task").click();
    get("#niaSave").click();
    expect(get("[data-count]")).toHaveTextContent("05");
    get("#reset").click();
    expect(page()).toHaveTextContent("Intimação");
    expect(get(".todos")).not.toHaveTextContent(
      "Conferir comprovante de abril",
    );
    expect(get("[data-count]")).toHaveTextContent("03");
    expect(get("[data-nia-next]")).toHaveTextContent("1");
  });

  it("mantém acesso ao cadastro sem scripts e não oferece envio de PDFs no site público", () => {
    const hero = preview.querySelector(".front");
    expect(hero.querySelector(".ctas a").getAttribute("href")).toBe(
      "/cadastro",
    );
    expect(hero.querySelector("#turn").getAttribute("aria-controls")).toBe(
      "fileStory",
    );
    expect(hero.querySelector(".file-actions").hidden).toBe(true);
    expect(
      hero.querySelector("[data-sheet]:not([hidden])").textContent,
    ).toContain("Intimação");
    expect(preview.querySelector("input[type=file]")).toBeNull();
    expect(preview.querySelectorAll("h1")).toHaveLength(1);
  });

  it("mantém a leitura pessoal separada da conferência e permite reiniciar a demonstração", () => {
    get("#tryNotice").click();
    expect(get("#mockNotice").hidden).toBe(false);
    get("#readDemo").click();
    expect(get("[data-shared]").textContent).toContain("Pendente");
    get("#checkDemo").click();
    expect(get("[data-shared]").textContent).toContain("Conferida");
    get("#reset").click();
    expect(get("#readDemo").disabled).toBe(false);
    expect(get("#checkDemo").disabled).toBe(false);
    get('.modules [data-open="tarefas"]').click();
    expect(get(".records .todos")).not.toBeNull();
  });
  it("mantém uma tarefa por linha ao enviar o exemplo para a agenda", () => {
    const css = document.createElement("style");
    css.textContent = readFileSync("public/marketing/neka.css", "utf8");
    document.head.append(css);
    try {
      for (let i = 0; i < 4; i++) get("#turn").click();
      const tasks = get(".records > .todos");
      expect(tasks.querySelectorAll("label")).toHaveLength(4);
      expect(getComputedStyle(tasks).display).toBe("grid");
      expect(getComputedStyle(tasks).gridTemplateColumns).toBe(
        "minmax(0px, 1fr)",
      );
      expect(getComputedStyle(tasks.querySelector("span")).textAlign).not.toBe(
        "right",
      );
    } finally {
      css.remove();
    }
  });
  it("mostra uma resposta da NIA por vez e indica a opção selecionada", () => {
    expect(get("#niaResult")).toHaveAttribute("aria-live", "polite");
    const options = ["compare", "week", "documents", "task", "day"];
    expect(result().dataset.niaPanel).toBe("day");
    for (const id of options) {
      expect(option(id)).toBeVisible();
      expect(option(id)).toHaveAttribute("aria-controls", "niaResult");
      option(id).click();
      for (const key of options) {
        expect(option(key)).toHaveAttribute("aria-pressed", String(key === id));
      }
      expect(
        document.querySelectorAll("#niaResult [data-nia-panel]:not([hidden])"),
      ).toHaveLength(1);
      expect(result().dataset.niaPanel).toBe(id);
    }
  });
  it("contrasta trechos e permite verificar o recibo sem abrir arquivos reais", () => {
    option("compare").click();
    const panel = result();
    expect(panel).toHaveTextContent("Petição inicial · p. 2");
    expect(panel).toHaveTextContent("Contestação · p. 3");
    expect(panel.querySelector("a, input")).toBeNull();
    const receipt = panel.querySelector("details");
    expect(receipt.open).toBe(false);
    receipt.querySelector("summary").click();
    expect(receipt.open).toBe(true);
    expect(receipt).toHaveTextContent("referente ao mês de março");
    expect(receipt).toHaveTextContent("comprovante referente a abril");
    get("#reset").click();
    expect(result().dataset.niaPanel).toBe("day");
    option("compare").click();
    expect(receipt.open).toBe(false);
  });
  it("atualiza o resumo e a semana ao concluir tarefas ou conferir intimações", () => {
    expect(get("[data-nia-today]")).toHaveTextContent("2");
    expect(get("[data-nia-notices]")).toHaveTextContent("1");
    get("#tryNotice").click();
    get("#readDemo").click();
    expect(get("[data-nia-notices]")).toHaveTextContent("1");
    get("#checkDemo").click();
    expect(get("[data-nia-notices]")).toHaveTextContent("0");
    option("week").click();
    const pending = Number(get("[data-nia-pending]").textContent);
    expect(get("[data-nia-done]")).toHaveTextContent("0");
    get('.modules [data-open="tarefas"]').click();
    get(".records .todos input").click();
    expect(Number(get("[data-nia-pending]").textContent)).toBe(pending - 1);
    expect(get("[data-nia-done]")).toHaveTextContent("1");
    option("day").click();
    expect(get("[data-nia-today]")).toHaveTextContent("1");
    expect(get("[data-nia-greeting]")).toHaveTextContent("1 tarefa para hoje");
  });
  it("localiza um documento fictício e só adiciona a tarefa após confirmação", () => {
    option("documents").click();
    expect(result()).toHaveTextContent("André Pires");
    expect(result()).toHaveTextContent("Contrato de locação.pdf");
    expect(result().querySelector("a[download]")).toBeNull();
    option("task").click();
    expect(result()).toHaveTextContent("Ligar para André Pires");
    expect(get(".todos")).not.toHaveTextContent("Ligar para André Pires");
    expect(get("[data-count]")).toHaveTextContent("03");
    get("#niaSave").click();
    expect(result()).toHaveTextContent(/tarefa salva/i);
    expect(get(".todos")).toHaveTextContent("Ligar para André Pires");
    expect(get("[data-count]")).toHaveTextContent("04");
    expect(get("#niaSave")).toHaveTextContent("Ver tarefas");
    get("#niaSave").click();
    expect(get(".records .todos")).toHaveTextContent("Ligar para André Pires");
    expect(get("[data-count]")).toHaveTextContent("04");
    option("week").click();
    expect(get("[data-nia-next]")).toHaveTextContent("2");
    get("#reset").click();
    expect(result().dataset.niaPanel).toBe("day");
    expect(get(".todos")).not.toHaveTextContent("Ligar para André Pires");
    expect(get("[data-count]")).toHaveTextContent("03");
    option("task").click();
    expect(get("#niaSave")).toHaveTextContent("Salvar tarefa");
    expect(get("#niaSave")).toBeEnabled();
  });
});
it("oferece teste opcional sem cartão com acesso ao cadastro", () => {
  expect(preview.querySelector(".ctas a").getAttribute("href")).toBe(
    "/cadastro",
  );
  expect(preview.querySelector(".ctas a").textContent).toContain("7 dias");
  expect(preview.querySelector(".trial-terms").textContent).toContain(
    "Sem cartão",
  );
});

it("distribui a caneca da NEKA e os ícones das duas versões da marca", () => {
  execFileSync(process.execPath, ["scripts/build-landing.mjs"]);
  const page = parse("dist-site/index.html");
  expect(page.querySelectorAll(".brand img")).toHaveLength(3);
  for (const img of page.querySelectorAll(
    '.brand img,link[rel="icon"],link[rel="apple-touch-icon"]',
  )) {
    const file = (img.getAttribute("src") || img.getAttribute("href")).split(
      "?",
    )[0];
    expect(readFileSync("dist-site" + file)).toEqual(
      readFileSync("public" + file),
    );
  }
  const manifest = JSON.parse(
    readFileSync("public/manifest.webmanifest", "utf8"),
  );
  for (const icon of manifest.icons) {
    const png = readFileSync("public" + icon.src.split("?")[0]);
    expect(png.readUInt32BE(16) + "x" + png.readUInt32BE(20)).toBe(icon.sizes);
  }
});
