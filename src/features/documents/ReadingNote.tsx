import { reading } from "./reading";

export function ReadingNote({ text }: { text: string }) {
  const r = reading(text);
  if (!r.label && !r.condition) return null;
  return (
    <aside className="nd-reading">
      <strong>{r.label || "Ressalva"}</strong>
      {r.condition && r.label && <span>Com condição ou ressalva</span>}
      {r.actor && <span>Parte mencionada · {r.actor}</span>}
      {r.duration && <span>Período citado · {r.duration}</span>}
      {r.check && <small>{r.check}</small>}
      {r.duration && (
        <small>Confira o marco inicial e a contagem no ato original.</small>
      )}
    </aside>
  );
}
