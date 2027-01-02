import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Icon, type IconName } from "../components/ui/Icon";
import { iconPaths } from "../components/ui/iconPaths";
it.each([16, 24])(
  "ícones distintos, decorativos e sem foco a %i px",
  (size) => {
    const names = Object.keys(iconPaths) as IconName[];
    const { container } = render(
      <>
        {names.map((name) => (
          <Icon key={name} name={name} size={size} />
        ))}
      </>,
    );
    const nodes = Array.from(container.querySelectorAll("svg"));
    expect(nodes).toHaveLength(names.length);
    expect(
      new Set(
        nodes.map((node) => node.querySelector("path")?.getAttribute("d")),
      ).size,
    ).toBe(names.length);
    nodes.forEach((node) => {
      expect(node).toHaveAttribute("width", String(size));
      expect(node).toHaveAttribute("aria-hidden", "true");
      expect(node).toHaveAttribute("focusable", "false");
    });
  },
);
