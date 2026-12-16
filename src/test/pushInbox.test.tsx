import { screen, render, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { identifyAlert } from "../features/djen/push";
import { PushInbox } from "../features/djen/PushInbox";
import { renderApp } from "./renderApp";
const npu = "00000011020268140001";
const formatted = "0000001-10.2026.8.14.0001";
const link = { id: "caso", label: "Caso de teste", protocol: formatted };
const watch = { case_id: link.id, npu, enabled: true };
it("aceita o mesmo número repetido no protocolo e no acompanhamento", () => {
  expect(identifyAlert(formatted + " " + npu, [link], [watch])).toEqual({
    caseId: "caso",
    npu,
  });
  expect(identifyAlert(npu, [{ ...link, protocol: null }], [watch])).toEqual({
    caseId: "caso",
    npu,
  });
  expect(identifyAlert(npu, [link], [])).toEqual({ caseId: "caso", npu });
});
it("recusa colagens excessivas, números ausentes, incorretos ou ambíguos", () => {
  for (const x of [
    "sem processo",
    "a".repeat(33000) + npu,
    "0" + npu,
    "00000011120268140001",
    formatted + " 0000001-11.2026.8.14.0001",
    formatted + " 0000002-92.2026.8.14.0001",
  ])
    expect(identifyAlert(x, [link], [watch]).error).toBeTruthy();
  expect(
    identifyAlert(npu, [link, { ...link, id: "segundo" }], []).error,
  ).toMatch(/mais de um caso/);
  expect(
    identifyAlert(
      npu,
      [{ ...link, protocol: null }],
      [{ ...watch, enabled: false }],
    ).error,
  ).toMatch(/Nenhum/);
});
it.each([true, false])(
  "exige revisão e não entrega o conteúdo do e-mail ao servidor, criado=%s",
  async (created) => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue(created);
    render(<PushInbox cases={[link]} watches={[]} onSave={save} />);
    await user.click(screen.getByText("Avisos dos tribunais por e-mail"));
    const field = screen.getByLabelText(/Trecho do aviso/);
    fireEvent.change(field, {
      target: {
        value: "Exemplo confidencial https://example.invalid " + formatted,
      },
    });
    await user.click(screen.getByText("Identificar caso"));
    expect(screen.queryByText(/confidencial/)).not.toBeInTheDocument();
    expect(document.querySelector("textarea")).toBeNull();
    fireEvent.change(screen.getByLabelText("Data do ato"), {
      target: { value: "2026-01-01" },
    });
    await user.selectOptions(
      screen.getByLabelText("Tipo de movimentação"),
      "Juntada",
    );
    await user.click(screen.getByText("Salvar no histórico"));
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByLabelText(/Conferi o processo/));
    await user.click(screen.getByText("Salvar no histórico"));
    expect(save.mock.calls).toEqual([
      [{ caseId: link.id, npu, day: "2026-01-01", kind: "Juntada" }],
    ]);
    expect(await screen.findByRole("status")).toHaveTextContent(
      created ? /registrada/ : /Já existe/,
    );
  },
);
it("mantém o acesso restrito para colaborador", async () => {
  renderApp("/intimacoes", {
    organizations: [{ id: "equipe", role: "collaborator", name: "Equipe" }],
  });
  await screen.findByText("Movimentações processuais");
  expect(
    screen.queryByText("Avisos dos tribunais por e-mail"),
  ).not.toBeInTheDocument();
});
it("descarta o rascunho ao fechar e impede gravar um vínculo alterado", async () => {
  const user = userEvent.setup();
  const save = vi.fn();
  const component = render(
    <PushInbox cases={[link]} watches={[]} onSave={save} />,
  );
  const button = screen.getByText("Avisos dos tribunais por e-mail");
  await user.click(button);
  const field = screen.getByLabelText(/Trecho do aviso/);
  fireEvent.change(field, { target: { value: formatted } });
  await user.click(button);
  await vi.waitFor(() => expect(field).toHaveValue(""));
  await user.click(button);
  fireEvent.change(field, { target: { value: formatted } });
  await user.click(screen.getByText("Identificar caso"));
  component.rerender(
    <PushInbox
      cases={[link, { ...link, id: "ambiguous" }]}
      watches={[]}
      onSave={save}
    />,
  );
  fireEvent.submit(screen.getByText("Salvar no histórico").closest("form")!);
  expect(await screen.findByRole("alert")).toHaveTextContent(/vínculo mudou/);
  expect(save).not.toHaveBeenCalled();
});
