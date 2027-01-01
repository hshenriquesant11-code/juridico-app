import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./renderApp";
import { teamError } from "../features/team/teamError";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../lib/supabase/client", () => ({
  supabase: { rpc },
  isSupabaseConfigured: true,
}));

describe("NEKA 1.5.1 • mensagens de equipe", () => {
  it.each([
    "members",
    "invitations",
    "create",
    "accept",
    "role",
    "remove",
    "revoke",
    "sections",
  ] as const)("não exibe o retorno técnico em %s", (step) => {
    const result = teamError(
      {
        message: "foreign key invalid team_secret abc@exemplo.com",
        code: "23503",
      },
      step,
    );
    expect(result).not.toMatch(/foreign|team_secret|@/);
    expect(result).toMatch(/atualiz[ae]|confira|feche/i);
  });
  it("explica o limite sem sugerir exclusão automática", () => {
    expect(
      teamError(
        { message: "Este escritório atingiu o limite de 5 membros." },
        "create",
      ),
    ).toMatch(/convites pendentes/);
  });
  it("orienta em caso de convite expirado e segundo fator", () => {
    expect(teamError(new Error("Este convite expirou."), "accept")).toMatch(
      /gerar outro/,
    );
    expect(
      teamError(
        {
          code: "42501",
          message: "Conclua a verificação em duas etapas antes de continuar.",
        },
        "revoke",
      ),
    ).toMatch(/duas etapas/);
  });
  it("não repete mensagens técnicas da API na tela de aceite", async () => {
    rpc.mockResolvedValue({
      error: { message: "duplicate key 777_debug_member", code: "23505" },
    });
    renderApp("/convite/aceitar?token=" + "a".repeat(64));
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Aceitar convite" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /confira se o escritório/i,
    );
    expect(screen.queryByText(/777_debug/)).toBeNull();
  });
});
