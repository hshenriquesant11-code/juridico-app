import { expect, it, vi, beforeEach } from "vitest";
import {
  updateTaskDueDate,
  deleteTask,
  updateTaskStatus,
  createTask,
} from "../repositories/operationalRepository";

const result = vi.hoisted(() => ({
  data: null as { id: string; organization_id?: string } | null,
  error: null,
}));
const calls = vi.hoisted(() => [] as unknown[][]);
vi.mock("../lib/supabase/client", () => ({
  supabase: {
    from: () => ({
      select(...args: unknown[]) {
        calls.push(["select", ...args]);
        return this;
      },
      update(...args: unknown[]) {
        calls.push(["update", ...args]);
        return this;
      },
      insert() {
        return this;
      },
      delete() {
        return this;
      },
      eq(...args: unknown[]) {
        calls.push(["eq", ...args]);
        return this;
      },
      is(...args: unknown[]) {
        calls.push(["is", ...args]);
        return this;
      },
      in(...args: unknown[]) {
        calls.push(["in", ...args]);
        return this;
      },
      single() {
        return Promise.resolve(result);
      },
    }),
  },
}));
beforeEach(() => {
  result.data = null;
  calls.length = 0;
});
it("não anuncia sucesso por uma escrita sem linha autorizada ou fora do escritório", async () => {
  await expect(updateTaskStatus("org", "t", "completed")).rejects.toThrow(
    /confirmar/,
  );
  await expect(deleteTask("org", "t")).rejects.toThrow(/confirmar/);
  await expect(
    updateTaskDueDate("org", "t", null, "2027-01-01"),
  ).rejects.toThrow(/confirmar/);
  result.data = { id: "t", organization_id: "outra" };
  await expect(createTask("org", { title: "Exemplo" })).rejects.toThrow(
    /confirmar/,
  );
});
it("reprograma apenas pendências do escritório ativo, se o vencimento original continua o mesmo", async () => {
  result.data = { id: "t" };
  await updateTaskDueDate("org", "t", "2027-01-01", "2027-01-02");
  expect(calls).toEqual([
    ["update", { due_date: "2027-01-02" }],
    ["eq", "organization_id", "org"],
    ["eq", "id", "t"],
    ["in", "status", ["pending", "in_progress"]],
    ["eq", "due_date", "2027-01-01"],
    ["select", "id"],
  ]);
  calls.length = 0;
  await updateTaskDueDate("org", "t", null, "2027-01-01");
  expect(calls).toContainEqual(["is", "due_date", null]);
});
