import { afterEach, expect, it, vi } from "vitest";
import { saveDocumentDownload } from "../features/documents/saveDocumentDownload";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("salva bytes como arquivo sem abrir popup e libera o blob", async () => {
  vi.useFakeTimers();
  const bytes = new Blob(["SYNTHETIC PDF"], { type: "application/pdf" });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, blob: async () => bytes }),
  );
  const create = vi.fn(() => "blob:synthetic");
  const revoke = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: create, revokeObjectURL: revoke });
  const clicks: { name: string; target: string; href: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push({ name: this.download, target: this.target, href: this.href });
  });
  await saveDocumentDownload("https://example.invalid/signed", "qa.pdf");
  expect(create).toHaveBeenCalledWith(bytes);
  expect(clicks).toEqual([
    { name: "qa.pdf", target: "", href: "blob:synthetic" },
  ]);
  expect(document.querySelector("a[download]")).toBeNull();
  vi.advanceTimersByTime(60_000);
  expect(revoke).toHaveBeenCalledWith("blob:synthetic");
});
it("nao inicia download quando o link expirou", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => undefined);
  await expect(
    saveDocumentDownload("https://example.invalid/expired", "qa.pdf"),
  ).rejects.toThrow("Não foi possível baixar");
  expect(click).not.toHaveBeenCalled();
});
