import { useSections } from "../../app/providers/useSections";
import "../../styles/office.css";
import { TrialBanner } from "../../app/providers/Trial";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { getPageTitle, navItems } from "../../app/navigation";
import { useAuth } from "../../app/providers/useAuth";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { Icon } from "../ui/Icon";
import { DjenBadge } from "../../features/djen/DjenBadge";
import { QuickNavigation } from "./QuickNavigation";
import "../../styles/aurora.css";

const Nia = lazy(() => import("../../features/nia/Nia"));
const niaSetting = import.meta.env.VITE_NIA_ENABLED;
const niaEnabled =
  niaSetting === "true" ||
  (niaSetting === undefined &&
    import.meta.env.PROD &&
    [
      "https://neka-staging.pages.dev",
      "https://app.nekajuridico.com.br",
    ].includes(window.location.origin));

const organizationRoleLabels: Record<string, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  lawyer: "Advogado",
  collaborator: "Colaborador",
};

function initials(value: string) {
  return (
    value
      .trim()
      .split(/\s+/)
      .filter((part) => /[\p{L}\p{N}]/u.test(part))
      .slice(0, 2)
      .map((part) => part[0]?.toLocaleUpperCase("pt-BR") ?? "")
      .join("") || "NE"
  );
}

const themeKey = "neka:appearance";

function initialDarkTheme() {
  try {
    return window.localStorage.getItem(themeKey) !== "light";
  } catch {
    return true;
  }
}

export function AppShell() {
  const [dark, setDark] = useState(initialDarkTheme);
  const themeAction = dark ? "Ativar tema claro" : "Ativar tema escuro";

  function toggleTheme() {
    setDark(!dark);
    try {
      window.localStorage.setItem(themeKey, dark ? "light" : "dark");
    } catch {
      // A troca continua disponível quando o navegador não permite persistência.
    }
  }

  const sidebar = useRef<HTMLElement>(null);
  const workspaceSelector = useRef<HTMLDivElement>(null);
  const workspaceButton = useRef<HTMLButtonElement>(null);
  const openMenuButton = useRef<HTMLButtonElement>(null);
  const closeMenuButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const {
    organization,
    organizations,
    profileName,
    selectOrganization,
    subscriptionStatus,
  } = useOrganization();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const displayName = profileName || user?.email || "Usuário";
  const organizationName = organization?.name || "Seu escritório";
  const organizationRole = organization
    ? (organizationRoleLabels[organization.role] ?? "Membro")
    : "Espaço do escritório";

  useEffect(() => {
    if (!menuOpen) return;
    const opener = openMenuButton.current;
    closeMenuButton.current?.focus();
    const desktop = window.matchMedia?.("(min-width: 861px)");
    const closeAtDesktop = () => {
      if (desktop?.matches) setMenuOpen(false);
    };
    desktop?.addEventListener("change", closeAtDesktop);
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = sidebar.current?.querySelectorAll<HTMLElement>(
        "a[href],button:not(:disabled)",
      );
      if (!items?.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (
        !sidebar.current?.contains(document.activeElement) ||
        document.activeElement === (event.shiftKey ? first : last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", keepFocus);
    return () => {
      desktop?.removeEventListener("change", closeAtDesktop);
      document.removeEventListener("keydown", keepFocus);
      opener?.focus();
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen && !workspaceMenuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (workspaceMenuOpen) {
        setWorkspaceMenuOpen(false);
        workspaceButton.current?.focus();
      } else {
        setMenuOpen(false);
      }
    };
    const dismissWorkspace = (event: Event) => {
      if (
        workspaceMenuOpen &&
        event.target instanceof Node &&
        !workspaceSelector.current?.contains(event.target)
      )
        setWorkspaceMenuOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("pointerdown", dismissWorkspace);
    document.addEventListener("focusin", dismissWorkspace);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", dismissWorkspace);
      document.removeEventListener("focusin", dismissWorkspace);
    };
  }, [menuOpen, workspaceMenuOpen]);

  const closeMenu = () => setMenuOpen(false);

  const handleWorkspaceSelection = (organizationId: string) => {
    selectOrganization(organizationId);
    setWorkspaceMenuOpen(false);
    if (!menuOpen) workspaceButton.current?.focus();
    closeMenu();
  };

  const { can, manager, keys, loading, failed, retry } = useSections();
  const lastLink = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const active =
      sidebar.current?.querySelector<HTMLElement>(
        ".side-navigation .nav-item-active",
      ) ?? null;
    const previous = lastLink.current;
    lastLink.current = active;
    if (
      !active ||
      !previous?.isConnected ||
      previous === active ||
      !window.matchMedia?.(
        "(min-width: 861px) and (prefers-reduced-motion: no-preference)",
      ).matches
    )
      return;
    const distance = previous.offsetTop - active.offsetTop;
    active
      .querySelector(".nav-cursor")
      ?.animate?.(
        [
          { transform: "translateY(" + distance + "px)" },
          { transform: "translateY(0)" },
        ],
        { duration: 260, easing: "cubic-bezier(.2,.78,.24,1)" },
      );
  }, [pathname, loading, keys]);
  const visibleItems = navItems.filter(
    (item) => item.path === "/" || can(item.path.slice(1)),
  );
  const section = pathname.split("/")[1]?.toLowerCase();
  const restricted =
    navItems.some((item) => item.path === "/" + section && item.path !== "/") &&
    !can(section);
  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
      navigate("/entrar", { replace: true });
    } catch {
      setSignOutError("Não foi possível encerrar a sessão. Tente novamente.");
      setSigningOut(false);
    }
  };

  return (
    <div
      className={`app-shell ${dark ? "neka-dark" : "neka-light"}`}
      data-section={section}
    >
      <a className="skip-link" href="#main-content">
        Pular para o conteúdo
      </a>
      {menuOpen && (
        <button
          className="mobile-scrim"
          tabIndex={-1}
          aria-label="Fechar menu"
          onClick={closeMenu}
        />
      )}
      <aside
        ref={sidebar}
        role={menuOpen ? "dialog" : undefined}
        aria-modal={menuOpen || undefined}
        aria-label={menuOpen ? "Menu do escritório" : undefined}
        id="sidebar"
        className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}
      >
        <div className="brand-row" aria-label="NEKA">
          <div className="brand-mark" aria-hidden="true">
            <img src={dark ? "/neka-claro.svg" : "/neka.svg"} alt="" />
          </div>
          <span className="brand-name">
            neka<span className="brand-period">.</span>
          </span>
          <button
            ref={closeMenuButton}
            className="mobile-close icon-button"
            aria-label="Fechar menu"
            onClick={closeMenu}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="workspace-selector" ref={workspaceSelector}>
          {organizations.length > 1 ? (
            <>
              <button
                ref={workspaceButton}
                className="workspace-switch workspace-switch-button"
                title={organizationName}
                type="button"
                aria-label="Selecionar escritório"
                aria-expanded={workspaceMenuOpen}
                aria-controls={
                  workspaceMenuOpen ? "workspace-options" : undefined
                }
                onClick={() => setWorkspaceMenuOpen((open) => !open)}
              >
                <span className="workspace-avatar">
                  {initials(organizationName)}
                </span>
                <span className="workspace-copy">
                  <strong>{organizationName}</strong>
                  <small>{organizationRole}</small>
                </span>
                <span className="workspace-chevron" aria-hidden="true">
                  <Icon name="chevron" size={14} />
                </span>
              </button>
              {workspaceMenuOpen && (
                <div
                  className="workspace-menu"
                  id="workspace-options"
                  role="group"
                  aria-label="Seus escritórios"
                >
                  {organizations.map((item) => {
                    const selected = item.id === organization?.id;
                    return (
                      <button
                        className={`workspace-option ${selected ? "workspace-option-active" : ""}`}
                        key={item.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleWorkspaceSelection(item.id)}
                      >
                        <span className="workspace-avatar">
                          {initials(item.name)}
                        </span>
                        <span className="workspace-option-copy">
                          <strong>{item.name}</strong>
                          <small>
                            {organizationRoleLabels[item.role] ?? "Membro"}
                          </small>
                        </span>
                        {selected && (
                          <span
                            className="workspace-option-check"
                            aria-label="Escritório selecionado"
                          >
                            ✓
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div
              className="workspace-switch"
              title={organizationName}
              aria-label={`Escritório ${organizationName}`}
            >
              <span className="workspace-avatar">
                {initials(organizationName)}
              </span>
              <span className="workspace-copy">
                <strong>{organizationName}</strong>
                <small>{organizationRole}</small>
              </span>
            </div>
          )}
        </div>

        <div className="side-navigation">
          <div className="side-label" aria-hidden="true">
            Escritório
          </div>
          <nav className="nav-list" aria-label="Navegação principal">
            {visibleItems.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === "/"}
                className={({ isActive }) =>
                  `nav-item ${isActive ? "nav-item-active" : ""}`
                }
                onClick={closeMenu}
              >
                <i className="nav-cursor" aria-hidden="true" />
                <Icon name={item.icon} size={19} />
                <span>{item.label}</span>
                {item.path === "/intimacoes" && <DjenBadge />}
              </NavLink>
            ))}
          </nav>
          <div className="side-spacer" />
          <NavLink
            className={({ isActive }) =>
              `nav-item ${isActive ? "nav-item-active" : ""}`
            }
            to="/ajuda"
            onClick={closeMenu}
          >
            <i className="nav-cursor" aria-hidden="true" />
            <Icon name="help" size={19} />
            <span>Central de ajuda</span>
          </NavLink>
          <NavLink
            to="/configuracoes"
            className={({ isActive }) =>
              `nav-item settings-link ${isActive ? "nav-item-active" : ""}`
            }
            onClick={closeMenu}
          >
            <i className="nav-cursor" aria-hidden="true" />
            <Icon name="settings" size={19} />
            <span>Configurações</span>
          </NavLink>
        </div>
        <div className="profile-row">
          <div className="profile-avatar">{initials(displayName)}</div>
          <div className="profile-copy">
            <strong title={displayName}>{displayName}</strong>
            <small>{user?.email ?? "Conta autenticada"}</small>
          </div>
          <button
            className="icon-button profile-signout"
            type="button"
            aria-label="Sair da conta"
            title="Sair da conta"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
          >
            <Icon name="logout" size={17} />
          </button>
        </div>
        {signOutError && (
          <p className="profile-signout-error" role="alert">
            {signOutError}
          </p>
        )}
      </aside>

      <main className="main-area" inert={menuOpen}>
        <header className="topbar">
          <button
            ref={openMenuButton}
            className="mobile-menu icon-button"
            aria-label="Abrir menu"
            aria-expanded={menuOpen}
            aria-controls="sidebar"
            onClick={() => setMenuOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <div className="breadcrumb" aria-live="polite">
            <span title={organizationName}>{organizationName}</span>
            <Icon name="chevron" size={14} />
            <strong key={pathname}>{getPageTitle(pathname)}</strong>
          </div>
          <div className="top-actions">
            <QuickNavigation items={visibleItems} />
            <button
              className="icon-button theme-toggle"
              type="button"
              aria-label={themeAction}
              title={themeAction}
              onClick={toggleTheme}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {dark ? (
                  <>
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
                  </>
                ) : (
                  <path d="M20.8 14.2a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z" />
                )}
              </svg>
            </button>
            <div className="top-divider" />
            <div className="top-profile" aria-label={`Usuário ${displayName}`}>
              <span className="profile-avatar small-avatar">
                {initials(displayName)}
              </span>
              <span>{displayName}</span>
            </div>
          </div>
        </header>

        <div className="page-content" id="main-content" tabIndex={-1}>
          <TrialBanner key={organization?.id} />
          {niaEnabled &&
            organization &&
            user &&
            subscriptionStatus === "active" &&
            !restricted &&
            !failed &&
            !loading &&
            section !== "leads" && (
              <Suspense fallback={null}>
                <Nia
                  key={JSON.stringify([
                    user.id,
                    organization.id,
                    organization.role,
                    keys,
                  ])}
                  org={organization.id}
                  account={user.id}
                />
              </Suspense>
            )}
          {loading ? (
            <p role="status">Verificando permissões…</p>
          ) : failed ? (
            <div role="alert">
              Não foi possível consultar seu acesso.{" "}
              <button className="text-button" onClick={() => void retry()}>
                Tentar de novo
              </button>
            </div>
          ) : restricted ? (
            <section className="panel office-guide">
              <h1>Seção restrita</h1>
              <p>
                Peça ao proprietário do escritório para liberar esta seção em
                Configurações → Equipe.
              </p>
              <NavLink to="/">Ver minhas seções</NavLink>
            </section>
          ) : pathname === "/" &&
            !manager &&
            ["leads", "clientes", "tarefas", "casos"].some((k) => !can(k)) ? (
            <section className="panel office-guide">
              <h1>Visão geral</h1>
              <p>
                {visibleItems.length === 1
                  ? "Aguarde o proprietário liberar as seções em Configurações → Equipe."
                  : "Escolha uma das seções liberadas pelo proprietário."}
              </p>
              {visibleItems.slice(1).map((x) => (
                <NavLink className="text-button" key={x.path} to={x.path}>
                  {x.label}
                </NavLink>
              ))}
            </section>
          ) : (
            <Outlet
              context={{
                canAnalyzeDocuments: can("documentos"),
                noticeOwner: can("intimacoes") ? user?.id : undefined,
              }}
              key={
                organization?.id +
                ":" +
                organization?.role +
                ":" +
                keys.join(",")
              }
            />
          )}
          <footer className="page-footer">
            <span>
              © {new Date().getFullYear()} NEKA. Tecnologia para a advocacia.
            </span>
            <span>
              <span className="online-dot" /> Dados segregados por escritório
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}
