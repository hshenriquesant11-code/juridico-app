import { useState, useId } from "react";

import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { contextGuides } from "./contextGuide";
import "./contextHelp.css";

export function AccessGuide() {
  const { pathname } = useLocation();
  const guide = contextGuides[pathname];
  return guide && import.meta.env.VITE_NIA_ENABLED !== "false" ? (
    <details className="nia-access" key={pathname}>
      <summary>✦ NIA · {guide.question}</summary>
      <p>{guide.answer}</p>
    </details>
  ) : null;
}

function Tip({ answer }: { answer: string }) {
  const [expanded, set] = useState(false);
  const id = useId();
  return (
    <span className="nia-tip">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={() => set(!expanded)}
      >
        <span aria-hidden="true">✦ </span>
        {expanded ? "Ocultar orientação" : "NIA · O que faço agora?"}
      </button>
      {expanded && <span id={id}>{answer}</span>}
    </span>
  );
}
// Use only predefined markers. Never inspect alert text, file names or input values.
export function RecoveryGuide({
  target,
  answer,
}: {
  target: HTMLElement | null;
  answer?: string;
}) {
  const { key } = useLocation();
  return target && answer
    ? createPortal(<Tip key={key + answer} answer={answer} />, target)
    : null;
}
