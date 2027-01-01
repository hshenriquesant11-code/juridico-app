import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { roam } from "../features/nia/roam";

describe("NIA 1.4 • passos e foco", () => {
  let actor: HTMLElement,
    body: HTMLElement,
    editor: HTMLTextAreaElement,
    dispose: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.65);
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(
      960,
    );
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(
      650,
    );
    document.body.innerHTML =
      '<main id="main-content"><textarea></textarea></main><button class="nia-companion"><nia-walk></nia-walk><svg><g data-leg="0"></g><g data-leg="1"></g></svg></button>';
    actor = document.querySelector("nia-walk")!;
    body = actor.parentElement!;
    editor = document.querySelector("textarea")!;
    vi.spyOn(body, "offsetWidth", "get").mockReturnValue(80);
    vi.spyOn(body, "offsetHeight", "get").mockReturnValue(70);
    vi.spyOn(editor, "getBoundingClientRect").mockReturnValue(
      new DOMRect(780, 475, 160, 80),
    );
    dispose = roam(actor);
  });
  afterEach(() => {
    dispose();
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.replaceChildren();
  });
  it("alterna as duas pernas na tela sem depender do canvas", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 125; i++) {
      vi.advanceTimersByTime(20);
      if (!body.hasAttribute("data-walking")) continue;
      const transforms = Array.from(
        body.querySelectorAll("[data-leg]"),
        (leg) => leg.getAttribute("transform") || "",
      );
      seen.add(transforms.join(" "));
    }
    expect(seen.size).toBeGreaterThan(10);
    expect(
      [...seen].some(
        (x) =>
          x.startsWith("translate(0 0) rotate(-") &&
          x.includes("translate(4 0) rotate(3"),
      ),
    ).toBe(true);
    expect(
      [...seen].some(
        (x) =>
          x.startsWith("translate(0 0) rotate(3") &&
          x.includes("translate(4 0) rotate(-"),
      ),
    ).toBe(true);
  });
  it("cede os cliques durante a rolagem e recupera o controle ao parar", () => {
    window.dispatchEvent(new Event("scroll"));
    expect(body).toHaveAttribute("data-scrolling");
    vi.advanceTimersByTime(160);
    expect(body).not.toHaveAttribute("data-scrolling");
  });
  it("afasta-se do editor, espera o fim da digitação e volta a passear", () => {
    const initial = body.style.transform;
    editor.focus();
    vi.advanceTimersByTime(4300);
    const resting = body.style.transform;
    expect(resting).not.toEqual(initial);
    vi.advanceTimersByTime(16000);
    expect(body.style.transform).toEqual(resting);
    editor.blur();
    vi.advanceTimersByTime(5500);
    expect(body.style.transform).not.toEqual(resting);
  });
  it("sincroniza os passos com o deslocamento e comemora uma conclusão confirmada", () => {
    const steps: number[] = [],
      reactions: string[] = [];
    actor.addEventListener("nia-step", (e) =>
      steps.push((e as CustomEvent<number>).detail),
    );
    actor.addEventListener("nia-cue", (e) =>
      reactions.push((e as CustomEvent<string>).detail),
    );
    vi.advanceTimersByTime(1900);
    expect(steps.length).toBeGreaterThan(10);
    expect(
      steps.every((x, i) => !i || Math.abs(x) >= Math.abs(steps[i - 1])),
    ).toBe(true);
    expect(reactions).not.toContain("saved");
    window.dispatchEvent(new Event("neka:task-completed"));
    expect(reactions.at(-1)).toBe("saved");
    expect(body).not.toHaveAttribute("data-walking");
    const count = steps.length;
    vi.advanceTimersByTime(1800);
    expect(steps).toHaveLength(count);
  });
});
