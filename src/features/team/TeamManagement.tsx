import { AccessGuide } from "../nia/ContextHelp";
import { teamError } from "./teamError";
import { SectionEditor } from "./SectionEditor";
import { useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { ProtectedRoute } from "../../app/providers/ProtectedRoute";
import { useOrganization } from "../../app/providers/OrganizationContext";
import type { OrganizationSummary } from "../../app/providers/auth-context";
import { supabase } from "../../lib/supabase/client";

type TeamRole = "owner" | "admin" | "lawyer" | "collaborator";
type EditableTeamRole = Exclude<TeamRole, "owner">;
type TeamMember = {
  user_id: string;
  email: string;
  full_name: string | null;
  role: TeamRole;
  joined_at: string;
};
type TeamInvitation = {
  id: string;
  email: string;
  role: TeamRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
  created_at: string;
};
type CreatedInvitation = {
  invitation_id: string;
  token: string;
  expires_at: string;
};
type InvitationInput = {
  email: string;
  role: EditableTeamRole;
  resendId?: string;
};
const emailLabels = {
  reserved: "Envio em processamento",
  sent: "E-mail aceito para envio · entrega não confirmada",
  failed: "Falha no envio do e-mail",
  limited: "Limite de envios atingido",
  unknown: "Envio de e-mail sem confirmação",
};
type EmailStatus = keyof typeof emailLabels;
type InvitationEmail = {
  invitation_id: string;
  email_status: EmailStatus;
};

const roleLabels: Record<TeamRole, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  lawyer: "Advogado",
  collaborator: "Colaborador",
};
const invitationStatusLabels: Record<TeamInvitation["status"], string> = {
  pending: "Pendente",
  accepted: "Aceito",
  revoked: "Revogado",
  expired: "Expirado",
};

function getClient() {
  if (!supabase) throw new Error("Serviço de equipe indisponível.");
  return supabase;
}

async function sendInvitation({
  invitation_id,
  token,
}: CreatedInvitation): Promise<EmailStatus> {
  try {
    const { data, error } = await getClient().functions.invoke(
      "send-team-invite",
      {
        body: { invitation_id, token },
        timeout: 15000,
      },
    );
    if (error) return "unknown";
    switch (data?.status) {
      case "sent":
      case "limited":
      case "failed":
        return data.status;
      case "unavailable":
        return "failed";
      default:
        return "unknown";
    }
  } catch {
    // Uma falha de rede pode ocorrer depois que o provedor aceitou o e-mail.
    return "unknown";
  }
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function initials(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toLocaleUpperCase("pt-BR");
}

export function TeamManagementPanel() {
  const { organization } = useOrganization();
  if (!organization?.id) return null;
  return (
    <OfficeTeam
      key={`${organization.id}:${organization.role}`}
      organization={organization}
    />
  );
}

function OfficeTeam({ organization }: { organization: OrganizationSummary }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const organizationId = organization.id;
  const actorRole = organization.role;
  const canManageTeam = actorRole === "owner" || actorRole === "admin";
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<EditableTeamRole>("lawyer");
  const [createdInvite, setCreatedInvite] = useState<{
    id: string;
    email: string;
    url: string;
    expiresAt: string;
    status: EmailStatus;
  } | null>(null);
  const creating = useRef(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ["organization-team-members", organizationId],
    enabled: Boolean(organizationId && supabase),
    queryFn: async () => {
      const { data, error } = await getClient().rpc(
        "list_organization_members",
        {
          p_organization_id: organizationId,
        },
      );
      if (error) throw error;
      return (data ?? []) as TeamMember[];
    },
  });

  const invitationsQuery = useQuery({
    queryKey: ["organization-team-invitations", organizationId],
    enabled: Boolean(organizationId && canManageTeam && supabase),
    queryFn: async () => {
      const { data, error } = await getClient().rpc(
        "list_organization_invitations",
        {
          p_organization_id: organizationId,
        },
      );
      if (error) throw error;
      return (data ?? []) as TeamInvitation[];
    },
  });

  const emailsQuery = useQuery({
    queryKey: ["organization-team-emails", organizationId],
    enabled: Boolean(
      canManageTeam && supabase && invitationsQuery.data?.length,
    ),
    retry: false,
    queryFn: async () => {
      const { data, error } = await getClient().rpc(
        "list_team_invitation_emails",
        {
          p_organization_id: organizationId,
        },
      );
      if (error) throw error;
      return new Map(
        ((data as InvitationEmail[] | null) ?? []).map(
          ({ invitation_id, email_status }) => [invitation_id, email_status],
        ),
      );
    },
  });

  const createInvitationMutation = useMutation({
    retry: false,
    mutationFn: async (input: InvitationInput) => {
      const { data, error } = await getClient().rpc(
        "create_organization_invitation",
        {
          p_organization_id: organizationId,
          p_email: input.email,
          p_role: input.role,
        },
      );
      if (error) throw error;
      const result = data as CreatedInvitation | null;
      if (!result?.token || !result.invitation_id) {
        throw new Error("Link do convite indisponível.");
      }
      // O link fica disponível mesmo com o envio lento ou indisponível.
      // Mantemos o token no painel atual, fora do cache de mutações.
      const url = new URL("/convite/aceitar", window.location.origin);
      url.hash = new URLSearchParams({ token: result.token }).toString();
      setCreatedInvite({
        id: result.invitation_id,
        email: input.email,
        url: url.toString(),
        expiresAt: result.expires_at,
        status: "reserved",
      });
      if (!input.resendId) setEmail("");
      const status = await sendInvitation(result);
      setCreatedInvite((current) =>
        current?.id === result.invitation_id ? { ...current, status } : current,
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["organization-team-invitations", organizationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["organization-team-emails", organizationId],
      });
    },
    onSettled: () => {
      creating.current = false;
    },
  });

  const updateRoleMutation = useMutation({
    mutationFn: async (input: { userId: string; role: EditableTeamRole }) => {
      const { error } = await getClient().rpc(
        "update_organization_member_role",
        {
          p_organization_id: organizationId,
          p_user_id: input.userId,
          p_new_role: input.role,
        },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      setFeedback("Função atualizada.");
      void queryClient.invalidateQueries({
        queryKey: ["organization-team-members", organizationId],
      });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await getClient().rpc("remove_organization_member", {
        p_organization_id: organizationId,
        p_user_id: userId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setFeedback("Colaborador removido do escritório.");
      void queryClient.invalidateQueries({
        queryKey: ["organization-team-members", organizationId],
      });
    },
  });

  const revokeInvitationMutation = useMutation({
    mutationFn: async (invitationId: string) => {
      const { error } = await getClient().rpc(
        "revoke_organization_invitation",
        {
          p_invitation_id: invitationId,
        },
      );
      if (error) throw error;
    },
    onSuccess: (_, invitationId) => {
      setCreatedInvite((current) =>
        current?.id === invitationId ? null : current,
      );
      setFeedback("Convite revogado.");
      void queryClient.invalidateQueries({
        queryKey: ["organization-team-invitations", organizationId],
      });
    },
  });

  const invite = (input: InvitationInput) => {
    if (creating.current || revokeInvitationMutation.isPending) return;
    const replaces =
      input.resendId ||
      invitationsQuery.data?.some(
        (item) =>
          item.status === "pending" && item.email.toLowerCase() === input.email,
      );
    if (
      replaces &&
      !window.confirm(
        `Reenviar o convite a ${input.email} como ${roleLabels[input.role]}? O link anterior perderá a validade mesmo se o envio atingir o limite. Você poderá copiar o novo link.`,
      )
    )
      return;
    creating.current = true;
    clearFeedback();
    createInvitationMutation.mutate(input);
  };

  const submitInvitation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    invite({
      email: email.trim().toLowerCase(),
      role: inviteRole,
    });
  };

  const copyInvitation = async () => {
    if (!createdInvite) return;
    try {
      await navigator.clipboard.writeText(createdInvite.url);
      setFeedback("Link copiado. Envie-o ao colaborador convidado.");
    } catch {
      window.prompt("Copie o link do convite:", createdInvite.url);
    }
  };

  const busy =
    createInvitationMutation.isPending || revokeInvitationMutation.isPending;

  const inviteStatus = invitationsQuery.data?.find(
    (invitation) => invitation.id === createdInvite?.id,
  )?.status;
  function clearFeedback() {
    setFeedback(null);
    for (const action of [
      createInvitationMutation,
      updateRoleMutation,
      removeMemberMutation,
      revokeInvitationMutation,
    ])
      if (action.isError) action.reset();
  }
  const inviteIssue = createInvitationMutation.isError
    ? teamError(createInvitationMutation.error, "create")
    : null;
  const inviteFailure = inviteIssue && (
    <p className="team-error" role="alert">
      <span>{inviteIssue}</span>
      {inviteIssue === "Sem autorização para convidar." &&
        " Peça ao proprietário que confira sua função na equipe."}
      <span data-nia-recovery="team" />
    </p>
  );

  return (
    <section className="panel team-management-panel" id="equipe">
      <div className="team-panel-heading">
        <div>
          <span className="eyebrow">NEKA · ACESSO DO ESCRITÓRIO</span>
          <h2>Equipe e colaboradores</h2>
          <p>
            Gerencie quem pode acessar {organization?.name ?? "este escritório"}
            .
          </p>
        </div>
        <span className="team-count">
          {membersQuery.data?.length ?? 0} membro(s)
        </span>
      </div>

      {canManageTeam && (
        <div className="team-invite-box">
          <p className="team-security-note">
            Depois que o convite for aceito, o proprietário libera as seções em
            Permissões por seção. Administradores têm acesso integral, inclusive
            ao financeiro e aos dados de identificação.
          </p>
          <div>
            <h3>Convidar colaborador</h3>
            <p>
              A NEKA envia o convite por e-mail. Ele vale por 7 dias e só pode
              ser aceito pela conta que usa o endereço convidado.
            </p>
          </div>
          <form className="team-invite-form" onSubmit={submitInvitation}>
            <label className="team-field team-email-field">
              <span>E-mail do colaborador</span>
              <input
                type="email"
                disabled={busy}
                required
                maxLength={254}
                autoComplete="off"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="nome@escritorio.com.br"
              />
            </label>
            <label className="team-field team-role-field">
              <span>Função</span>
              <select
                disabled={busy}
                value={inviteRole}
                onChange={(event) =>
                  setInviteRole(event.target.value as EditableTeamRole)
                }
              >
                {actorRole === "owner" && (
                  <option value="admin">Administrador</option>
                )}
                <option value="lawyer">Advogado</option>
                <option value="collaborator">Colaborador</option>
              </select>
            </label>
            <button
              className="team-button team-button-primary"
              type="submit"
              disabled={busy}
            >
              {createInvitationMutation.isPending &&
              !createInvitationMutation.variables.resendId
                ? "Enviando…"
                : "Convidar por e-mail"}
            </button>
          </form>
          {!createInvitationMutation.variables?.resendId && inviteFailure}
          <p className="team-security-note">
            Você pode revogar convites pendentes. Um novo convite para o mesmo
            endereço invalida o link anterior.
          </p>
          {createdInvite && (!inviteStatus || inviteStatus === "pending") && (
            <div
              className="team-created-invite"
              role="status"
              data-status={createdInvite.status}
            >
              <strong>
                {emailLabels[createdInvite.status]} · {createdInvite.email}
              </strong>
              <small>
                {createdInvite.status === "sent"
                  ? "Se o e-mail não chegar, peça à pessoa que confira o spam ou compartilhe o link com ela."
                  : "O convite foi criado. Você pode copiar o link e compartilhá-lo com a pessoa convidada por um canal seguro."}
              </small>
              <input
                aria-label="Link do convite"
                readOnly
                value={createdInvite.url}
                onFocus={(event) => event.currentTarget.select()}
              />
              <div className="team-created-invite-footer">
                <span>Expira em {formatDate(createdInvite.expiresAt)}</span>
                <button
                  className="team-button team-button-secondary"
                  type="button"
                  onClick={() => void copyInvitation()}
                >
                  Copiar link
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="team-section-heading">
        <h3>Membros do escritório</h3>
        <button
          className="team-refresh-button"
          type="button"
          onClick={() => void membersQuery.refetch()}
          disabled={membersQuery.isFetching}
        >
          {membersQuery.isFetching ? "Atualizando…" : "Atualizar"}
        </button>
      </div>

      {membersQuery.isPending ? (
        <p className="team-muted" role="status">
          Carregando membros…
        </p>
      ) : membersQuery.isError ? (
        <p className="team-error" role="alert">
          {teamError(membersQuery.error, "members")}
          <span data-nia-recovery="team" />
        </p>
      ) : (membersQuery.data ?? []).length === 0 ? (
        <p className="team-muted">
          Nenhum membro foi encontrado neste escritório.
        </p>
      ) : (
        <div className="team-member-list">
          {(membersQuery.data ?? []).map((member) => {
            const isSelf = member.user_id === user?.id;
            const canEditMember =
              canManageTeam &&
              !isSelf &&
              member.role !== "owner" &&
              (actorRole === "owner" ||
                member.role === "lawyer" ||
                member.role === "collaborator");
            const displayName =
              member.full_name?.trim() || member.email || "Usuário NEKA";
            return (
              <article className="team-member-row" key={member.user_id}>
                <span className="team-avatar">
                  {initials(displayName) || "NE"}
                </span>
                <div className="team-member-identity">
                  <strong>
                    {displayName}
                    {isSelf ? " (você)" : ""}
                  </strong>
                  <span>{member.email}</span>
                  <small>Membro desde {formatDate(member.joined_at)}</small>
                  {actorRole === "owner" &&
                    ["collaborator", "lawyer"].includes(member.role) && (
                      <SectionEditor
                        key={organizationId + member.user_id}
                        org={organizationId}
                        id={member.user_id}
                        name={displayName}
                      />
                    )}
                </div>
                <span className={`team-role-badge team-role-${member.role}`}>
                  {roleLabels[member.role]}
                </span>
                {canEditMember && (
                  <div className="team-member-actions">
                    <label
                      className="sr-only"
                      htmlFor={`team-role-${member.user_id}`}
                    >
                      Alterar função de {displayName}
                    </label>
                    <select
                      id={`team-role-${member.user_id}`}
                      value={member.role}
                      disabled={updateRoleMutation.isPending}
                      onChange={(event) => {
                        clearFeedback();
                        updateRoleMutation.mutate({
                          userId: member.user_id,
                          role: event.target.value as EditableTeamRole,
                        });
                      }}
                    >
                      {actorRole === "owner" && (
                        <option value="admin">Administrador</option>
                      )}
                      <option value="lawyer">Advogado</option>
                      <option value="collaborator">Colaborador</option>
                    </select>
                    <button
                      className="team-button team-button-danger"
                      type="button"
                      disabled={removeMemberMutation.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remover ${displayName} do escritório ${organization?.name ?? ""}?`,
                          )
                        ) {
                          clearFeedback();
                          removeMemberMutation.mutate(member.user_id);
                        }
                      }}
                    >
                      Remover
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {updateRoleMutation.isError && (
        <p className="team-error" role="alert">
          {teamError(updateRoleMutation.error, "role")}
          <span data-nia-recovery="team" />
        </p>
      )}
      {removeMemberMutation.isError && (
        <p className="team-error" role="alert">
          {teamError(removeMemberMutation.error, "remove")}
          <span data-nia-recovery="team" />
        </p>
      )}
      {canManageTeam && (
        <div className="team-invitations-section">
          <div className="team-section-heading">
            <h3>Convites recentes</h3>
            <button
              className="team-refresh-button"
              type="button"
              onClick={() => {
                void invitationsQuery.refetch();
                if (invitationsQuery.data?.length) void emailsQuery.refetch();
              }}
              disabled={invitationsQuery.isFetching || emailsQuery.isFetching}
            >
              Atualizar
            </button>
          </div>
          {invitationsQuery.isPending ? (
            <p className="team-muted">Carregando convites…</p>
          ) : invitationsQuery.isError ? (
            <p className="team-error" role="alert">
              {teamError(invitationsQuery.error, "invitations")}
              <span data-nia-recovery="team" />
            </p>
          ) : (invitationsQuery.data ?? []).length === 0 ? (
            <p className="team-muted">Nenhum convite foi criado ainda.</p>
          ) : (
            <div className="team-invitation-list">
              {(invitationsQuery.data ?? []).map((invitation) => {
                const emailStatus = emailsQuery.data?.get(invitation.id);
                const canManageInvitation =
                  invitation.status === "pending" &&
                  invitation.role !== "owner" &&
                  (actorRole === "owner" || invitation.role !== "admin");
                return (
                  <article className="team-invitation-row" key={invitation.id}>
                    <div>
                      <strong>{invitation.email}</strong>
                      <span>
                        {roleLabels[invitation.role]} ·{" "}
                        {invitationStatusLabels[invitation.status]}
                      </span>
                      <small>
                        {invitation.status === "pending"
                          ? `Expira em ${formatDate(invitation.expires_at)}`
                          : `Criado em ${formatDate(invitation.created_at)}`}
                      </small>
                      {emailStatus && <small>{emailLabels[emailStatus]}</small>}
                      {invitation.status === "pending" && !emailStatus && (
                        <small>
                          {emailsQuery.isError
                            ? "Histórico de envio indisponível"
                            : emailsQuery.isFetching
                              ? "Consultando envio…"
                              : "Sem registro de envio automático"}
                        </small>
                      )}
                    </div>
                    {canManageInvitation && (
                      <>
                        <button
                          className="team-button team-button-secondary"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (invitation.role !== "owner")
                              invite({
                                email: invitation.email,
                                role: invitation.role,
                                resendId: invitation.id,
                              });
                          }}
                        >
                          {createInvitationMutation.isPending &&
                          createInvitationMutation.variables.resendId ===
                            invitation.id
                            ? "Reenviando…"
                            : "Reenviar"}
                        </button>
                        <button
                          className="team-button team-button-danger"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Revogar o convite de ${invitation.email}?`,
                              )
                            ) {
                              clearFeedback();
                              revokeInvitationMutation.mutate(invitation.id);
                            }
                          }}
                        >
                          Revogar
                        </button>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {feedback && (
        <p className="team-feedback" role="status">
          {feedback}
        </p>
      )}
      {createInvitationMutation.variables?.resendId && inviteFailure}
      {revokeInvitationMutation.isError && (
        <p className="team-error" role="alert">
          {teamError(revokeInvitationMutation.error, "revoke")}
          <span data-nia-recovery="team" />
        </p>
      )}
      {!canManageTeam && (
        <p className="team-security-note">
          Você pode consultar a equipe. Somente o proprietário e administradores
          podem gerenciar convites e funções.
        </p>
      )}
    </section>
  );
}

export function AcceptOrganizationInvitationPage() {
  const { user } = useAuth();
  const location = useLocation();
  const page = <InvitationPage key={location.key} />;
  return user ? <ProtectedRoute key={user.id}>{page}</ProtectedRoute> : page;
}

function InvitationPage() {
  const { user, loading, isConfigured, initializationError } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fragment = new URLSearchParams(location.hash.slice(1)).get("token");
  const token =
    (fragment ?? new URLSearchParams(location.search).get("token"))?.trim() ??
    "";
  const params = new URLSearchParams({ token }).toString();
  const inviteState = {
    from: {
      pathname: "/convite/aceitar",
      ...(fragment === null
        ? { search: "?" + params }
        : { hash: "#" + params }),
    },
  };

  const acceptMutation = useMutation({
    mutationFn: async () => {
      if (!token) throw new Error("O link do convite está incompleto.");
      const { data, error } = await getClient().rpc(
        "accept_organization_invitation",
        {
          p_token: token,
        },
      );
      if (error) throw error;
      if (typeof data !== "string" || !data.trim())
        throw new Error("Não foi possível confirmar o escritório do convite.");
      return data;
    },
    onSuccess: (organizationId) => {
      if (user?.id) {
        try {
          window.localStorage.setItem(
            `neka.active-organization.${user.id}`,
            organizationId,
          );
        } catch {
          // O aceite continua válido mesmo se o armazenamento local estiver indisponível.
        }
        // A rota de convite está fora do OrganizationProvider. Na volta,
        // carregue os vínculos novos antes de renderizar qualquer escritório.
        queryClient.removeQueries({
          queryKey: ["organization-context", user.id],
          exact: true,
          type: "inactive",
        });
      }
    },
  });

  const friendlyError = acceptMutation.isError
    ? teamError(acceptMutation.error, "accept")
    : "";
  return (
    <main className="auth-page">
      <section
        className="auth-card team-invite-accept-card"
        aria-labelledby="invite-accept-title"
      >
        <Link className="auth-brand" to="/entrar" aria-label="NEKA início">
          <span className="brand-mark">
            <img src="/neka.svg" alt="" />
          </span>
          <span className="brand-name">
            neka<span className="brand-period">.</span>
          </span>
        </Link>
        <div className="auth-heading">
          <p className="auth-eyebrow">CONVITE DE EQUIPE</p>
          <h1 id="invite-accept-title">Acesso a um escritório</h1>
          <p>
            Confirme sua conta para entrar na equipe do escritório que enviou
            este convite.
          </p>
        </div>
        <AccessGuide />
        {loading ? (
          <p className="team-muted" role="status">
            Verificando sua sessão…
          </p>
        ) : !isConfigured || initializationError ? (
          <p className="team-error" role="alert">
            Não foi possível validar a conexão. Atualize a página e tente
            novamente.
            <span data-nia-recovery="team" />
          </p>
        ) : !token ? (
          <p className="team-error" role="alert">
            O link está incompleto. Solicite um novo convite ao escritório.
            <span data-nia-recovery="team" />
          </p>
        ) : acceptMutation.isSuccess && user ? (
          <div className="team-accepted-state" role="status">
            <strong>Convite aceito!</strong>
            <p>
              Você agora faz parte da equipe. Seu acesso será vinculado ao
              escritório após continuar.
            </p>
            <button
              className="team-button team-button-primary"
              type="button"
              onClick={() =>
                navigate("/", {
                  replace: true,
                  state: {
                    acceptedOrganizationId: acceptMutation.data,
                    acceptedUserId: user.id,
                  },
                })
              }
            >
              Acessar NEKA
            </button>
          </div>
        ) : !user ? (
          <div className="team-accept-actions">
            <p>
              Entre com a conta que utiliza o e-mail convidado. Se ainda não
              possui uma conta, crie-a com esse mesmo endereço.
            </p>
            <Link
              className="auth-button auth-button-link"
              to="/entrar"
              state={inviteState}
              replace
            >
              Entrar para aceitar convite
            </Link>
            <Link
              className="team-register-link"
              to="/cadastro"
              state={inviteState}
              replace
            >
              Criar uma conta
            </Link>
          </div>
        ) : (
          <div className="team-accept-actions">
            <p>
              Conta conectada: <strong>{user.email}</strong>
            </p>
            <p>
              Ao aceitar, sua conta será adicionada ao escritório que enviou o
              convite, com a função definida pelo administrador.
            </p>
            <button
              className="team-button team-button-primary team-accept-button"
              type="button"
              disabled={acceptMutation.isPending}
              onClick={() => acceptMutation.mutate()}
            >
              {acceptMutation.isPending
                ? "Validando convite…"
                : "Aceitar convite"}
            </button>
            {friendlyError && (
              <p className="team-error" role="alert">
                {friendlyError}
                <span data-nia-recovery="team" />
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
