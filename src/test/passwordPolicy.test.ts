import { describe, expect, it, vi } from "vitest";
import {
  predictablePassword,
  checkPasswordList,
} from "../features/auth/passwordPolicy";

describe("verificação local de senhas novas", () => {
  it.each([
    "Password123456!",
    "P@55w0rd-2026!!",
    "Minha-S3nh@-2026!",
    "Neka.Jurídico!2026",
    "QwErTy-12345678!",
    "Abcd!1234567890",
    "1Q2w3e4r5t6y7u!",
    "1Qaz!2Wsx#3Edc+",
    "Aa1!Aa1!Aa1!Aa1!",
    "ExemploExemplo1!",
    "Conta.Teste!2026",
    "Conta.Teste+tag@exemplo.test!1",
  ])("identifica padrões previsíveis, caso %#", (value) => {
    expect(predictablePassword(value, "conta.teste+tag@exemplo.test")).toBe(
      true,
    );
  });

  it.each([
    "Uma senha com 7 luas e um Café!",
    "Conta.Teste!Bruma 4 farois",
    "NHp9.0c+Yw-6m[5#",
    "Voa!2Pássaros " + "á".repeat(90),
    "Qwerty!2-星空で会おう",
  ])(
    "preserva senhas distintas mesmo com um termo da lista, caso %#",
    (value) => {
      expect(predictablePassword(value, "conta.teste@exemplo.test")).toBe(
        false,
      );
    },
  );
});

it("consulta o dicionário local e preserva frases distintas", async () => {
  expect(await checkPasswordList("Football!20261234")).toContain(
    "lista de senhas comuns",
  );
  expect(await checkPasswordList("Football!4 santos e 7 caminhos")).toBeNull();
});
it("não libera o envio se o recurso local falhar", async () => {
  vi.doMock("../features/auth/knownPasswords", () => {
    throw Error("offline");
  });
  try {
    expect(await checkPasswordList("DuasArvores?!2027")).toContain(
      "Atualize a página",
    );
  } finally {
    vi.doUnmock("../features/auth/knownPasswords");
  }
});
