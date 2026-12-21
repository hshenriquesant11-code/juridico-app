/** Save in the current tab only while its authorizing context is still active. */
export async function saveDocumentDownload(
  signedUrl: string,
  name: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const response = await fetch(signedUrl, {
    signal,
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  signal?.throwIfAborted();
  if (!response.ok) throw new Error("Não foi possível baixar o documento.");
  const bytes = await response.blob();
  signal?.throwIfAborted();

  const url = URL.createObjectURL(bytes);
  const anchor = document.createElement("a");
  const release = () => {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", release);
    URL.revokeObjectURL(url);
  };
  const timer = window.setTimeout(release, 60_000);
  signal?.addEventListener("abort", release, { once: true });
  try {
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
  }
}
