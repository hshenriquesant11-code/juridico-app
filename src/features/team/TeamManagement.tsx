import { SectionEditor } from "./SectionEditor";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { ProtectedRoute } from "../../app/providers/ProtectedRoute";
import { useOrganization } from "../../app/providers/OrganizationContext";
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
  if (!supabase)
    throw new Error("A conexão com o Supabase não está disponível.");
  return supabase;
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
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const organizationId = organization?.id ?? "";
  const actorRole = organization?.role as TeamRole | undefined;
  const canManageTeam = actorRole === "owner" || actorRole === "admin";
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<EditableTeamRole>("lawyer");
  const [createdInvite, setCreatedInvite] = useState<{
    id: string;
    organizationId: string;
    url: string;
    expiresAt: string;
  } | null>(null);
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

  const createInvitationMutation = useMutation({
    mutationFn: async (input: { email: string; role: EditableTeamRole }) => {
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
        throw new Error("O banco não retornou o link do convite.");
      }
      return result;
    },
    onSuccess: (result) => {
      const url = new URL("/convite/aceitar", window.location.origin);
      url.searchParams.set("token", result.token);
      setCreatedInvite({
        id: result.invitation_id,
        organizationId,
        url: url.toString(),
        expiresAt: result.expires_at,
      });
      setEmail("");
      setFeedback("Convite criado. Copie o link e envie ao colaborador.");
      void queryClient.invalidateQueries({
        queryKey: ["organization-team-invitations", organizationId],
      });
    },
    onError: () => setFeedback(null),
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

  const submitInvitation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    setCreatedInvite(null);
    createInvitationMutation.mutate({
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

  if (!organizationId) return null;

  const inviteStatus = invitationsQuery.data?.find(
    (invitation) => invitation.id === createdInvite?.id,
  )?.status;
  const mutationError =
    createInvitationMutation.error ??
    updateRoleMutation.error ??
    removeMemberMutation.error ??
    revokeInvitationMutation.error;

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
              O convite vale por 7 dias e só pode ser aceito pela conta que usa
              o e-mail convidado.
            </p>
          </div>
          <form className="team-invite-form" onSubmit={submitInvitation}>
            <label className="team-field team-email-field">
              <span>E-mail do colaborador</span>
              <input
                type="email"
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
              disabled={createInvitationMutation.isPending}
            >
              {createInvitationMutation.isPending
                ? "Gerando…"
                : "Gerar convite"}
            </button>
          </form>
          <p className="team-security-note">
            O link é gerado pelo banco, armazenado apenas como hash e pode ser
            revogado. O colaborador precisa entrar ou criar uma conta usando
            exatamente o e-mail convidado.
          </p>
          {createdInvite?.organizationId === organizationId &&
            (!inviteStatus || inviteStatus === "pending") && (
              <div className="team-created-invite" role="status">
                <strong>Convite pronto para compartilhar</strong>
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
                <small>
                  O envio automático de e-mail ainda não está conectado. Copie o
                  link e envie por e-mail ou outro canal seguro.
                </small>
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
          {membersQuery.error.message}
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
                      onChange={(event) =>
                        updateRoleMutation.mutate({
                          userId: member.user_id,
                          role: event.target.value as EditableTeamRole,
                        })
                      }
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

      {canManageTeam && (
        <div className="team-invitations-section">
          <div className="team-section-heading">
            <h3>Convites recentes</h3>
            <button
              className="team-refresh-button"
              type="button"
              onClick={() => void invitationsQuery.refetch()}
              disabled={invitationsQuery.isFetching}
            >
              Atualizar
            </button>
          </div>
          {invitationsQuery.isPending ? (
            <p className="team-muted">Carregando convites…</p>
          ) : invitationsQuery.isError ? (
            <p className="team-error" role="alert">
              {invitationsQuery.error.message}
            </p>
          ) : (invitationsQuery.data ?? []).length === 0 ? (
            <p className="team-muted">Nenhum convite foi criado ainda.</p>
          ) : (
            <div className="team-invitation-list">
              {(invitationsQuery.data ?? []).map((invitation) => {
                const canRevoke =
                  invitation.status === "pending" &&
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
                    </div>
                    {canRevoke && (
                      <button
                        className="team-button team-button-danger"
                        type="button"
                        disabled={revokeInvitationMutation.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Revogar o convite de ${invitation.email}?`,
                            )
                          )
                            revokeInvitationMutation.mutate(invitation.id);
                        }}
                      >
                        Revogar
                      </button>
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
      {mutationError && (
        <p className="team-error" role="alert">
          {mutationError.message}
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
  const token = new URLSearchParams(location.search).get("token")?.trim() ?? "";
  const inviteState = {
    from: {
      pathname: "/convite/aceitar",
      search: "?" + new URLSearchParams({ token }).toString(),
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

  const errorMessage = acceptMutation.error?.message ?? "";
  const friendlyError = errorMessage.includes("outro e-mail")
    ? "Este convite foi enviado para outro endereço. Entre com a conta que usa o e-mail convidado."
    : errorMessage.includes("expirou")
      ? "Este convite expirou. Peça ao proprietário do escritório para gerar outro."
      : errorMessage;

  return (
    <main className="auth-page">
      <section
        className="auth-card team-invite-accept-card"
        aria-labelledby="invite-accept-title"
      >
        <Link className="auth-brand" to="/entrar" aria-label="NEKA início">
          <span className="brand-mark">
            <span>N</span>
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
        {loading ? (
          <p className="team-muted" role="status">
            Verificando sua sessão…
          </p>
        ) : !isConfigured || initializationError ? (
          <p className="team-error" role="alert">
            Não foi possível validar a conexão. Atualize a página e tente
            novamente.
          </p>
        ) : !token ? (
          <p className="team-error" role="alert">
            O link está incompleto. Solicite um novo convite ao escritório.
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
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
