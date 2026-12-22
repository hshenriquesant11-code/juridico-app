import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSessionQueryClient } from "../../app/providers/useSessionQueryClient";
import { useAuth } from "../../app/providers/useAuth";

export function MfaGate({ children }: { children: ReactNode }) {
  const { authClient, session, user, signOut } = useAuth();
  const status = useQuery({
    queryKey: ["session-assurance", user?.id, session?.expires_at],
    queryFn: async () => {
      if (!authClient) throw new Error("Cliente indisponível");
      const result = await authClient.auth.mfa.getAuthenticatorAssuranceLevel();
      if (result.error || !result.data?.currentLevel)
        throw new Error("Sessão inválida");
      return result.data;
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const [exitError, setExitError] = useState(false);
  if (status.isPending)
    return <p role="status">Verificando proteção da conta…</p>;
  if (
    !status.isError &&
    status.data &&
    (status.data.currentLevel === "aal2" || status.data.nextLevel === "aal1")
  )
    return children;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <h1>Verificação de segurança</h1>
        {status.isError ? (
          <>
            <p role="alert">Não foi possível verificar o segundo fator.</p>
            <button onClick={() => void status.refetch()}>
              Tentar novamente
            </button>
          </>
        ) : (
          <MfaForm
            enrollment={false}
            onDone={async () => {
              await status.refetch();
            }}
          />
        )}
        <button
          className="text-button"
          onClick={() => void signOut().catch(() => setExitError(true))}
        >
          Sair da conta
        </button>
        {exitError && (
          <p role="alert">Não foi possível sair. Tente novamente.</p>
        )}
      </section>
    </main>
  );
}

export function MfaSettings() {
  return <MfaForm enrollment onDone={async () => undefined} />;
}

function MfaForm({
  enrollment,
  onDone,
}: {
  enrollment: boolean;
  onDone: () => Promise<void>;
}) {
  const { authClient, user } = useAuth();
  const guidanceId = useId();
  const cache = useSessionQueryClient();
  const [factor, setFactor] = useState<{
    id: string;
    qr?: string;
    secret?: string;
  } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [enabled, setEnabled] = useState(false);
  // O estado da sessão serve só para a orientação nas configurações.
  // O acesso continua dependendo da verificação feita por MfaGate.
  const active =
    enrollment &&
    (enabled ||
      user?.factors?.some(
        (f) => f.factor_type === "totp" && f.status === "verified",
      ));
  async function start() {
    if (!authClient || busy) return;
    setBusy(true);
    setError("");
    try {
      const factors = await authClient.auth.mfa.listFactors();
      if (factors.error) throw factors.error;
      const existing = factors.data.totp.find((f) => f.status === "verified");
      if (existing) {
        if (enrollment) {
          setEnabled(true);
          return;
        }
        setFactor({ id: existing.id });
        return;
      }
      if (!enrollment) throw new Error("Fator indisponível");
      const result = await authClient.auth.mfa.enroll({
        factorType: "totp",
        issuer: "NEKA",
        friendlyName: "NEKA " + crypto.randomUUID().slice(0, 8),
      });
      if (result.error) throw result.error;
      setFactor({
        id: result.data.id,
        qr: result.data.totp.qr_code,
        secret: result.data.totp.secret,
      });
    } catch {
      setError(
        "Não foi possível preparar o autenticador. Tente novamente ou procure o suporte.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!authClient || !factor || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await authClient.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code,
      });
      if (result.error) throw result.error;
      setFactor(null);
      setCode("");
      setEnabled(true);
      await cache.invalidateQueries({ queryKey: ["session-assurance"] });
      await onDone();
    } catch {
      setError(
        "Código inválido ou expirado. Use o código atual do autenticador.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    if (!authClient || !factor || !factor.qr || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await authClient.auth.mfa.unenroll({
        factorId: factor.id,
      });
      if (result.error) throw result.error;
      setFactor(null);
      setCode("");
    } catch {
      setError("Não foi possível cancelar a configuração. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Autenticação em duas etapas">
      <h3>Autenticação em duas etapas</h3>
      {active ? (
        <>
          <p role="status">
            <strong>Autenticador ativo nesta conta.</strong>
          </p>
          <p>
            Antes de trocar de celular, transfira o autenticador e confira o
            acesso no novo aparelho. Redefinir a senha não substitui o código.
          </p>
        </>
      ) : !factor ? (
        <>
          <p id={guidanceId}>
            {enrollment
              ? "Recomendamos ativar esta proteção opcional. Mesmo que alguém descubra sua senha, precisará também do código do aplicativo para entrar. Use um dispositivo ao qual só você tenha acesso."
              : "Para concluir o acesso, confirme sua identidade com o aplicativo autenticador desta conta."}
          </p>
          <button
            className="primary-button"
            aria-describedby={guidanceId}
            disabled={busy || !authClient}
            onClick={() => void start()}
          >
            {enrollment
              ? "Configurar autenticador"
              : "Confirmar com autenticador"}
          </button>
        </>
      ) : (
        <form onSubmit={confirm}>
          <p id={guidanceId}>
            {factor.qr
              ? "Escaneie o QR com o autenticador. Você precisará do aplicativo nos próximos acessos. Nunca compartilhe o QR, a chave ou os códigos, nem com o suporte."
              : "Digite o código atual do aplicativo. Nunca o compartilhe, nem com o suporte."}
          </p>
          {factor.qr && (
            <>
              <img
                width="180"
                height="180"
                src={factor.qr}
                alt="QR para configurar autenticador"
              />
              <details>
                <summary>Inserir chave manualmente</summary>
                <code>{factor.secret}</code>
              </details>
            </>
          )}
          <label className="auth-field">
            Código de seis dígitos
            <input
              aria-describedby={guidanceId}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
            />
          </label>
          <button className="primary-button" disabled={busy}>
            Confirmar código
          </button>
          {factor.qr && (
            <button type="button" disabled={busy} onClick={() => void cancel()}>
              Cancelar configuração
            </button>
          )}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <a href="mailto:prismaa.agency@gmail.com">
        Suporte para recuperação de acesso
      </a>
    </section>
  );
}
