import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { renderApp } from "./renderApp";
import {
  deleteCaseDocument,
  getCaseDocuments,
} from "../repositories/documentRepository";
import { resetDocumentFixtures } from "./documentRepositoryMock";
vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);
vi.mock(
  "../repositories/documentRepository",
  () => import("./documentRepositoryMock"),
);
it("não exibe detalhes internos quando a consulta pública lança uma exceção", async () => {
  const user = userEvent.setup();
  const { mock } = renderApp("/intimacoes");
  Object.assign(mock.client, {
    functions: {
      invoke: vi
        .fn()
        .mockRejectedValue(new Error("server detail token_secreto")),
    },
  });
  await user.type(
    await screen.findByLabelText("Consultar pelo número do processo"),
    "00000011020268140001",
  );
  await user.click(
    screen.getByRole("button", { name: "Consultar publicações" }),
  );
  expect(
    await screen.findByText(/Não foi possível consultar o DJEN/),
  ).toBeVisible();
  expect(screen.queryByText(/token_secreto/)).toBeNull();
});
it("exige confirmação da exclusão e permite consultar a lista sem repetir a operação", async () => {
  resetDocumentFixtures();
  const user = userEvent.setup();
  vi.mocked(deleteCaseDocument).mockRejectedValueOnce(
    new Error("storage error token_secreto"),
  );
  renderApp("/documentos");
  await user.click(
    await screen.findByRole("button", { name: /Excluir documento:/ }),
  );
  expect(screen.getByText(/exclusão é permanente/)).toBeVisible();
  expect(deleteCaseDocument).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Confirmar" }));
  expect(
    await screen.findByText(/Não foi possível confirmar a exclusão/),
  ).toBeVisible();
  expect(screen.queryByText(/token_secreto/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
  const before = vi.mocked(getCaseDocuments).mock.calls.length;
  await user.click(screen.getByRole("button", { name: "Atualizar lista" }));
  await waitFor(() =>
    expect(getCaseDocuments).toHaveBeenCalledTimes(before + 1),
  );
  expect(deleteCaseDocument).toHaveBeenCalledTimes(1);
});
