import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { MemoryRouter, Link } from "react-router-dom";
import { contextGuides } from "../features/nia/contextGuide";
import { usePageGuide } from "../features/nia/usePageGuide";
import { RecoveryGuide, AccessGuide } from "../features/nia/ContextHelp";
import { AskNia } from "../features/nia/AskNia";
import { useState } from "react";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../lib/supabase/client", () => ({ supabase: { rpc } }));
function Guide({
  allow = true,
  auto = true,
}: {
  allow?: boolean;
  auto?: boolean;
}) {
  const { guideNow, target, answer } = usePageGuide(() => allow, allow, auto);
  return (
    <>
      {auto && <RecoveryGuide target={target} answer={answer} />}
      <AskNia guideNow={guideNow} org="org" can={() => allow} />
    </>
  );
}
function Area({ auto = true }) {
  const [active, set] = useState(false);
  return (
    <MemoryRouter initialEntries={["/clientes"]}>
      <main id="main-content">
        <Guide auto={auto} />
        <button onClick={() => set(!active)}>Alternar</button>
        {active && (
          <div className="removal-notice">
            Nome sigiloso
            <span data-nia-recovery="cases" />
          </div>
        )}
        <Link to="/casos?vinculo=secret">Casos</Link>
      </main>
    </MemoryRouter>
  );
}
it("reage a exclusão bloqueada, fecha a dica e acompanha a mudança de tela", async () => {
  render(<Area />);
  fireEvent.click(screen.getByText("Alternar"));
  const tip = await screen.findByRole("button", {
    name: /NIA · O que faço agora/,
  });
  expect(tip.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(tip);
  expect(screen.getByText(/Arquivar um caso mantém/)).not.toHaveTextContent(
    "Nome sigiloso",
  );
  fireEvent.click(tip);
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "O que faço agora?" },
  });
  fireEvent.click(screen.getByText("Consultar NIA"));
  expect(await screen.findByText(/Arquivar um caso mantém/)).toBeVisible();
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Alternar"));
  await waitFor(() =>
    expect(screen.queryByText(/Arquivar um caso mantém/)).toBeNull(),
  );
  fireEvent.click(screen.getByText("Casos"));
  expect(
    await screen.findByText(contextGuides["/casos?vinculo"].question),
  ).toBeVisible();
});
it("respeita a exibição manual", async () => {
  render(<Area auto={false} />);
  fireEvent.click(screen.getByText("Alternar"));
  expect(screen.queryByText(/NIA · O que faço/)).toBeNull();
});
it("não orienta seção indisponível", () => {
  render(
    <MemoryRouter initialEntries={["/financeiro"]}>
      <Guide allow={false} />
    </MemoryRouter>,
  );
  expect(screen.queryByText(contextGuides["/financeiro"].question)).toBeNull();
});
it("não habilita conteúdo de fundador pelo parâmetro de URL", () => {
  render(
    <MemoryRouter initialEntries={["/configuracoes?aba=conversoes"]}>
      <Guide />
    </MemoryRouter>,
  );
  expect(
    screen.queryByText(contextGuides["/configuracoes?aba=conversoes"].question),
  ).toBeNull();
});
it.each(Object.entries(contextGuides))("guia local %s", async (path, guide) => {
  const url = path.includes("?") && !path.includes("=") ? path + "=1" : path;
  const publicPage =
    /^\/(entrar|cadastro|onboarding|convite|recuperar|redefinir)/.test(path);
  render(
    <MemoryRouter initialEntries={[url]}>
      <main id="main-content">
        {path.endsWith("conversoes") && <Link to={path}>Painel</Link>}
        {publicPage ? <AccessGuide /> : <Guide />}
      </main>
    </MemoryRouter>,
  );
  const q = await screen.findByText(guide.question, { exact: false });
  fireEvent.click(q);
  expect(await screen.findByText(guide.answer)).toBeVisible();
  expect(rpc).not.toHaveBeenCalled();
});
