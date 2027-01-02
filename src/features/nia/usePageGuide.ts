import { useSyncExternalStore, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { contextGuides } from "./contextGuide";
const filters: Record<string, string[]> = {
  "/casos": ["vinculo"],
  "/leads": ["origemCliente"],
  "/tarefas": ["doCaso", "doCliente"],
  "/documentos": ["filtrar"],
};
export function usePageGuide(
  can: (s: string) => boolean,
  manager: boolean,
  enabled = true,
) {
  const { pathname, search } = useLocation();
  const path = pathname.replace(/\/+$/, "") || "/";
  const { target, marker, founder } = useSyncExternalStore(
    enabled ? observe : inactive,
    useMemo(() => (enabled ? makeReader() : empty), [enabled]),
    empty,
  );
  const answer = target ? recovery[marker || path] : undefined;
  const guide = pickGuide(path, search, can, manager, founder);
  return {
    target,
    answer,
    guideNow:
      guide && answer
        ? { question: "O que faço com este aviso?", answer }
        : guide,
  };
}
function pickGuide(
  path: string,
  search: string,
  can: (key: string) => boolean,
  manager: boolean,
  founder: boolean,
) {
  const params = new URLSearchParams(search);
  const section = path.split("/")[1];
  if (
    section &&
    section !== "configuracoes" &&
    section !== "ajuda" &&
    !can(section)
  )
    return undefined;

  if (path === "/configuracoes") {
    if (params.get("aba") === "seguranca")
      return contextGuides["/configuracoes?aba=seguranca"];
    if (!manager)
      return {
        question: "Como peço acesso a uma seção?",
        answer:
          "Informe ao proprietário do escritório qual seção precisa usar. Ele pode revisar suas permissões na gestão da equipe.",
      };
    const tab = params.get("aba");
    if (tab === "assinatura" || (tab === "conversoes" && founder))
      return contextGuides[path + "?aba=" + tab];
  }
  if (path === "/leads" && !can("clientes"))
    return {
      question: "Como encontro um lead?",
      answer:
        "Use a busca na lista de leads. Se precisar converter um contato, peça acesso a Clientes ao proprietário.",
    };
  if (path === "/" && !can("tarefas"))
    return {
      question: "Onde encontro minhas ferramentas?",
      answer:
        "Abra o menu do escritório para ver as áreas liberadas. Se faltar uma seção, peça acesso ao proprietário.",
    };
  const filter = filters[path]?.find(
    (f) => params.get(f) && (path !== "/casos" || can("clientes")),
  );
  return contextGuides[filter ? path + "?" + filter : path];
}

const recovery: Record<string, string> = {
  cases:
    "Abra os casos vinculados para conferir o histórico. Arquivar um caso mantém o vínculo. Para tirar o cliente da rotina sem perder dados, escolha “Manter inativo”.",
  tasks:
    "Confira as tarefas e quem é responsável por elas. Concluir uma tarefa mantém o vínculo com o cadastro.",
  documents:
    "Confira os documentos relacionados antes de decidir. Preserve os arquivos e mantenha o cadastro se precisar do histórico.",
  leads:
    "O contato original faz parte do histórico do cliente. Mantenha a ficha inativa para preservar essa origem.",
  other:
    "Preserve o histórico. Se precisar excluir a ficha, peça ao administrador para conferir os vínculos antes.",
  load: "Confirme se está no escritório certo e se a conexão voltou. Tente carregar a lista novamente antes de criar um registro.",
  team: "Confira a conta e o escritório selecionados. Antes de reenviar um convite, verifique se ele já aparece como pendente.",
  billing:
    "Confira a situação da assinatura e o comprovante antes de tentar pagar de novo. Se houver dúvida, fale com o suporte.",
  pdf: "Confira se o PDF abre no dispositivo e se tem texto selecionável. Enquanto isso, consulte o original para conferir as informações.",
  "/": "Confira a agenda e os registros na seção de origem antes de repetir uma ação no painel.",
  "/clientes":
    "Busque pelo nome ou telefone e confira as fichas inativas antes de cadastrar a pessoa de novo.",
  "/casos":
    "Confira a referência do caso e o cliente vinculado. Se a etapa não foi confirmada, consulte a lista antes de tentar novamente.",
  "/tarefas":
    "Confira a agenda e o filtro de datas para evitar tarefas duplicadas. Se o compromisso for urgente, mantenha um lembrete separado até confirmar.",
  "/leads":
    "Procure o contato pelo telefone e confira a etapa atual antes de repetir a conversão.",
  "/leads/novo":
    "Confira o nome, o contato e os campos sinalizados. Se já tentou salvar, procure o lead na lista antes de repetir.",
  "/documentos":
    "Confira o cliente, o caso e o filtro da lista. Procure o nome do arquivo antes de reenviar.",
  "/financeiro":
    "Confira o período e procure o lançamento pelo valor e pela descrição. Evite repetir o registro até confirmar o saldo.",
  "/intimacoes":
    "Consulte a publicação no canal oficial do tribunal. Se precisar agir hoje, confira o prazo por conta própria, mesmo que a consulta da NEKA esteja indisponível.",
  "/configuracoes":
    "Confirme o escritório selecionado e consulte o proprietário sobre suas permissões.",
};
function founderVisible() {
  return !!document.querySelector(
    '#main-content [href="/configuracoes?aba=conversoes"]',
  );
}
function slot() {
  const root = document.getElementById("main-content");
  if (!root) return null;
  return (
    root.querySelector<HTMLElement>(".removal-notice [data-nia-recovery]") ??
    Array.from(root.querySelectorAll<HTMLElement>("[data-nia-recovery]")).find(
      (n) => !n.closest("details:not([open]),[hidden]"),
    ) ??
    null
  );
}
const initial = {
  target: null as HTMLElement | null,
  marker: "",
  founder: false,
};
const empty = () => initial;
const inactive = () => () => {};
function makeReader() {
  let last = initial;
  return () => {
    const target = slot(),
      marker = target?.dataset.niaRecovery || "",
      founder = founderVisible();
    if (
      last.target !== target ||
      last.marker !== marker ||
      last.founder !== founder
    )
      last = { target, marker, founder };
    return last;
  };
}
function observe(update: () => void) {
  const root = document.getElementById("main-content");
  if (!root) return () => {};
  const observer = new MutationObserver(update);
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open", "hidden", "data-nia-recovery"],
  });
  return () => observer.disconnect();
}
