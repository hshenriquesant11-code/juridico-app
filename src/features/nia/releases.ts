// Newest first. Keep IDs stable and add them to the database allowlist before rollout.
type NewsItem = {
  id: string;
  date: string;
  title: string;
  teaser: string;
  intro: string;
  section?: string;
  notes: { text: string; section?: string }[];
  guides?: boolean;
};

const catalog = [
  {
    id: "nia-2026-12-21",
    date: "2026-12-21",
    title: "Conheça a NIA",
    teaser: "Cheguei para te guiar pela NEKA.",
    intro:
      "Eu mostro o caminho e você confirma cada ação. Abra Novidades quando quiser rever o que mudou.",
    guides: true,
    notes: [
      {
        section: "tarefas",
        text: "Confira o que vence hoje ou organize a semana pelo resumo da agenda.",
      },
      {
        section: "intimacoes",
        text: "Veja quantas intimações ainda precisam de revisão.",
      },
      {
        section: "documentos",
        text: "Posso te guiar até a busca de documentos do escritório.",
      },
      {
        text: "O acesso ficou mais leve. A NEKA carrega cada seção quando você precisa dela.",
      },
      {
        text: "Prefere trabalhar sem interrupções? Ative o modo concentração nas minhas preferências.",
      },
    ],
  },
  {
    id: "agenda-2026-12-21",
    date: "2026-12-21",
    title: "Agenda e tarefas",
    teaser: "Acompanhe o que vence hoje pela agenda.",
    section: "tarefas",
    intro:
      "Filtre as tarefas pelo vencimento e acompanhe na agenda o que já foi concluído.",
    notes: [
      {
        section: "intimacoes",
        text: "Ao conferir uma intimação do DJEN, você pode criar uma tarefa vinculada a ela. Revise a data antes de salvar.",
      },
    ],
  },
] as const satisfies readonly NewsItem[];

export type Release = (typeof catalog)[number]["id"];
export const releases: readonly (NewsItem & { id: Release })[] = catalog;
export const currentRelease = releases[0].id;
