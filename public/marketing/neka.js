// A demonstração roda apenas nesta página, sem contas ou dados do escritório.
const menu = document.querySelector("#menu");
const toggle = document.querySelector("#toggle");
toggle.hidden = false;
function openMenu(open) {
  menu.classList.toggle("expanded", open);
  toggle.setAttribute("aria-expanded", String(open));
  if (open) menu.querySelector("a").focus({ preventScroll: true });
}
toggle.addEventListener("click", () =>
  openMenu(!menu.classList.contains("expanded")),
);
document.addEventListener("click", (e) => {
  if (!toggle.contains(e.target)) openMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.classList.contains("expanded")) {
    openMenu(false);
    toggle.focus();
  }
});
document.querySelector("header").addEventListener("focusout", (e) => {
  if (!e.currentTarget.contains(e.relatedTarget)) openMenu(false);
});

// Uma linha de leitura a um quarto da tela indica a seção atual.
// O observador só reage à entrada e à saída de cada seção.
function followSections() {
  if (!window.IntersectionObserver) return;
  const links = new Map(
    Array.from(menu.querySelectorAll('a[href^="#"]'), (link) => [
      document.querySelector(link.hash),
      link,
    ]),
  );
  let observer;
  function watch() {
    observer?.disconnect();
    const top = Math.floor(innerHeight / 4);
    const bottom = innerHeight - top - 1;
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const link = links.get(entry.target);
          if (entry.isIntersecting)
            link.setAttribute("aria-current", "location");
          else link.removeAttribute("aria-current");
        }
      },
      { rootMargin: `-${top}px 0px -${bottom}px 0px` },
    );
    for (const section of links.keys()) observer.observe(section);
  }
  watch();
  window.addEventListener("resize", watch);
}
followSections();

// A semana usa a data local do visitante. As tarefas são sempre fictícias.
const now = new Date();
function displayDate(options) {
  const value = now.toLocaleDateString("pt-BR", options);
  return value[0].toUpperCase() + value.slice(1);
}
document.querySelector(".greeting time").textContent = displayDate({
  weekday: "long",
  day: "numeric",
  month: "long",
});
document.querySelector(".greeting h2").textContent =
  (now.getHours() < 12
    ? "Bom dia"
    : now.getHours() < 18
      ? "Boa tarde"
      : "Boa noite") + ", Ana!";
document.querySelector(".calendar h3 span").textContent = displayDate({
  month: "long",
});
document.querySelectorAll(".calendar > div span").forEach((day, i) => {
  const date = new Date(now);
  date.setDate(now.getDate() - now.getDay() + i);
  day.classList.toggle("today", i === now.getDay());
  day.querySelector("b").textContent = date.getDate();
});

const notice = document.querySelector("#mockNotice");
const readDemo = document.querySelector("#readDemo");
const checkDemo = document.querySelector("#checkDemo");
const result = document.querySelector("#demoResult");
const promptText = result.textContent;
const dot = document.querySelector(".demo-dot");
function updateSample() {
  readDemo.textContent = readDemo.disabled
    ? "Aviso lido"
    : "Marcar aviso como lido";
  checkDemo.textContent = checkDemo.disabled
    ? "Conferida"
    : "Marcar como conferida";
  notice.querySelector("[data-shared]").textContent = checkDemo.disabled
    ? "Conferida pela equipe"
    : "Pendente na equipe";
  dot.hidden = checkDemo.disabled;
  document.querySelector("[data-nia-notices]").textContent = checkDemo.disabled
    ? "0"
    : "1";
  result.textContent = readDemo.disabled
    ? checkDemo.disabled
      ? "Tudo conferido. O aviso foi lido e a equipe não tem mais essa pendência."
      : "Você leu o aviso. A equipe ainda precisa conferir a publicação na fonte oficial."
    : checkDemo.disabled
      ? "A equipe concluiu a conferência. Seu aviso pessoal continua por ler."
      : promptText;
}
for (const btn of [readDemo, checkDemo])
  btn.addEventListener("click", () => {
    btn.disabled = true;
    updateSample();
  });
const examples = {
  intimacoes: [
    "Experimente a diferença entre ler um aviso e concluir a conferência do escritório.",
    [],
  ],
  leads: [
    "Veja alguns contatos do escritório e a etapa de cada conversa.",
    [
      ["Marina Dias", "Qualificado"],
      ["João Fernandes", "Em contato"],
      ["Luiza Campos", "Novo"],
    ],
  ],
  clientes: [
    "Consulte a carteira de clientes do escritório. Estes são alguns exemplos.",
    [
      ["André Pires", "Belém, PA"],
      ["Camila Costa", "Manaus, AM"],
      ["Rafael Borges", "Recife, PE"],
    ],
  ],
  casos: [
    "Acompanhe a área e a etapa de cada caso. Veja três exemplos.",
    [
      ["Revisão de benefício", "Previdenciário · Análise documental"],
      ["Contrato de locação", "Imobiliário · Triagem"],
      ["Inventário", "Família e Sucessões · Judicial"],
    ],
  ],
  documentos: [
    "Cada arquivo fica ligado a um cliente. Aqui você vê uma lista fictícia, sem arquivos para baixar.",
    [
      ["Contrato de locação.pdf", "André Pires"],
      ["Procuração.pdf", "Camila Costa"],
      ["Comprovante de residência.png", "Rafael Borges"],
    ],
  ],
  agenda: [
    "Veja as tarefas em aberto de hoje e amanhã, incluindo as que você simulou nesta página.",
    [],
  ],
  equipe: [
    "Veja quem faz parte deste escritório fictício e a função de cada pessoa.",
    [
      ["Ana Lima", "Proprietária"],
      ["Lucas Alves", "Advogado"],
      ["Beatriz Silva", "Assistente"],
    ],
  ],
  financeiro: [
    "Proprietários e administradores acompanham os lançamentos do mês.",
    [
      ["Honorários de consultoria", "R$ 1.200,00 · Recebido"],
      ["Honorários contratuais", "R$ 850,00 · A receber"],
      ["Aluguel da sala", "R$ 700,00 · Pago"],
    ],
  ],
  tarefas: [
    "Marque as tarefas concluídas e volte à visão geral para conferir a contagem.",
    [],
  ],
};
const demo = document.querySelector(".demo");
const summary = document.querySelector("#resumo");
const detail = document.querySelector("#detail");
const heading = detail.querySelector("h2");
const list = detail.querySelector(".records");
const items = document.querySelector(".todos");
const buttons = Array.from(demo.querySelectorAll(".modules button"));
function updateCounts() {
  const checks = Array.from(items.querySelectorAll("input"));
  const remaining = checks.filter((check) => !check.checked);
  document.querySelector("[data-count]").textContent = String(
    remaining.length,
  ).padStart(2, "0");
  const dueToday = (check) => check.closest("[data-due='today']");
  const today = remaining.filter(dueToday).length;
  const message = [
    "Tudo concluído por hoje",
    "1 tarefa para hoje",
    "2 tarefas para hoje",
  ][today];
  document.querySelector("[data-today]").textContent = message;
  document.querySelector("[data-nia-greeting]").textContent = today
    ? "Você tem " + message + "."
    : message + "!";
  document.querySelector("[data-nia-today]").textContent = today;
  // Só há tarefas de hoje e amanhã. No domingo, amanhã já é outra semana.
  const week = now.getDay() === 0 ? checks.filter(dueToday) : checks;
  const done = week.filter((check) => check.checked).length;
  document.querySelector("[data-nia-pending]").textContent = week.length - done;
  document.querySelector("[data-nia-done]").textContent = done;
  document.querySelector("[data-nia-next]").textContent =
    remaining.length - today;
}
updateCounts();
items.addEventListener("change", updateCounts);
function showView(id) {
  const active = buttons.find((button) => button.dataset.open === id);
  if (!active) return;
  buttons.forEach((button) =>
    button.setAttribute("aria-pressed", String(button === active)),
  );
  const title = active.textContent.trim();
  document.querySelector("#current").textContent = title;
  const home = id === "resumo";
  notice.hidden = id !== "intimacoes";
  list.hidden = !notice.hidden;
  detail.hidden = home;
  summary.hidden = !home;
  document.querySelector(".list").append(items);
  list.replaceChildren();
  if (!home) {
    const [description, examplesForView] = examples[id];
    const rows =
      id === "agenda"
        ? Array.from(items.querySelectorAll("label"))
            .filter((row) => !row.querySelector("input").checked)
            .map((row) => [
              row.querySelector("span").textContent,
              row.querySelector("small").textContent,
            ])
        : examplesForView;
    heading.textContent = title;
    detail.querySelector("p").textContent =
      id === "agenda" && !rows.length
        ? "Todas as tarefas foram concluídas."
        : description;
    if (id === "agenda") list.hidden = !rows.length;
    if (id === "tarefas") list.append(items);
    for (const [title, context] of rows) {
      const row = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = title;
      const info = document.createElement("span");
      info.textContent = context;
      row.append(name, info);
      list.append(row);
    }
  }
  if (
    !demo.contains(document.activeElement) ||
    document.activeElement.closest("[hidden]")
  )
    active.focus({ preventScroll: true });
  const modules = active.parentElement;
  modules.scrollLeft =
    active.offsetLeft -
    buttons[0].offsetLeft -
    (modules.clientWidth - active.clientWidth) / 2;
  const top = demo.getBoundingClientRect().top;
  if (
    top < document.querySelector("header").getBoundingClientRect().bottom ||
    top > innerHeight * 0.34
  )
    demo.scrollIntoView({ block: "start" });
}
demo.addEventListener("click", (event) => {
  const item = event.target.closest("button[data-open]");
  if (item) showView(item.dataset.open);
});
document.querySelector("#reset").addEventListener("click", () => {
  niaTask.remove();
  receiptTask.remove();
  openSheet(0);
  document.querySelector(".comparison details").open = false;
  items.querySelectorAll("input").forEach((check) => (check.checked = false));
  showNia("day");
  readDemo.disabled = checkDemo.disabled = false;
  updateSample();
  updateCounts();
  showView("resumo");
});

document.querySelector("#tryNotice").addEventListener("click", (event) => {
  event.preventDefault();
  readDemo.disabled = checkDemo.disabled = false;
  updateSample();
  showView("intimacoes");
});

// Os exemplos da NIA usam apenas o estado da demonstração acima.
const niaFigure = document.querySelector("#niaResult .nia-figure");
const niaChoices = document.querySelectorAll("[data-nia-demo]");
const niaPanels = document.querySelectorAll("[data-nia-panel]");
const niaPoses = {
  day: "07-lembrete",
  week: "04-concentracao",
  guide: "02-orientacao",
  draft: "03-anotacao",
  saved: "05-conclusao",
};
const niaTask = items.lastElementChild.cloneNode(true);
niaTask.querySelector("span").textContent =
  document.querySelector("#niaTaskTitle").textContent;
const niaSave = document.querySelector("#niaSave");
const taskIntro = document.querySelector('[data-nia-panel="task"] .nia-intro');
const draftMessage = taskIntro.querySelector("p").textContent;
function showNia(view) {
  const saved = niaTask.isConnected;
  const pose = {
    day: "day",
    compare: "week",
    week: "week",
    documents: "guide",
    task: saved ? "saved" : "draft",
  }[view];
  for (const button of niaChoices)
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.niaDemo === view),
    );
  for (const panel of niaPanels) panel.hidden = panel.dataset.niaPanel !== view;
  taskIntro.querySelector("h3").textContent = saved
    ? "Tarefa salva!"
    : "Criar uma tarefa";
  taskIntro.querySelector("p").textContent = saved
    ? "O retorno já aparece na lista de tarefas desta demonstração."
    : draftMessage;
  niaSave.textContent = saved ? "Ver tarefas" : "Salvar tarefa";
  niaFigure.dataset.pose = pose;
  niaFigure.querySelector("img").src = "/nia/" + niaPoses[pose] + ".webp";
  for (const animation of niaFigure.getAnimations?.({ subtree: true }) ?? [])
    animation.currentTime = 0;
}
for (const button of niaChoices)
  button.addEventListener("click", () => showNia(button.dataset.niaDemo));
document.querySelector(".nia-choices").hidden = false;
for (const link of document.querySelectorAll("[data-compare]")) {
  link.addEventListener("click", () => {
    showNia("compare");
    document.querySelector(".comparison details").open = true;
  });
}
niaSave.addEventListener("click", () => {
  if (niaTask.isConnected) return showView("tarefas");
  niaTask.querySelector("input").checked = false;
  items.append(niaTask);
  updateCounts();
  showNia("task");
});

// O exemplo só acrescenta uma tarefa à demonstração local, depois da confirmação.
// A mesma tarefa pode ser aberta outra vez, sem duplicar a pendência do dia.
const sheets = [...document.querySelectorAll("[data-sheet]")];
const rewind = document.querySelector("#rewind");
const turn = document.querySelector("#turn");
const receiptTask = items.lastElementChild.cloneNode(true);
receiptTask.querySelector("span").textContent = "Conferir comprovante de abril";
let sheetIndex = 0;
function openSheet(index) {
  sheetIndex = index;
  sheets.forEach((page, i) => (page.hidden = i !== index));
  rewind.disabled = index === 0;
  turn.querySelector("span").textContent = [
    "Ler a defesa",
    "Abrir o recibo",
    "Comparar trechos",
    receiptTask.isConnected ? "Ver tarefa" : "Simular tarefa",
  ][index];
}
rewind.addEventListener("click", () => {
  openSheet(sheetIndex - 1);
  if (rewind.disabled) turn.focus({ preventScroll: true });
});
turn.addEventListener("click", () => {
  if (sheetIndex < sheets.length - 1) {
    openSheet(sheetIndex + 1);
    return;
  }
  if (!receiptTask.isConnected) {
    receiptTask.querySelector("input").checked = false;
    items.append(receiptTask);
    updateCounts();
    openSheet(sheetIndex);
  }
  showView("tarefas");
  receiptTask.querySelector("input").focus({ preventScroll: true });
  receiptTask.scrollIntoView?.({ block: "center" });
});
document.querySelector(".file-actions").hidden = false;

// Carrega a folha de 17 quadros quando a personagem entra na tela.
// A pose estática continua visível se a imagem não puder ser decodificada.
function prepareNiaMotion() {
  const motion = window.matchMedia?.("(prefers-reduced-motion: no-preference)");
  if (!motion || !window.IntersectionObserver) return;
  let sheet;
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting || !motion.matches) continue;
      observer.unobserve(entry.target);
      if (!sheet) {
        const image = new Image();
        image.src = "/nia/movimentos.webp";
        sheet = image.decode();
      }
      sheet
        .then(() => entry.target.classList.add("nia-motion"))
        .catch(() => {});
    }
  });
  function sync() {
    observer.disconnect();
    if (motion.matches)
      document
        .querySelectorAll(".nia-figure")
        .forEach((el) => observer.observe(el));
  }
  sync();
  motion.addEventListener("change", sync);
}
prepareNiaMotion();

// Count each stage once per visible page load. No cookies, storage or free-form URLs.
// Only publishable browser keys. A preview must never write to production.
function campaign(search, referrer) {
  const params = new URLSearchParams(search);
  const source = params.get("utm_source")?.trim().toLowerCase();
  const placement = params.get("utm_content")?.trim().toLowerCase();
  if (source === "instagram" || source === "ig") {
    if (["bio", "stories", "direct"].includes(placement))
      return "instagram_" + placement;
    return "instagram";
  }
  if (["whatsapp", "facebook", "google"].includes(source)) return source;
  if (source) return "outros";
  if (!referrer) return "direto";
  try {
    const host = new URL(referrer).hostname;
    if (/(^|\.)instagram\.com$/i.test(host)) return "instagram";
    if (/(^|\.)(whatsapp\.com|wa\.me)$/i.test(host)) return "whatsapp";
    if (/(^|\.)facebook\.com$/i.test(host)) return "facebook";
    if (/(^|\.)google\.com(\.br)?$/i.test(host)) return "google";
  } catch {
    return "outros";
  }
  return "outros";
}

function measureSite() {
  const production =
    location.origin === "https://nekajuridico.com.br" &&
    location.pathname === "/";
  const preview =
    location.origin === "https://neka-staging.pages.dev" &&
    /^\/conheca(?:\.html)?$/.test(location.pathname);
  if (
    (!production && !preview) ||
    navigator.globalPrivacyControl ||
    navigator.doNotTrack === "1" ||
    !window.crypto?.randomUUID
  )
    return;
  const endpoint = production
    ? "https://hseympfpcqcygdygiafj.supabase.co"
    : "https://ypmyhdozqneuchtvhygm.supabase.co";
  const apikey = production
    ? "sb_publishable_3fDEcUFbP_hLc-i-TKYmcQ_w3j8N0-T"
    : "sb_publishable_ImGLwIvFAPev8lDcW8YyGw_BAUCHc6w";
  const source = campaign(location.search, document.referrer);
  const visit = crypto.randomUUID();
  const sent = new Set();
  function record(step) {
    if (sent.has(step)) return;
    sent.add(step);
    void fetch(endpoint + "/rest/v1/rpc/record_site_event", {
      method: "POST",
      mode: "cors",
      credentials: "omit",
      keepalive: true,
      referrerPolicy: "strict-origin",
      headers: { apikey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_visit: visit, p_source: source, p_step: step }),
    })
      .then((response) => {
        if (!response.ok) sent.delete(step);
      })
      .catch(() => sent.delete(step));
  }
  function visible() {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", visible);
    record("visit");
  }
  document.addEventListener("visibilitychange", visible);
  visible();
  for (const link of document.querySelectorAll("a[href]")) {
    const to = new URL(link.href);
    if (
      to.pathname !== "/cadastro" ||
      to.origin !==
        (production ? "https://app.nekajuridico.com.br" : location.origin)
    )
      continue;
    // Fragment stays out of HTTP requests. It never grants account access.
    to.hash = "neka_visit=" + visit;
    link.href = to.href;
    link.addEventListener("click", () => record("signup_click"));
    link.addEventListener("auxclick", (event) => {
      if (event.button === 1) record("signup_click");
    });
  }
  document.addEventListener(
    "click",
    (event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(
          ".file-actions button, .demo button, .demo input, .nia-link, #nia button, #tryNotice, [data-compare]",
        )
      )
        record("demo");
    },
    true,
  );
}
try {
  measureSite();
} catch {
  // Analytics is optional. Navigation and the demonstration stay available.
}
