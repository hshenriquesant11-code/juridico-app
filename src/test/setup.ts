import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// As rotas sob demanda aguardam as consultas de acesso e a importação do módulo.
// O primeiro carregamento pode exceder 1 s ao rodar vários arquivos em paralelo.
configure({ asyncUtilTimeout: 5000 });

// Sem `globals: true`, o auto-cleanup do Testing Library não é registrado.
afterEach(() => {
  cleanup();
});
