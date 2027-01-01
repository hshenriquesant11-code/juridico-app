import { render, fireEvent, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { FounderPilot } from "../features/workspace/FounderPilot";
it("isola os códigos do piloto e reabre a revisão ao mudar a etapa", () => {
  const { unmount } = render(<FounderPilot scope="test" />);
  fireEvent.click(screen.getByText(/Adicionar escritório/));
  const box = screen.getByLabelText("Revisado E01");
  fireEvent.click(box);
  fireEvent.change(screen.getByLabelText("Etapa de E01"), {
    target: { value: "2" },
  });
  expect(box).not.toBeChecked();
  fireEvent.click(screen.getByText(/Convidado · 0/));
  expect(screen.queryByText("E01")).toBeNull();
  unmount();
  const other = render(<FounderPilot scope="other" />);
  expect(screen.queryByText("E01")).toBeNull();
  other.unmount();
  render(<FounderPilot scope="test" />);
  expect(screen.getByLabelText("Etapa de E01")).toHaveValue("2");
  localStorage.removeItem("neka:piloto:v1:test");
});
