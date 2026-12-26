import { expect, it } from "vitest";
import { predictablePassword } from "../features/auth/passwordPolicy";

it("recusa senhas provisórias previsíveis sem bloquear frases", () => {
  expect(predictablePassword("SenhaProvisória2026!")).toBe(true);
  expect(predictablePassword("SenhaDoEscritório#12")).toBe(true);
  expect(predictablePassword("7!Nuvens no escritório azul")).toBe(false);
});
