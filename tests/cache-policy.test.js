import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Cache de arquivos do aplicativo", () => {
  it("revalida assets para que uma resposta SPA antiga não fique imutável", () => {
    const headers = readFileSync("public/_headers", "utf8");
    const rule = headers.match(/^\/assets\/\*\s*\n((?:[ \t]+[^\n]+\n?)+)/m);
    expect(rule?.[1]).toMatch(/Cache-Control:\s*no-cache/i);
    expect(rule?.[1]).not.toMatch(/immutable|max-age\s*=\s*31536000/i);
    expect(headers).toMatch(/X-Content-Type-Options:\s*nosniff/i);
  });
});
