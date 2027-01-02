import { expect, it } from "vitest";
import { reading } from "../features/documents/reading";
import { evidence } from "../features/documents/reviewText";
import { answer, suggestions } from "../features/documents/niaInsights";
import { selectPage } from "../features/documents/niaSummary";
import { querySession } from "../features/documents/dossier";

it.each([
  "Não condeno a ré.",
  "Não rejeito a alegação.",
  "Não indefiro o pedido.",
])("não deduz o resultado inverso em %s", (text) => {
  expect(reading(text)).toMatchObject({
    granted: false,
    refused: false,
    ruling: false,
  });
});
it("separa a negativa expressa do acolhimento", () => {
  expect(reading("Não acolho o pedido.")).toMatchObject({
    granted: false,
    refused: true,
  });
  expect(reading("Condeno a ré.").granted).toBe(true);
});
it.each([
  "Não se intime a parte autora.",
  "A parte não deverá apresentar testemunhas.",
  "Não se juntem os comprovantes.",
])("exclui providência negada em %s", (text) => {
  const report = {
    texts: [text],
    pages: [selectPage(text, 1)],
    thin: [],
    skipped: [],
    failed: [],
  };
  expect(reading(text).measure).toBe(false);
  expect(answer("Qual providência devo cumprir?", report)).toHaveLength(0);
  expect(
    report.pages.flat().some((h) => h.labels.includes("Providências")),
  ).toBe(false);
  expect(evidence(report, "Providência").total).toBe(0);
  expect(suggestions(report).some((x) => /providência/i.test(x.title))).toBe(
    false,
  );
  expect(
    querySession("Qual providência devo cumprir?", [
      { name: "A.pdf", texts: [text] },
    ]).matches,
  ).toHaveLength(0);
});
