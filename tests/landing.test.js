import { execFileSync } from "node:child_process";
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
