import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { getPageTitle, navItems } from "../../app/navigation";
import { useAuth } from "../../app/providers/useAuth";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { Icon } from "../ui/Icon";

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
      .slice(0, 2)
      .map((part) => part[0]?.toLocaleUpperCase("pt-BR") ?? "")
      .join("") || "NE"
  );
}

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { organization, organizations, profileName, selectOrganization } =
    useOrganization();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const displayName = profileName || user?.email || "Usuário";
  const organizationName = organization?.name || "Seu escritório";
  const organizationRole = organization
    ? (organizationRoleLabels[organization.role] ?? "Membro")
    : "Espaço do escritório";

  useEffect(() => {
    if (!menuOpen && !workspaceMenuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        setWorkspaceMenuOpen(false);
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen, workspaceMenuOpen]);

  const closeMenu = () => setMenuOpen(false);

  const handleWorkspaceSelection = (organizationId: string) => {
    selectOrganization(organizationId);
    setWorkspaceMenuOpen(false);
    closeMenu();
  };

  const visibleItems = navItems.filter(
    (item) =>
      item.path !== "/financeiro" ||
      ["admin", "owner"].includes(organization?.role ?? ""),
  );
  const handleQuickSearch = (value: string) => {
    const query = value.trim().toLocaleLowerCase("pt-BR");
    if (!query) return;
    if ("novo lead".includes(query) || query.includes("novo cadastro")) {
      setSearchOpen(false);
      navigate("/leads/novo");
      return;
    }
    const match = visibleItems.find((item) =>
      item.label.toLocaleLowerCase("pt-BR").includes(query),
    );
    setSearchOpen(false);
    if (match) navigate(match.path);
    else navigate("/ajuda");
  };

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
    <div className="app-shell">
      {menuOpen && (
        <button
          className="mobile-scrim"
          aria-label="Fechar menu"
          onClick={closeMenu}
        />
      )}
      <aside
        id="sidebar"
        className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}
      >
        <div className="brand-row" aria-label="NEKA">
          <div className="brand-mark" aria-hidden="true">
            <span>N</span>
          </div>
          <span className="brand-name">
            neka<span className="brand-period">.</span>
          </span>
          <button
            className="mobile-close icon-button"
            aria-label="Fechar menu"
            onClick={closeMenu}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="workspace-selector">
          {organizations.length > 1 ? (
            <>
              <button
                className="workspace-switch workspace-switch-button"
                type="button"
                aria-label="Selecionar escritório"
                aria-expanded={workspaceMenuOpen}
                aria-controls="workspace-options"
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

        <div className="side-label">MENU PRINCIPAL</div>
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
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="side-spacer" />
        <div className="help-card">
          <div className="help-spark">✳</div>
          <strong>Precisa de ajuda?</strong>
          <p>Consulte orientações sobre os recursos e seus limites.</p>
          <button
            onClick={() => {
              closeMenu();
              navigate("/ajuda");
            }}
          >
            Acessar suporte <Icon name="arrow" size={14} />
          </button>
        </div>
        <NavLink
          to="/configuracoes"
          className={({ isActive }) =>
            `nav-item settings-link ${isActive ? "nav-item-active" : ""}`
          }
          onClick={closeMenu}
        >
          <Icon name="settings" size={19} />
          <span>Configurações</span>
        </NavLink>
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

      <main className="main-area">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            aria-label="Abrir menu"
            aria-expanded={menuOpen}
            aria-controls="sidebar"
            onClick={() => setMenuOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <div className="breadcrumb">
            <span>{organizationName}</span>
            <Icon name="chevron" size={14} />
            <strong>{getPageTitle(pathname)}</strong>
          </div>
          <div className="top-actions">
            {searchOpen && (
              <input
                className="quick-search"
                autoFocus
                placeholder="Buscar módulo..."
                aria-label="Buscar"
                onKeyDown={(event) => {
                  if (event.key === "Escape") setSearchOpen(false);
                  if (event.key === "Enter")
                    handleQuickSearch(event.currentTarget.value);
                }}
              />
            )}
            <button
              className="icon-button search-button"
              aria-label="Buscar"
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen(!searchOpen)}
            >
              <Icon name="search" />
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

        <div className="page-content">
          <Outlet />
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
