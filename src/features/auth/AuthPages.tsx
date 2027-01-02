import { AccessGuide } from "../nia/ContextHelp";
import {
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import { checkPasswordList, predictablePassword } from "./passwordPolicy";
import { checkBreach } from "./checkBreach";
import { readVisit, rememberVisit } from "./attribution";
import { useAuth } from "../../app/providers/useAuth";

const emailSchema = z.string().trim().email("Informe um e-mail válido.");
const passwordHint =
  "Use pelo menos 15 caracteres, com maiúscula, minúscula, número e símbolo. Evite sequências e repetições.";
const passwordSchema = (email?: string) =>
  z
    .string()
    .refine(
      (value) => Array.from(value).length >= 15,
      "A senha deve ter pelo menos 15 caracteres.",
    )
    .regex(/[A-Z]/, "Inclua uma letra maiúscula de A a Z.")
    .regex(/[a-z]/, "Inclua uma letra minúscula de a a z.")
    .regex(/[0-9]/, "Inclua um número na senha.")
    .regex(/[!-/:-@[-\x60{-~]/, "Inclua um símbolo como !, @ ou #.")
    .refine(
      (value) => !predictablePassword(value, email),
      "Essa senha é previsível. Escolha uma frase exclusiva com palavras diferentes ou use um gerenciador de senhas.",
    );

function NewPasswordField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="password"
        autoComplete="new-password"
        aria-describedby={id + "-hint"}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Crie uma senha exclusiva"
      />
      <small className="password-hint" id={id + "-hint"}>
        {passwordHint} Ao enviar, consultamos o Pwned Passwords com apenas um
        prefixo do hash, sem informar sua senha ou e-mail.
      </small>
    </div>
  );
}

type ReturnLocation = { pathname?: string; search?: string; hash?: string };

function getSafeReturnPath(from?: ReturnLocation): string {
  if (
    typeof from?.pathname !== "string" ||
    !from.pathname.startsWith("/") ||
    from.pathname.startsWith("//") ||
    from.pathname.includes("\\")
  ) {
    return "/";
  }

  try {
    const target = new URL(
      `${from.pathname}${from.search ?? ""}${from.hash ?? ""}`,
      window.location.origin,
    );
    return target.origin === window.location.origin &&
      !target.pathname.startsWith("//")
      ? `${target.pathname}${target.search}${target.hash}`
      : "/";
  } catch {
    return "/";
  }
}

function useAuthReturn() {
  const location = useLocation();
  const from = (location.state as { from?: ReturnLocation } | null)?.from;
  const returnPath = getSafeReturnPath(from);
  const invitationState = /^\/convite\/aceitar[?#]/.test(returnPath)
    ? { from }
    : undefined;
  return { returnPath, invitationState };
}

function authErrorMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("invalid login credentials")) {
    return "E-mail ou senha incorretos. Confira os dados e tente novamente.";
  }
  if (message.includes("email not confirmed")) {
    return "Confirme seu e-mail antes de entrar. Verifique também a caixa de spam.";
  }
  if (
    (error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "weak_password") ||
    message.includes("password should be at least") ||
    message.includes("password should contain")
  ) {
    return "Escolha outra senha. " + passwordHint;
  }
  if (message.includes("rate limit") || message.includes("too many requests")) {
    return "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.";
  }
  if (message.includes("supabase não configurado")) {
    return "O acesso está indisponível. Atualize a página e, se o problema continuar, fale com o suporte.";
  }
  return fallback;
}

function AuthLayout({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-page auth-split">
      <div className="auth-story">
        <img width="520" height="300" src="/neka-arcadas.svg" alt="" />
        <p>
          O dia a dia do seu escritório, <em>em ordem.</em>
        </p>
        <span>
          Acompanhe clientes, casos, tarefas e finanças em um só lugar, com a
          sua equipe.
        </span>
      </div>
      <section className="auth-card" aria-labelledby="auth-title">
        <Link className="auth-brand" to="/entrar" aria-label="NEKA início">
          <span className="brand-mark">
            <img src="/neka.svg" alt="" />
          </span>
          <span className="brand-name">
            neka<span className="brand-period">.</span>
          </span>
        </Link>
        <div className="auth-heading">
          <p className="auth-eyebrow">{eyebrow}</p>
          <h1 id="auth-title">{title}</h1>
          <p>{description}</p>
        </div>
        {children}
        <AccessGuide />
        <p className="auth-footer">NEKA · Tecnologia para a advocacia</p>
      </section>
    </main>
  );
}

function AuthNotConfigured() {
  return (
    <AuthLayout
      eyebrow="ACESSO À NEKA"
      title="Conexão indisponível"
      description="A NEKA não conseguiu carregar o serviço de acesso à sua conta."
    >
      <p className="auth-notice auth-notice-error">
        Se o problema continuar após recarregar, fale com o suporte da NEKA.
        Nunca compartilhe sua senha.
      </p>
      <button
        type="button"
        className="auth-button"
        onClick={() => window.location.reload()}
      >
        Recarregar página
      </button>
    </AuthLayout>
  );
}

function AuthLoading() {
  return (
    <div className="auth-state" role="status">
      Verificando sua sessão…
    </div>
  );
}

function AuthInitializationFailure() {
  return (
    <AuthLayout
      eyebrow="ACESSO INDISPONÍVEL"
      title="Não foi possível validar sua sessão"
      description="O serviço de autenticação não respondeu como esperado. Atualize a página ou tente novamente mais tarde."
    >
      <Link className="auth-button auth-button-link" to="/entrar">
        Voltar ao login
      </Link>
    </AuthLayout>
  );
}

function OAuthButtons({ visit = null }: { visit?: string | null }) {
  const { signInWithOAuth } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const providers = useMemo(
    () =>
      [
        {
          key: "google" as const,
          label: "Continuar com Google",
          enabled: import.meta.env.VITE_ENABLE_GOOGLE_OAUTH === "true",
        },
        {
          key: "apple" as const,
          label: "Continuar com Apple",
          enabled: import.meta.env.VITE_ENABLE_APPLE_OAUTH === "true",
        },
      ].filter((provider) => provider.enabled),
    [],
  );

  if (providers.length === 0) return null;

  const handleOAuth = async (provider: "google" | "apple") => {
    setBusy(provider);
    setError(null);
    try {
      rememberVisit(visit, null);
      await signInWithOAuth(provider);
    } catch {
      rememberVisit(null, null);
      setError(
        "Não foi possível iniciar esse acesso. Verifique a configuração do provedor no Supabase.",
      );
      setBusy(null);
    }
  };

  return (
    <div className="auth-oauth">
      <div className="auth-separator">
        <span>ou</span>
      </div>
      {providers.map((provider) => (
        <button
          className="auth-button auth-button-secondary"
          key={provider.key}
          type="button"
          disabled={busy !== null}
          onClick={() => void handleOAuth(provider.key)}
        >
          {busy === provider.key ? "Conectando…" : provider.label}
        </button>
      ))}
      {error && (
        <p className="auth-form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function LoginPage() {
  const {
    signInWithPassword,
    user,
    loading,
    isConfigured,
    initializationError,
  } = useAuth();
  const navigate = useNavigate();
  const { returnPath, invitationState } = useAuthReturn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return <AuthLoading />;
  if (user) return <Navigate to={returnPath} replace />;
  if (!isConfigured) return <AuthNotConfigured />;
  if (initializationError) return <AuthInitializationFailure />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const parsed = z
      .object({
        email: emailSchema,
        password: z.string().min(1, "Informe sua senha."),
      })
      .safeParse({ email, password });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "Confira os campos informados.",
      );
      return;
    }
    setBusy(true);
    try {
      await signInWithPassword(parsed.data.email, parsed.data.password);
      navigate(returnPath, { replace: true });
    } catch (cause) {
      setError(
        authErrorMessage(
          cause,
          "Não foi possível entrar. Confira os dados e tente novamente.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="ACESSO À PLATAFORMA"
      title="Entre na sua conta"
      description={
        invitationState
          ? "Use o e-mail que recebeu o convite. Se o acesso abrir em outra aba, volte aqui ou reabra o convite."
          : "Acesse o ambiente do seu escritório com segurança."
      }
    >
      <form
        className="auth-form"
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <label className="auth-field">
          <span>E-mail</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="nome@escritorio.com.br"
          />
        </label>
        <label className="auth-field">
          <span>Senha</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Sua senha"
          />
        </label>
        <div className="auth-form-meta">
          <Link
            to="/recuperar-senha"
            state={invitationState}
            replace={Boolean(invitationState)}
          >
            Esqueceu sua senha?
          </Link>
        </div>
        {error && (
          <p className="auth-form-error" role="alert">
            {error}
          </p>
        )}
        <button className="auth-button" type="submit" disabled={busy}>
          {busy ? "Entrando…" : "Entrar"}
        </button>
      </form>
      <OAuthButtons />
      <p className="auth-switch">
        Ainda não tem uma conta?{" "}
        <Link
          to="/cadastro"
          state={invitationState}
          replace={Boolean(invitationState)}
        >
          Criar conta
        </Link>
      </p>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const { signUp, user, loading, isConfigured, initializationError } =
    useAuth();
  const navigate = useNavigate();
  const { returnPath, invitationState } = useAuthReturn();
  const { hash, pathname, search, state } = useLocation();
  const [visit] = useState(() => (invitationState ? null : readVisit(hash)));
  const [linkVisit, setLinkVisit] = useState(false);
  useEffect(() => {
    if (readVisit(hash)) navigate(pathname + search, { replace: true, state });
  }, [hash, navigate, pathname, search, state]);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  if (loading) return <AuthLoading />;
  if (user) return <Navigate to={invitationState ? returnPath : "/"} replace />;
  if (!isConfigured) return <AuthNotConfigured />;
  if (initializationError) return <AuthInitializationFailure />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setError(null);
    const schema = z
      .object({
        fullName: z
          .string()
          .trim()
          .min(2, "Informe seu nome completo.")
          .max(120, "O nome é muito longo."),
        email: emailSchema,
        password: passwordSchema(email),
        confirmation: z.string(),
        accepted: z.literal(true, {
          error: "É necessário aceitar os termos e a política de privacidade.",
        }),
      })
      .refine((value) => value.password === value.confirmation, {
        path: ["confirmation"],
        message: "As senhas não coincidem.",
      });
    const parsed = schema.safeParse({
      fullName,
      email,
      password,
      confirmation,
      accepted,
    });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "Confira os campos informados.",
      );
      return;
    }
    setBusy(true);
    try {
      const problem =
        (await checkPasswordList(parsed.data.password)) ??
        (form.isConnected ? await checkBreach(parsed.data.password) : null);
      if (!form.isConnected) return;
      if (problem) {
        setError(problem);
        return;
      }
      const result = await signUp(
        parsed.data.fullName,
        parsed.data.email,
        parsed.data.password,
        linkVisit && visit ? visit : undefined,
      );
      if (result.needsEmailConfirmation) setSuccess(true);
      else
        navigate(invitationState ? returnPath : "/onboarding", {
          replace: true,
        });
    } catch (cause) {
      setError(
        authErrorMessage(
          cause,
          "Não foi possível criar sua conta. Confira os dados e tente novamente.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  if (success) {
    return (
      <AuthLayout
        eyebrow="CONFIRMAÇÃO DE E-MAIL"
        title="Confira sua caixa de entrada"
        description="Enviamos uma mensagem para o endereço informado. Confirme seu e-mail para liberar o acesso ao NEKA."
      >
        <div className="auth-notice" role="status">
          {invitationState
            ? "Depois de confirmar seu e-mail, volte a esta aba para aceitar o convite. Se precisar, abra novamente o link enviado pelo escritório."
            : "Verifique também as pastas de spam e promoções. Depois da confirmação, entre na sua conta para configurar o escritório."}
        </div>
        <Link
          className="auth-button auth-button-link"
          to="/entrar"
          state={invitationState}
          replace={Boolean(invitationState)}
        >
          Voltar para o login
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      eyebrow="COMECE A USAR O NEKA"
      title="Crie sua conta"
      description={
        invitationState
          ? "Cadastre o e-mail que recebeu o convite para entrar na equipe do escritório."
          : "Confirme seu e-mail e crie seu escritório para ativar 7 dias grátis, sem cartão. Um teste por titular e escritório elegível."
      }
    >
      <form
        className="auth-form"
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <label className="auth-field">
          <span>Nome completo</span>
          <input
            autoComplete="name"
            required
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            placeholder="Seu nome"
          />
        </label>
        <label className="auth-field">
          <span>E-mail</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="nome@escritorio.com.br"
          />
        </label>
        <NewPasswordField
          label="Senha"
          value={password}
          onChange={setPassword}
        />
        <label className="auth-field">
          <span>Confirme sua senha</span>
          <input
            type="password"
            autoComplete="new-password"
            required
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder="Digite a senha novamente"
          />
        </label>
        <label className="auth-consent">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
          />
          <span>
            Li e aceito{" "}
            <a
              href={import.meta.env.VITE_TERMS_URL || "/termos.html"}
              target="_blank"
              rel="noreferrer"
            >
              os Termos de Uso
            </a>{" "}
            e estou ciente da{" "}
            <a
              href={import.meta.env.VITE_PRIVACY_URL || "/privacidade.html"}
              target="_blank"
              rel="noreferrer"
            >
              Política de Privacidade
            </a>
            .
          </span>
        </label>
        {visit && (
          <label className="auth-consent">
            <input
              type="checkbox"
              checked={linkVisit}
              onChange={(e) => setLinkVisit(e.target.checked)}
            />
            <span>
              Permito associar a origem da visita ao cadastro, teste, primeiro
              uso e assinatura para medir campanhas. Opcional.
            </span>
          </label>
        )}
        {error && (
          <p className="auth-form-error" role="alert">
            {error}
          </p>
        )}
        <button className="auth-button" type="submit" disabled={busy}>
          {busy ? "Criando conta…" : "Criar conta"}
        </button>
      </form>
      <OAuthButtons visit={linkVisit ? visit : null} />
      <p className="auth-switch">
        Já tem uma conta?{" "}
        <Link
          to="/entrar"
          state={invitationState}
          replace={Boolean(invitationState)}
        >
          Entrar
        </Link>
      </p>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const {
    sendPasswordReset,
    user,
    loading,
    isConfigured,
    initializationError,
  } = useAuth();
  const { invitationState } = useAuthReturn();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (loading) return <AuthLoading />;
  if (user) return <Navigate to="/" replace />;
  if (!isConfigured) return <AuthNotConfigured />;
  if (initializationError) return <AuthInitializationFailure />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Informe um e-mail válido.");
      return;
    }
    setBusy(true);
    try {
      await sendPasswordReset(parsed.data);
      setSent(true);
    } catch {
      setError(
        "Não foi possível processar a solicitação agora. Tente novamente mais tarde.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="RECUPERAÇÃO DE ACESSO"
      title="Recupere sua senha"
      description="Informe o e-mail associado à sua conta para receber as instruções."
    >
      {sent ? (
        <p className="auth-notice" role="status">
          Se houver uma conta associada a esse endereço, você receberá um link
          para redefinir a senha. Verifique também a caixa de spam.
        </p>
      ) : (
        <form
          className="auth-form"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <label className="auth-field">
            <span>E-mail</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nome@escritorio.com.br"
              required
            />
          </label>
          {error && (
            <p className="auth-form-error" role="alert">
              {error}
            </p>
          )}
          <button className="auth-button" type="submit" disabled={busy}>
            {busy ? "Enviando…" : "Enviar instruções"}
          </button>
        </form>
      )}
      <p className="auth-switch">
        <Link
          to="/entrar"
          state={invitationState}
          replace={Boolean(invitationState)}
        >
          Voltar para o login
        </Link>
      </p>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const {
    user,
    loading,
    isConfigured,
    initializationError,
    isPasswordRecovery,
    updatePassword,
  } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  if (loading) return <AuthLoading />;
  if (!isConfigured) return <AuthNotConfigured />;
  if (initializationError) return <AuthInitializationFailure />;
  // Após a atualização bem-sucedida, o AuthProvider encerra o estado de
  // recuperação. A confirmação local deve continuar visível até o usuário
  // escolher continuar; caso contrário, a tela pareceria um link expirado.
  if (!user || (!isPasswordRecovery && !success)) {
    return (
      <AuthLayout
        eyebrow="LINK DE RECUPERAÇÃO"
        title="Link indisponível"
        description="O link pode ter expirado ou já ter sido utilizado. Solicite uma nova recuperação de senha."
      >
        <Link className="auth-button auth-button-link" to="/recuperar-senha">
          Solicitar novo link
        </Link>
      </AuthLayout>
    );
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setError(null);
    const schema = z
      .object({
        password: passwordSchema(user.email),
        confirmation: z.string(),
      })
      .refine((value) => value.password === value.confirmation, {
        path: ["confirmation"],
        message: "As senhas não coincidem.",
      });
    const parsed = schema.safeParse({ password, confirmation });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Confira a nova senha.");
      return;
    }
    setBusy(true);
    try {
      const problem =
        (await checkPasswordList(parsed.data.password)) ??
        (form.isConnected ? await checkBreach(parsed.data.password) : null);
      if (!form.isConnected) return;
      if (problem) {
        setError(problem);
        return;
      }
      await updatePassword(parsed.data.password);
      setSuccess(true);
    } catch (cause) {
      setError(
        authErrorMessage(
          cause,
          "Não foi possível redefinir a senha. Solicite um novo link.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="NOVA SENHA"
      title="Defina uma nova senha"
      description="Escolha uma senha forte para proteger sua conta."
    >
      {success ? (
        <>
          <p className="auth-notice" role="status">
            Sua senha foi atualizada. Você já pode continuar para o NEKA.
          </p>
          <button
            className="auth-button"
            onClick={() => navigate("/", { replace: true })}
          >
            Continuar
          </button>
        </>
      ) : (
        <form
          className="auth-form"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <NewPasswordField
            label="Nova senha"
            value={password}
            onChange={setPassword}
          />
          <label className="auth-field">
            <span>Confirme a nova senha</span>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              required
            />
          </label>
          {error && (
            <p className="auth-form-error" role="alert">
              {error}
            </p>
          )}
          <button className="auth-button" type="submit" disabled={busy}>
            {busy ? "Salvando…" : "Redefinir senha"}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}

export function AuthCallbackPage() {
  const {
    user,
    loading,
    initializationError,
    isConfigured,
    isPasswordRecovery,
  } = useAuth();
  const navigate = useNavigate();
  const [urlError] = useState(() => {
    const search = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    return [search, hash].some(
      (params) =>
        params.has("error") ||
        params.has("error_code") ||
        params.has("error_description"),
    );
  });

  useEffect(() => {
    if (!loading && user && !initializationError && !urlError) {
      navigate(isPasswordRecovery ? "/redefinir-senha?flow=recovery" : "/", {
        replace: true,
      });
    }
  }, [
    initializationError,
    isPasswordRecovery,
    loading,
    navigate,
    urlError,
    user,
  ]);

  if (loading) return <AuthLoading />;
  if (!isConfigured || initializationError || urlError) {
    return (
      <AuthLayout
        eyebrow="AUTENTICAÇÃO"
        title="Não foi possível concluir"
        description="O link pode ter expirado ou o provedor não conseguiu validar o acesso."
      >
        <p className="auth-notice auth-notice-error">
          Solicite um novo link ou tente entrar novamente.
        </p>
        <Link className="auth-button auth-button-link" to="/entrar">
          Ir para o login
        </Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout
      eyebrow="AUTENTICAÇÃO"
      title="Acesso confirmado"
      description="Se você acabou de confirmar seu e-mail, entre para continuar a configuração do seu escritório."
    >
      <Link className="auth-button auth-button-link" to="/entrar">
        Continuar para o login
      </Link>
    </AuthLayout>
  );
}
