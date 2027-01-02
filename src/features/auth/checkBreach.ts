const unavailable =
  "Não foi possível consultar a lista de vazamentos. Tente enviar novamente em instantes.";
const compromised =
  "Essa senha apareceu em vazamentos. Escolha uma senha diferente e exclusiva.";

// Use the range protocol only on submit, never while typing or signing in.
// SHA-1 is solely the identifier required by Pwned Passwords, not a stored credential.
export async function checkBreach(value: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const bytes = await crypto.subtle.digest(
      "SHA-1",
      new TextEncoder().encode(value),
    );
    const hash = Array.from(new Uint8Array(bytes), (x) =>
      x.toString(16).padStart(2, "0"),
    )
      .join("")
      .toUpperCase();
    const result = await fetch(
      "https://api.pwnedpasswords.com/range/" + hash.slice(0, 5),
      {
        method: "GET",
        headers: { "Add-Padding": "true" },
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      },
    );
    if (result.status !== 200) return unavailable;
    const text = await result.text();
    const lines = text.trimEnd().split(/\r?\n/);
    // Padded ranges contain at least 800 records. A blank or incomplete
    // response must never be mistaken for a successful negative result.
    if (controller.signal.aborted || lines.length < 800) return unavailable;
    const suffix = hash.slice(5);
    let valid = false;
    for (const line of lines) {
      const match = /^([A-F0-9]{35}):([0-9]+)$/i.exec(line);
      if (!match) return unavailable;
      if (Number(match[2]) === 0) continue;
      valid = true;
      if (match[1].toUpperCase() === suffix) return compromised;
    }
    return valid ? null : unavailable;
  } catch {
    return unavailable;
  } finally {
    clearTimeout(timer);
  }
}
