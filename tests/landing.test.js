import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
  it("publica o site separado, com cadastro e entrada no aplicativo oficial", () => {
    execFileSync(process.execPath, ["scripts/build-landing.mjs"]);
    const page = parse("dist-site/index.html");
    expect(page.querySelector('link[rel="canonical"]').href).toBe(
      "https://nekajuridico.com.br/",
    );
    expect(page.querySelector('meta[name="robots"]')).toBeNull();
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
it("mantém a leitura pessoal separada da conferência e permite reiniciar a demonstração", async () => {
  document.body.innerHTML = preview.body.innerHTML;
  const prev = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = () => {};
  try {
    await import("../public/marketing/neka.js");
    const get = (s) => document.querySelector(s);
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
  } finally {
    Element.prototype.scrollIntoView = prev;
    document.body.replaceChildren();
  }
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
