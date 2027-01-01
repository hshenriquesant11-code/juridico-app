import { usePageGuide } from "./usePageGuide";
import { RecoveryGuide } from "./ContextHelp";
import { AskNia } from "./AskNia";
import { createPortal } from "react-dom";
import { roam } from "./roam";
import {
  createElement,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Link, useLocation } from "react-router-dom";
import { useSections } from "../../app/providers/useSections";
import { Icon } from "../../components/ui/Icon";
import { useTaskToday } from "../workspace/useTaskToday";
import { Brief } from "./Brief";
import {
  readPreferences,
  writePreferences,
  type Preferences,
  type Tour,
} from "./preferences";
import { News, NewsTeaser } from "./News";
import { useNews } from "./useNews";
import { currentRelease, type Release } from "./releases";
import "./nia.css";
import "./conversation.css";

type View =
  "welcome" | "day" | "week" | "help" | "guide" | "saved" | "settings" | "news";
const poses = {
  welcome: "01-boas-vindas",
  guide: "02-orientacao",
  draft: "03-anotacao",
  week: "04-concentracao",
  saved: "05-conclusao",
  help: "06-duvida",
  day: "07-lembrete",
  settings: "avatar",
} as const;

// Observe only the presence of the existing guide targets, never the field contents.
function observeSteps(update: () => void) {
  const root = document.getElementById("main-content");
  if (!root) return () => {};
  const observer = new MutationObserver(update);
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-nia"],
  });
  return () => observer.disconnect();
}
function currentStep() {
  for (const name of [
    "task-title",
    "new-task",
    "document-search",
    "document-list",
  ]) {
    if (document.querySelector(`#main-content [data-nia="${name}"]`))
      return name;
  }
  return "";
}
const inactive = () => () => {};
const steps: Record<string, string> = {
  "task-title":
    "Preencha o título, confira a data e selecione “Salvar tarefa”.",
  "new-task": "Selecione “Nova tarefa” para começar.",
  "document-search":
    "Use o campo de busca acima da lista para localizar um arquivo.",
  "document-list": "Consulte a seção “Arquivos do escritório” abaixo.",
};

export default function Nia({
  org,
  account,
}: {
  org: string;
  account: string;
}) {
  const { can, manager } = useSections();

  const { pathname, key: page } = useLocation();
  const today = useTaskToday();
  const key = `neka.nia:${account}:${org}`;
  const [prefs, setPrefs] = useState(() => readPreferences(key));
  const { target, answer, guideNow } = usePageGuide(
    can,
    manager,
    prefs.display !== "off",
  );
  const [open, setOpen] = useState(
    () =>
      prefs.display === "auto" &&
      prefs.seenOn !== today &&
      !window.matchMedia?.("(max-width: 860px)").matches,
  );
  const news = useNews(
    account,
    org,
    prefs.display === "auto" || (prefs.display === "quiet" && open),
  );
  const [selected, setSelected] = useState<Release>(currentRelease);
  const newsButton = useRef<HTMLButtonElement>(null);
  const showTeaser = news.visible && prefs.display === "auto";
  const [view, setView] = useState<View>("welcome");
  const [guides, setGuides] = useState(false);
  const [settings, setSettings] = useState(false);
  const [confirmedPage, setConfirmedPage] = useState<string | null>(null);
  const [sheetReady, setSheetReady] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const actor = useRef<HTMLElement>(null);
  const tasks = can("tarefas");
  const docs = can("documentos");
  const onTasks = tasks && pathname === "/tarefas";
  const guideHere =
    (prefs.tour === "tasks" && onTasks) ||
    (prefs.tour === "docs" && docs && pathname === "/documentos");
  const screen = settings
    ? "settings"
    : (view === "guide" && !guideHere) ||
        (view === "saved" && (!onTasks || confirmedPage !== page))
      ? "welcome"
      : view;
  const guiding = open && screen === "guide";
  const step = useSyncExternalStore(
    guiding ? observeSteps : inactive,
    guiding ? currentStep : () => "",
  );
  const pose =
    screen === "news" ? "saved" : step === "task-title" ? "draft" : screen;
  const still =
    prefs.reduced || prefs.display !== "auto" || screen === "settings";
  const pauseLabel = prefs.reduced
    ? "Retomar movimentos da NIA"
    : "Pausar movimentos da NIA";

  // Send a fixed illustration cue without any field contents.
  function reaction(detail: "day" | "draft" | "help" | "news" | "hello") {
    actor.current?.dispatchEvent(new CustomEvent("nia-cue", { detail }));
  }

  // Only replace the still after decoding the sheet. A failed request keeps the pose visible.
  useEffect(() => {
    if (still) return;
    const motion = window.matchMedia?.(
      "(prefers-reduced-motion: no-preference)",
    );
    if (!motion) return;
    let active = true;
    function prepare() {
      if (!motion?.matches) {
        setSheetReady(false);
        return;
      }
      const image = new Image();
      if (typeof image.decode !== "function") return;
      image.src = "/nia/movimentos.webp";
      image
        .decode()
        .then(() => {
          if (active && motion?.matches) setSheetReady(true);
        })
        .catch(() => {
          /* Keep the static version. */
        });
    }
    prepare();
    motion.addEventListener("change", prepare);
    return () => {
      active = false;
      motion.removeEventListener("change", prepare);
    };
  }, [still]);

  const roaming = !still && sheetReady;
  useEffect(() => {
    const walker = actor.current;
    if (!roaming || !walker) return;
    return roam(walker);
  }, [roaming]);
  useEffect(() => {
    if (!roaming) return;
    const character = actor.current;
    const action =
      pose === "welcome" ? "hello" : screen === "news" ? "news" : pose;
    character?.dispatchEvent(new CustomEvent("nia-cue", { detail: action }));
  }, [pose, screen, page, roaming]);

  useEffect(() => {
    if (!roaming || !guiding || !step) return;
    const target = document.querySelector(`#main-content [data-nia="${step}"]`);
    if (target)
      actor.current?.dispatchEvent(
        new CustomEvent("nia-guide", { detail: target }),
      );
  }, [roaming, guiding, step, page]);

  function chat() {
    setGuides(false);
    setOpen(true);
    setSettings(false);
    setView("help");
    requestAnimationFrame(() => {
      panel.current?.querySelector<HTMLInputElement>(".nia-ask input")?.focus();
      actor.current?.dispatchEvent(new CustomEvent("nia-call"));
    });
  }
  function visit() {
    if (!open) setOpen(true);
    requestAnimationFrame(() => {
      panel.current?.scrollIntoView?.({ block: "nearest" });
      close.current?.focus({ preventScroll: true });
      actor.current?.dispatchEvent(new CustomEvent("nia-call"));
    });
  }

  const companion =
    roaming &&
    createPortal(
      <button
        type="button"
        className="nia-companion"
        aria-label="Chamar a NIA"
        title="Arraste a NIA ou clique para conversar"
        aria-description="Mova com as setas ou arraste. Enter abre o painel e Esc pausa os movimentos."
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            remember({ reduced: true });
            requestAnimationFrame(() =>
              (trigger.current ?? close.current)?.focus({
                preventScroll: true,
              }),
            );
          }
        }}
        onClick={chat}
      >
        <script src="/marketing/nia-motion.js" async />
        {createElement("nia-walk", {
          ref: actor,
          "aria-hidden": "true",
          "data-scene": "hello",
          "data-free": "",
        })}
        <svg
          className="nia-stride"
          aria-hidden="true"
          viewBox="0 0 64 56"
          shapeRendering="crispEdges"
        >
          <ellipse cx="32" cy="52" rx="18" ry="1.5" fill="#6f42a5" />
          {[0, 1].map((i) => (
            <g
              key={i}
              data-leg={i}
              stroke="#350e49"
              strokeWidth="1.5"
              fill={i ? "#fcf1ff" : "#caaceb"}
            >
              <path d="M30 36 L30 47" strokeWidth="6" />
              <path
                d="M30 36 L30 47"
                stroke={i ? "#f3deff" : "#c9a9e6"}
                strokeWidth="3"
              />
              <path
                data-boot=""
                d="M27 45 H33 V46 H36 V47 H38 V50 H37 V51 H27 Z"
              />
            </g>
          ))}
          <svg width="64" height="38" viewBox="384 56 64 38" overflow="hidden">
            <image href="/nia/movimentos.webp" width="1088" height="392" />
          </svg>
        </svg>
      </button>,
      document.body,
    );

  function remember(patch: Partial<Preferences>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    writePreferences(key, next);
  }
  function showNews(id: Release) {
    setSelected(id);
    setView("news");
    void news.mark(id);
  }
  function collapse(display = prefs.display) {
    setGuides(false);
    remember({ display, introDone: true, seenOn: today });
    setOpen(false);
    setSettings(false);
    setView("welcome");
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function guide(tour: Tour) {
    remember({ tour, introDone: true });
    setView("guide");
  }
  useEffect(() => {
    if (!guiding || !onTasks) return;
    const confirm = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      if (
        event.detail?.organizationId === org &&
        event.detail?.userId === account
      ) {
        setConfirmedPage(page);
        const next = { ...prefs, tour: null };
        setPrefs(next);
        writePreferences(key, next);
        setView("saved");
      }
    };
    window.addEventListener("neka:task-created", confirm);
    return () => window.removeEventListener("neka:task-created", confirm);
  }, [account, org, guiding, onTasks, key, page, prefs]);

  if (prefs.display === "off")
    return pathname === "/configuracoes" || pathname === "/ajuda" ? (
      <button
        className="nia-reopen"
        type="button"
        onClick={() => {
          remember({ display: "auto" });
          setOpen(true);
        }}
      >
        Ativar NIA
      </button>
    ) : null;
  if (!open)
    return (
      <>
        {prefs.display === "auto" && (
          <RecoveryGuide target={target} answer={answer} />
        )}
        {companion}
        <button
          className="nia-reopen"
          data-animated={still ? undefined : ""}
          ref={trigger}
          type="button"
          aria-label="Abrir NIA"
          aria-description={showTeaser ? "Há novidades para você." : undefined}
          aria-expanded={false}
          onClick={visit}
        >
          {roaming ? (
            <span aria-hidden="true" className="nia-beacon">
              ✦
            </span>
          ) : (
            <img src="/nia/avatar.webp" width="64" height="56" alt="" />
          )}{" "}
          NIA {showTeaser && <span className="nia-new-label">Novo</span>}
          <Icon name="chevron" size={14} />
        </button>
      </>
    );

  const choices = (
    <>
      {tasks && (
        <Link to="/tarefas" onClick={() => guide("tasks")}>
          {prefs.tour === "tasks" ? "Retomar orientação" : "Criar uma tarefa"}
        </Link>
      )}
      {docs && (
        <Link to="/documentos" onClick={() => guide("docs")}>
          {prefs.tour === "docs" ? "Retomar busca" : "Localizar documento"}
        </Link>
      )}
    </>
  );

  const assistant = (
    <aside
      ref={panel}
      className="nia-panel"
      data-still={still ? "" : undefined}
      aria-label="Assistente NIA"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          collapse();
        }
      }}
    >
      {roaming ? (
        <div className="nia-figure nia-dock">
          <div className="nia-home" aria-hidden="true">
            <span className="nia-beacon">✦</span>
          </div>
          <button
            type="button"
            className="nia-call"
            title="Traga a NIA para perto ou arraste a personagem pela tela"
            onClick={() =>
              actor.current?.dispatchEvent(new CustomEvent("nia-call"))
            }
          >
            Chamar NIA
          </button>
        </div>
      ) : (
        <div className="nia-figure" aria-hidden="true" data-pose={pose}>
          <img src={`/nia/${poses[pose]}.webp`} width="64" height="56" alt="" />
        </div>
      )}
      <div className="nia-body">
        <div className="nia-tools">
          {prefs.display === "auto" &&
            (sheetReady || prefs.reduced) &&
            screen !== "settings" && (
              <button
                type="button"
                className="nia-pause"
                aria-label={pauseLabel}
                title={pauseLabel}
                onClick={() => remember({ reduced: !prefs.reduced })}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                  fill="currentColor"
                >
                  <path
                    d={
                      prefs.reduced
                        ? "M4 2 14 8 4 14Z"
                        : "M4 3h3v10H4zm5 0h3v10H9z"
                    }
                  />
                </svg>
              </button>
            )}
          <button
            type="button"
            aria-label="Preferências da NIA"
            title="Preferências da NIA"
            aria-pressed={screen === "settings"}
            onClick={() => setSettings(!settings)}
          >
            <Icon name="settings" />
          </button>
          <button
            type="button"
            ref={close}
            aria-label="Recolher NIA"
            title="Recolher NIA"
            aria-expanded={true}
            onClick={() => collapse()}
          >
            <Icon name="close" />
          </button>
        </div>
        {screen === "welcome" && (
          <>
            <h2>{prefs.introDone ? "Como posso ajudar?" : "Oi, sou a NIA!"}</h2>

            {guideNow && (
              <details className="nia-access" key={page}>
                <summary>{guideNow.question}</summary>
                <p>{guideNow.answer}</p>
              </details>
            )}
            <div className="nia-actions">
              <button
                type="button"
                onPointerEnter={() => reaction("help")}
                onFocus={() => reaction("help")}
                onClick={chat}
              >
                Conversar com a NIA
              </button>
              <button
                type="button"
                onPointerEnter={() => reaction("day")}
                onFocus={() => reaction("day")}
                onClick={() => setView("day")}
              >
                <Icon name="calendar" size={16} /> Resumo de hoje
              </button>
              {!guides &&
                prefs.tour &&
                (prefs.tour === "tasks" ? tasks : docs) && (
                  <Link
                    to={prefs.tour === "tasks" ? "/tarefas" : "/documentos"}
                    onClick={() => guide(prefs.tour)}
                  >
                    Retomar orientação
                  </Link>
                )}
              <button
                type="button"
                onPointerEnter={() => reaction("help")}
                onFocus={() => reaction("help")}
                onClick={() => {
                  setGuides(!guides);
                }}
                aria-expanded={guides}
              >
                <Icon name="help" size={16} /> Ajuda
              </button>
              <button
                type="button"
                ref={newsButton}
                onPointerEnter={() => reaction("news")}
                onFocus={() => reaction("news")}
                onClick={() => showNews(currentRelease)}
              >
                <Icon name="bell" size={15} /> Novidades
              </button>
            </div>
            {guides && (
              <>
                <p>
                  Escolha uma orientação ou converse com a NIA sobre uma seção
                  do escritório.
                </p>
                <div className="nia-actions">
                  {choices}
                  <button type="button" onClick={() => setGuides(false)}>
                    Voltar
                  </button>
                </div>
              </>
            )}
            {showTeaser && (
              <NewsTeaser
                open={() => showNews(currentRelease)}
                defer={() => {
                  news.defer();
                  newsButton.current?.focus({ preventScroll: true });
                }}
              />
            )}
          </>
        )}
        {screen === "news" && (
          <News
            news={news}
            selected={selected}
            select={showNews}
            guides={choices}
            summary={() => setView("day")}
            back={() => {
              setView("welcome");
              requestAnimationFrame(() =>
                newsButton.current?.focus({ preventScroll: true }),
              );
            }}
          />
        )}
        {(screen === "day" || screen === "week") && (
          <>
            <Brief org={org} today={today} week={screen === "week"} />
            <div className="nia-actions">
              <button
                type="button"
                onClick={() => setView(screen === "day" ? "week" : "day")}
              >
                {screen === "day" ? "Ver semana" : "Ver hoje"}
              </button>
              <button type="button" onClick={() => setView("welcome")}>
                Voltar
              </button>
            </div>
          </>
        )}
        {screen === "help" && (
          <>
            <h2>Conversa com a NIA</h2>
            <p>
              Escritório · Resumo e ajuda com a NEKA. A conversa termina ao sair
              deste painel.
            </p>
            <AskNia
              guideNow={guideNow}
              key={key}
              org={org}
              can={can}
              summary={(week) => <Brief org={org} today={today} week={week} />}
              documents={
                <div className="nia-actions">
                  <Link
                    to="/documentos#nia-documentos"
                    onClick={() => {
                      collapse();
                      requestAnimationFrame(() =>
                        document.getElementById("nia-documentos")?.focus(),
                      );
                    }}
                  >
                    Abrir NIA Documentos
                  </Link>
                </div>
              }
            />
            <div className="nia-actions">
              {choices}
              <button type="button" onClick={() => setView("welcome")}>
                Voltar
              </button>
            </div>
          </>
        )}
        {screen === "guide" && (
          <>
            <h2>{onTasks ? "Criar uma tarefa" : "Localizar documento"}</h2>
            <p aria-live="polite">
              {steps[step] ??
                "Aguarde a seção carregar para seguir a orientação."}
            </p>
            <div className="nia-actions">
              <button type="button" onClick={() => collapse()}>
                Continuar depois
              </button>
              <button
                type="button"
                onClick={() => {
                  remember({ tour: null });
                  setView("welcome");
                }}
              >
                Encerrar orientação
              </button>
            </div>
          </>
        )}
        {screen === "saved" && (
          <>
            <h2 role="status">Tarefa salva!</h2>
            <p>Você pode conferir os detalhes na lista de tarefas.</p>
            <div className="nia-actions">
              <button
                type="button"
                onClick={() => {
                  remember({ tour: null });
                  setView("day");
                }}
              >
                Ver resumo
              </button>
              <button
                type="button"
                onClick={() => {
                  remember({ tour: null, seenOn: today });
                  setView("welcome");
                }}
              >
                Concluir
              </button>
            </div>
          </>
        )}
        {screen === "settings" && (
          <>
            <h2>Preferências da NIA</h2>
            <div className="nia-options">
              <label>
                <input
                  type="checkbox"
                  checked={prefs.reduced}
                  onChange={(e) => remember({ reduced: e.target.checked })}
                />
                Pausar animações
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={prefs.display === "quiet"}
                  onChange={(e) =>
                    e.target.checked
                      ? collapse("quiet")
                      : remember({ display: "auto" })
                  }
                />
                Modo concentração
              </label>
            </div>
            <p>Se desativar a NIA, você pode reativá-la em Configurações.</p>
            <div className="nia-actions">
              <button type="button" onClick={() => setSettings(false)}>
                Voltar
              </button>
              <button type="button" onClick={() => collapse("off")}>
                Desativar NIA
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
  return (
    <>
      {prefs.display === "auto" && (
        <RecoveryGuide target={target} answer={answer} />
      )}
      {companion}
      {assistant}
    </>
  );
}
