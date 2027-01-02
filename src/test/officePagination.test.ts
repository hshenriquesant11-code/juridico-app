import { expect, it, vi } from "vitest";
import {
  getLeads,
  getClients,
  getCases,
} from "../repositories/operationalRepository";
import { getCaseDocuments } from "../repositories/documentRepository";
const from = vi.hoisted(() => vi.fn());
vi.mock("../lib/supabase/client", () => ({ supabase: { from } }));
for (const get of [getLeads, getClients, getCases, getCaseDocuments]) {
  it.each([0, 500, 1001, -1])(
    "consulta " + get.name + " por escritório sem truncar lotes de %i",
    async (total) => {
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        range: vi.fn((a: number, b: number) => {
          if (total === -1 && a > 0)
            return { data: null, error: { message: "erro" } };
          return {
            data: Array.from(
              { length: Math.min(b + 1, total === -1 ? 501 : total) - a },
              (_, i) => ({ id: a + i }),
            ),
            error: null,
          };
        }),
      };
      from.mockReturnValue(query);
      if (total === -1) await expect(get("org")).rejects.toThrow();
      else
        expect((await get("org")).map((row) => row.id)).toEqual(
          Array.from({ length: total }, (_, i) => i),
        );
      query.range.mock.calls.forEach(([a, b], i) =>
        expect([a, b]).toEqual([500 * i, 500 * i + 499]),
      );
      expect(query.eq).toHaveBeenCalledWith("organization_id", "org");
      if (get === getCaseDocuments)
        expect(query.eq).toHaveBeenCalledWith("status", "available");
      expect(query.order).toHaveBeenCalledWith("id");
    },
  );
}
