import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { NavItem } from "../../app/navigation";
import { Icon } from "../ui/Icon";

const shortcuts: (NavItem & { keywords?: string })[] = [
  {
    label: "Novo lead",
    path: "/leads/novo",
    icon: "plus",
    keywords: "novo cadastro",
  },
  { label: "Configurações", path: "/configuracoes", icon: "settings" },
  {
    label: "Central de ajuda",
    path: "/ajuda",
    icon: "help",
    keywords: "suporte",
  },
];

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

export function QuickNavigation({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const words = normalize(query).trim().split(/\s+/);
  const matches = [...items, ...shortcuts].filter((item) => {
    if (item.path === "/leads/novo" && !items.some((x) => x.path === "/leads"))
      return false;
    const name = normalize(
      `${item.label} ${"keywords" in item ? (item.keywords ?? "") : ""}`,
    );
    return words.every((word) => name.includes(word));
  });

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (container.current?.closest("[inert]")) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
        container.current?.querySelector("input")?.focus();
      }
    }
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);

  function close() {
    setOpen(false);
    setQuery("");
  }

  return (
    <div
      className="quick-nav"
      ref={container}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (!open || event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const fields = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              ".quick-nav-field input, .quick-nav-list a",
            ),
          );
          const index = fields.indexOf(event.target as HTMLElement);
          if (index < 0 || fields.length < 2) return;
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          fields[(index + step + fields.length) % fields.length].focus();
          return;
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        className="quick-nav-trigger"
        type="button"
        aria-label="Buscar"
        aria-keyshortcuts="Control+k Meta+k"
        aria-expanded={open}
        aria-controls={open ? "quick-nav-results" : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon name="search" size={17} />
        <span>Buscar módulo</span>
        <kbd>Ctrl K</kbd>
      </button>
      {open && (
        <form
          className="quick-nav-popover"
          id="quick-nav-results"
          role="search"
          aria-label="Navegação rápida"
          onSubmit={(event) => {
            event.preventDefault();
            if (!matches[0]) return;
            close();
            trigger.current?.focus();
            navigate(matches[0].path);
          }}
        >
          <label className="quick-nav-field">
            <Icon name="search" size={18} />
            <input
              autoFocus
              aria-label="Buscar"
              placeholder="Clientes, tarefas ou novo lead"
              aria-describedby="quick-nav-guide"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <p className="quick-nav-guide" id="quick-nav-guide">
            Use ↑ e ↓ para navegar, Enter para abrir e Esc para sair.
          </p>
          {matches.length > 0 ? (
            <ul className="quick-nav-list">
              {matches.map((item) => (
                <li key={item.path}>
                  <Link
                    to={item.path}
                    onClick={() => {
                      close();
                      trigger.current?.focus();
                    }}
                  >
                    <Icon name={item.icon} size={18} />
                    <span>{item.label}</span>
                    <Icon name="chevron" size={15} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="quick-nav-empty" role="status">
              Nenhum módulo encontrado.
            </p>
          )}
        </form>
      )}
    </div>
  );
}
