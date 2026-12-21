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

it("descarta bytes recebidos depois de perder o acesso e impede o clique", async () => {
  const controller = new AbortController();
  const fakeFetch = vi.fn().mockResolvedValue({
    ok: true,
    blob: async () => {
      controller.abort();
      return new Blob(["arquivo fictício"]);
    },
  });
  vi.stubGlobal("fetch", fakeFetch);
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => undefined);
  const create = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: create });
  const url = "https://example.invalid/test";
  await expect(
    saveDocumentDownload(url, "arquivo.pdf", controller.signal),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(fakeFetch).toHaveBeenCalledWith(
    url,
    expect.objectContaining({
      signal: controller.signal,
      cache: "no-store",
      referrerPolicy: "no-referrer",
      credentials: "omit",
    }),
  );
  expect(create).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
});

it("libera imediatamente o blob ao deixar o escritório", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue({ ok: true, blob: async () => new Blob(["teste"]) }),
  );
  const revoke = vi.fn();
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:doc",
    revokeObjectURL: revoke,
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    () => undefined,
  );
  await saveDocumentDownload(
    "https://example.invalid/signed",
    "arquivo.pdf",
    controller.signal,
  );
  controller.abort();
  expect(revoke).toHaveBeenCalledWith("blob:doc");
  vi.advanceTimersByTime(60_000);
  expect(revoke).toHaveBeenCalledTimes(1);
});
