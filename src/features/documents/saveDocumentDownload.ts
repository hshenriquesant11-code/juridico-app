/** Download in the current document, avoiding an asynchronous popup. */
export async function saveDocumentDownload(signedUrl: string, name: string) {
  const response = await fetch(signedUrl);
  if (!response.ok) throw new Error("Não foi possível baixar o documento.");
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
