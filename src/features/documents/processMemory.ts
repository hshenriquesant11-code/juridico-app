import { z } from "zod";
import { supabase } from "../../lib/supabase/client";
import type { Focus } from "./dossier";

const excerpt = z.object({
  file: z.string().min(1).max(255),
  page: z.number().int().min(1).max(600),
  text: z.string().min(1).max(1500),
  ocr: z.boolean(),
});
const payload = z.object({
  note: z.string().max(2000),
  quotes: z.array(excerpt).max(12),
  questions: z.array(z.string().max(240)).max(8),
  focus: z
    .object({
      terms: z.array(z.string().max(240)).max(8),
      intent: z.string().max(60),
    })
    .optional(),
  savedAt: z.iso.datetime(),
});
const record = z.object({ revision: z.uuid(), payload });
export type Archive = z.infer<typeof record>;
export type Clip = z.infer<typeof excerpt>;
export type Scope = {
  organization_id: string;
  user_id: string;
  case_id: string;
};
export type DraftData = {
  note: string;
  quotes: Clip[];
  questions: string[];
  focus?: Focus;
};
export function buildPayload(input: DraftData) {
  // File letters and ordinals are only meaningful while this exact dossier is open.
  const { focus } = input;
  return payload.parse({
    ...input,
    focus: focus?.terms.length
      ? { terms: focus.terms, intent: focus.intent }
      : undefined,
    savedAt: new Date().toISOString(),
  });
}
function table() {
  if (!supabase) throw Error();
  return supabase.from("nia_case_memory");
}
const fields = "revision,payload";
export async function readMemory(scope: Scope, signal: AbortSignal) {
  const { data, error } = await table()
    .select(fields)
    .match(scope)
    .abortSignal(signal)
    .maybeSingle();
  if (error) throw Error();
  return data ? record.parse(data) : null;
}
export async function saveMemory(
  scope: Scope,
  input: DraftData,
  revision?: string,
) {
  const payload = buildPayload(input);
  const cmd = revision
    ? table()
        .update({ payload, revision: crypto.randomUUID() })
        .match({ ...scope, revision })
    : table().insert({ ...scope, payload });
  const { data, error } = await cmd.select(fields).single();
  if (error || !data) throw Error();
  return record.parse(data);
}
export async function deleteMemory(scope: Scope, revision: string) {
  const { error, data } = await table()
    .delete()
    .match({ ...scope, revision })
    .select("revision")
    .single();
  if (error || data?.revision !== revision) throw Error();
}
