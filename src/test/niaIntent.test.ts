import { it, expect } from "vitest";
import { classify } from "../features/nia/intent";
it("classifica dúvidas e recusa ambiguidades e identificadores", () => {
  expect(classify("Como criar uma tarefa?")).toBe("tarefas");
  expect(classify("Onde vejo as intimações?")).toBe("intimacoes");
  for (const s of [
    "meu processo 123",
    "cliente@email",
    "casos e leads",
    "parecer jurídico",
    "a".repeat(181),
  ])
    expect(classify(s)).toBeNull();
});
