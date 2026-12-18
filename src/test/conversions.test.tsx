import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readVisit,
  rememberVisit,
  attributeSignup,
} from "../features/auth/attribution";
import { Conversions } from "../features/workspace/Conversions";
import { renderApp } from "./renderApp";

const id = "5213e091-2cbe-4d93-9129-fe7fff00c03a";
const confirmed = {
  id: "one",
  email_confirmed_at: "2026-12-18T11:22:00Z",
} as User;
const key = "neka:optional-attribution:v1";
afterEach(() => {
  localStorage.removeItem(key);
  sessionStorage.removeItem(key);
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe("Atribuição opcional", () => {
  it("ignora fragmentos de autenticação, valores extras e endereços sem código", () => {
    expect(readVisit("#access_token=xyz")).toBeNull();
    expect(readVisit("#neka_visit=" + id + "&code=abc")).toBeNull();
    expect(readVisit("")).toBeNull();
    expect(readVisit("#neka_visit=" + id)).toBe(id);
  });
  it("apresenta a escolha desmarcada e retira o fragmento da barra", async () => {
    const { router } = renderApp("/cadastro#neka_visit=" + id, {
      authenticated: false,
    });
    expect(
      await screen.findByRole("checkbox", { name: /Permito associar/ }),
    ).not.toBeChecked();
    await waitFor(() => expect(router.state.location.hash).toBe(""));
    expect(localStorage.getItem(key)).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
  });
  it("exige autorização e a mesma conta confirmada, sem repetir vínculo já registrado", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const client = { rpc } as unknown as SupabaseClient;
    rememberVisit(null, null);
    await attributeSignup(client, confirmed);
    rememberVisit(id, confirmed.id);
    await attributeSignup(client, {
      ...confirmed,
      email_confirmed_at: undefined,
    });
    await attributeSignup(client, { ...confirmed, id: "two" });
    expect(rpc).not.toHaveBeenCalled();
    await attributeSignup(client, confirmed);
    await attributeSignup(client, confirmed);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("link_site_signup", { p_visit: id });
    expect(localStorage.getItem(key)).toBeNull();
  });
  it("descarta o vínculo expirado e não interrompe o acesso", async () => {
    vi.useFakeTimers();
    const rpc = vi.fn();
    rememberVisit(id, confirmed.id);
    rememberVisit(id, null);
    vi.setSystemTime(Date.now() + 86400001);
    await attributeSignup({ rpc } as unknown as SupabaseClient, confirmed);
    expect(rpc).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
  });
});
it("separa os canais e exclui contas sem vínculo da taxa de conversão", () => {
  const dia = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const sample = {
    dia,
    origem: "instagram_direct",
    visitas: 3,
    demonstracoes: 2,
    cliques_cadastro: 2,
    cadastros: 1,
    confirmados: 1,
    escritorios_criados: 1,
    testes_ativados: 1,
    primeiro_uso: 1,
    primeira_tarefa: 0,
    assinaturas_pagas: 0,
    testes_convertidos: 0,
  };
  render(
    <Conversions
      data={[
        sample,
        {
          ...sample,
          origem: "sem_atribuicao",
          visitas: 0,
          demonstracoes: 0,
          cliques_cadastro: 0,
        },
      ]}
      refresh={vi.fn()}
      busy={false}
    />,
  );
  expect(screen.getByText("50%")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Origem"), {
    target: { value: "sem_atribuicao" },
  });
  expect(screen.getByText(/Sem cliques/)).toBeInTheDocument();
});
