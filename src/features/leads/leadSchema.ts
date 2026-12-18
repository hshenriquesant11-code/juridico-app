import { z } from "zod";
import { benefitTypes } from "../../types/benefits";

// Assunto inicial do contato, independente das áreas ativas para abrir casos.
export const leadSubjects = [
  "Previdenciário",
  "Trabalhista",
  "Cível",
  "Família e Sucessões",
  "Consumidor",
  "Empresarial",
  "Tributário",
  "Criminal",
  "Imobiliário",
  "Administrativo",
  "Outro assunto",
  "A definir",
] as const;

export const leadOrigins = ["Indicação", "Site", "Instagram", "Outro"] as const;

/**
 * Validação do cadastro de lead.
 *
 * Propositalmente NÃO coleta CPF: a especificação proíbe gravar CPF real sem
 * criptografia autenticada e chave HMAC configuradas (Sprint 2/3).
 */
export const leadSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(3, "Informe o nome completo.")
      .max(120, "O nome pode ter no máximo 120 caracteres."),
    phone: z
      .string()
      .trim()
      .max(24, "Use até 24 caracteres para o telefone.")
      .refine(
        (value) => !value || /^\d{10,11}$/.test(value.replace(/\D/g, "")),
        "Informe um telefone com DDD (10 ou 11 dígitos).",
      ),
    email: z.union([
      z.literal(""),
      z.email("Informe um e-mail válido.").max(254),
    ]),
    benefit: z.enum([...leadSubjects, ...benefitTypes], {
      error: "Selecione o assunto do atendimento.",
    }),
    origin: z.enum(leadOrigins, { error: "Selecione a origem do contato." }),
    notes: z
      .string()
      .max(500, "As observações podem ter no máximo 500 caracteres."),
  })
  .refine((values) => !!(values.phone || values.email), {
    when: ({ value }) =>
      z.object({ phone: z.string(), email: z.string() }).safeParse(value)
        .success,
    path: ["phone"],
    message: "Informe um telefone com DDD ou um e-mail para retorno.",
  });

export type LeadFormValues = z.infer<typeof leadSchema>;
