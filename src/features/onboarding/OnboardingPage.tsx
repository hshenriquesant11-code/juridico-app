import { AccessGuide } from "../nia/ContextHelp";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { z } from "zod";
import { useAuth } from "../../app/providers/useAuth";
import { useOrganization } from "../../app/providers/OrganizationContext";

const organizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Informe pelo menos 2 caracteres.")
    .max(160, "O nome deve ter até 160 caracteres."),
});

export function OnboardingPage() {
  const { user, loading: authLoading, isConfigured } = useAuth();
  const {
    organization,
    loading,
    error: organizationError,
    create,
    refresh,
  } = useOrganization();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (authLoading || loading) {
    return (
      <div className="auth-state" role="status">
        Preparando seu escritório…
      </div>
    );
  }
  if (!isConfigured || !user) return <Navigate to="/entrar" replace />;
  if (organization) return <Navigate to="/" replace />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const parsed = organizationSchema.safeParse({ name });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "Confira o nome do escritório.",
      );
      return;
    }

    setBusy(true);
    try {
      await create(parsed.data.name);
      navigate("/", { replace: true });
    } catch {
      setError(
        "Não foi possível confirmar a criação. Clique em Atualizar situação para conferir se o escritório já aparece antes de tentar de novo.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section
        className="auth-card auth-card-wide"
        aria-labelledby="onboarding-title"
      >
        <div className="auth-brand" aria-label="NEKA">
          <span className="brand-mark">
            <img src="/neka.svg" alt="" />
          </span>
          <span className="brand-name">
            neka<span className="brand-period">.</span>
          </span>
        </div>
        <div className="auth-heading">
          <p className="auth-eyebrow">CONFIGURAÇÃO INICIAL</p>
          <h1 id="onboarding-title">Crie o espaço do seu escritório</h1>
          <p>
            Esse será o ambiente privado onde sua equipe organizará a rotina
            jurídica.
          </p>
        </div>
        <AccessGuide />
        {organizationError && (
          <p className="auth-form-error" role="alert">
            {organizationError}
          </p>
        )}
        <form
          className="auth-form"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <label className="auth-field">
            <span>Nome do escritório</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={160}
              required
              placeholder="Ex.: Santos Advocacia"
              autoComplete="organization"
            />
          </label>
          <p className="auth-helper">
            Sua conta será registrada automaticamente como proprietária do
            escritório. Você poderá convidar sua equipe em Configurações.
          </p>
          {error && (
            <p className="auth-form-error" role="alert">
              {error}
            </p>
          )}
          <button className="auth-button" type="submit" disabled={busy}>
            {busy ? "Criando escritório…" : "Criar escritório"}
          </button>
        </form>
        <button
          className="auth-text-button"
          type="button"
          onClick={() => {
            setError(null);
            void refresh().catch(() =>
              setError(
                "Verifique a conexão e atualize a página antes de cadastrar o escritório de novo.",
              ),
            );
          }}
        >
          Atualizar situação
        </button>
        <p className="auth-footer">NEKA · Tecnologia para a advocacia</p>
      </section>
    </main>
  );
}
