import { zodResolver } from "@hookform/resolvers/zod";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { benefitTypes } from "../../types/benefits";
import { createLead } from "../../repositories/operationalRepository";
import {
  leadOrigins,
  leadSubjects,
  leadSchema,
  type LeadFormValues,
} from "./leadSchema";

const fieldClass =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 aria-[invalid=true]:border-red-500";

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-slate-700">
        {label}
      </label>
      {children}
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-1 text-xs text-red-600"
        >
          {error}
        </p>
      )}
    </div>
  );
}

export function NewLeadPage() {
  const { organization } = useOrganization();
  const fromList = useLocation().state?.source === "leads";
  const organizationId = organization?.id ?? "";
  const queryClient = useQueryClient();
  const [savedName, setSavedName] = useState<string | null>(null);
  const createMutation = useMutation({
    mutationFn: (values: LeadFormValues) =>
      createLead(organizationId, {
        name: values.name,
        phone: values.phone,
        email: values.email,
        benefit_interest: values.benefit,
        origin: values.origin,
        notes: values.notes,
      }),
    onSuccess: (_lead, values) => {
      void queryClient.invalidateQueries({
        queryKey: ["leads", organizationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["dashboard", organizationId],
      });
      setSavedName(values.name);
    },
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<LeadFormValues>({
    resolver: zodResolver(leadSchema),
    defaultValues: { name: "", phone: "", email: "", notes: "" },
  });

  const describe = (field: keyof LeadFormValues) =>
    errors[field] ? `${field}-error` : undefined;

  const onSubmit = (values: LeadFormValues) => {
    createMutation.mutate(values, { onSuccess: () => reset() });
  };

  if (savedName) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-8">
        <h1 className="text-xl font-bold text-slate-800">Lead cadastrado</h1>
        <p role="status" className="mt-2 max-w-xl text-sm text-slate-500">
          O registro de <strong>{savedName}</strong> foi salvo no banco do
          escritório.
        </p>
        <div className="mt-6 flex flex-wrap gap-4 text-sm font-semibold text-indigo-700">
          <button onClick={() => setSavedName(null)}>Cadastrar outro</button>
          <Link to="/leads">Ver leads</Link>
          <Link to="/">Voltar à visão geral</Link>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-2xl rounded-xl border border-slate-200 bg-white p-8">
      <h1 className="text-xl font-bold text-slate-800">Novo lead</h1>
      <p className="mt-1 text-sm text-slate-500">
        Informe um telefone ou e-mail para retorno. Registre apenas as
        informações administrativas necessárias.
      </p>

      <form
        className="mt-6 grid gap-4"
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        noValidate
      >
        <Field id="name" label="Nome completo" error={errors.name?.message}>
          <input
            id="name"
            className={fieldClass}
            autoComplete="off"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={describe("name")}
            {...register("name")}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="phone" label="Telefone" error={errors.phone?.message}>
            <input
              id="phone"
              type="tel"
              className={fieldClass}
              placeholder="(11) 99999-9999"
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={describe("phone")}
              {...register("phone")}
            />
          </Field>
          <Field id="email" label="E-mail" error={errors.email?.message}>
            <input
              id="email"
              type="email"
              className={fieldClass}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={describe("email")}
              {...register("email", { deps: "phone" })}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="benefit"
            label="Assunto do atendimento"
            error={errors.benefit?.message}
          >
            <select
              id="benefit"
              className={fieldClass}
              aria-invalid={Boolean(errors.benefit)}
              aria-describedby={describe("benefit")}
              {...register("benefit")}
            >
              <option value="">Selecione…</option>
              <optgroup label="Assuntos jurídicos">
                {leadSubjects.map((subject) => (
                  <option key={subject} value={subject}>
                    {subject}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Benefícios previdenciários">
                {benefitTypes.map((benefit) => (
                  <option key={benefit} value={benefit}>
                    {benefit}
                  </option>
                ))}
              </optgroup>
            </select>
          </Field>
          <Field id="origin" label="Origem" error={errors.origin?.message}>
            <select
              id="origin"
              className={fieldClass}
              aria-invalid={Boolean(errors.origin)}
              aria-describedby={describe("origin")}
              {...register("origin")}
            >
              <option value="">Selecione…</option>
              {leadOrigins.map((origin) => (
                <option key={origin} value={origin}>
                  {origin}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field
          id="notes"
          label="Observações administrativas"
          error={errors.notes?.message}
        >
          <textarea
            id="notes"
            rows={3}
            className={fieldClass}
            aria-invalid={Boolean(errors.notes)}
            aria-describedby={describe("notes")}
            {...register("notes")}
          />
          <p className="mt-1 text-xs text-amber-700">
            Não inclua CPF, NIT/PIS, senha gov.br, dados bancários, laudos ou
            informações de saúde.
          </p>
        </Field>

        {createMutation.error && (
          <p role="alert" className="text-sm text-red-700">
            Não foi possível salvar o contato. Confira os dados e tente
            novamente.
            <span data-nia-recovery="" />
          </p>
        )}

        <div className="flex items-center gap-4">
          <button
            type="submit"
            disabled={isSubmitting || createMutation.isPending}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {isSubmitting || createMutation.isPending
              ? "Salvando…"
              : "Salvar lead"}
          </button>
          <Link
            to={fromList ? "/leads" : "/"}
            className="text-sm font-semibold text-slate-500"
          >
            Cancelar
          </Link>
        </div>
      </form>
    </section>
  );
}
