import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  confine,
  covers,
  intersects,
  pathPoint,
  roam,
  walkDuration,
} from "./roam";

describe("Percurso livre da NIA", () => {
  let character: HTMLButtonElement;
  let walker: HTMLElement;
  let dispose: () => void;
  const point = () => character.style.transform;
  const drag = (type: string, x: number, y: number) =>
    character.dispatchEvent(
      new PointerEvent(type, {
        clientX: x,
        clientY: y,
        pointerId: 5,
        isPrimary: true,
        button: 0,
      }),
    );

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.6);
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(
      960,
    );
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(
      640,
    );
    document.body.innerHTML =
      '<main id="main-content"><div class="nia-home"></div><div class="day-focus"><button>Agendar</button></div></main><button class="nia-companion"><nia-walk></nia-walk></button>';
    character = document.querySelector<HTMLButtonElement>(".nia-companion")!;
    walker = character.querySelector("nia-walk")!;
    character.setPointerCapture = vi.fn();
    vi.spyOn(character, "offsetWidth", "get").mockReturnValue(80);
    vi.spyOn(character, "offsetHeight", "get").mockReturnValue(70);
    const rect = (q: string, x: number, y: number, w: number, h: number) =>
      vi
        .spyOn(document.querySelector(q)!, "getBoundingClientRect")
        .mockReturnValue(new DOMRect(x, y, w, h));
    rect(".nia-home", 40, 50, 80, 76);
    rect(".day-focus", 380, 420, 460, 180);
    rect("main button", 420, 480, 180, 50);
    dispose = roam(walker);
  });
  afterEach(() => {
    dispose();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });
  it("conserva a posição na tela, mantém o passo linear e protege as ações", () => {
    const origin = { x: 10, y: 400 },
      dest = { x: 400, y: 100 };
    expect(pathPoint(origin, dest, 0)).toEqual(origin);
    expect(pathPoint(origin, dest, 1)).toEqual(dest);
    expect(pathPoint(origin, dest, 0.5)).toEqual({ x: 205, y: 250 });
    expect(confine({ x: 989, y: -30 }, 60, 55, 320, 760)).toEqual({
      x: 260,
      y: 0,
    });
    expect(covers(origin, 80, 70, new DOMRect(90, 410, 48, 40))).toBe(true);
    expect(covers(dest, 80, 70, new DOMRect(90, 410, 48, 40))).toBe(false);
  });
  it("mantém os 52 pixels do sprite por segundo inclusive em telas largas", () => {
    expect(walkDuration(52, 56)).toBe(1000);
    expect(walkDuration(65, 70)).toBe(1000);
    expect(walkDuration(1300, 70)).toBe(20000);
    const positions: number[] = [];
    walker.addEventListener("nia-step", (e) =>
      positions.push(Math.abs((e as CustomEvent<number>).detail)),
    );
    vi.advanceTimersByTime(3300);
    expect(positions.at(-1)).toBeGreaterThan(102);
    expect(positions.at(-1)).toBeLessThanOrEqual(104);
  });
  it("detecta obstáculos estreitos em trajetos longos nos dois sentidos", () => {
    const a = { x: 0, y: 168 },
      b = { x: 1280, y: 168 },
      r = new DOMRect(539, 149, 2, 36);
    expect(intersects(a, b, 64, 56, r)).toBe(true);
    expect(intersects(b, a, 64, 56, r)).toBe(true);
    expect(intersects({ ...a, y: 28 }, { ...b, y: 28 }, 64, 56, r)).toBe(false);
  });
  it("sai do painel, faz passos em direção ao calendário, reage e pode ser chamada de volta", () => {
    const origin = point(),
      steps = vi.fn(),
      cues: string[] = [];
    walker.addEventListener("nia-step", steps);
    walker.addEventListener("nia-cue", (ev) =>
      cues.push((ev as CustomEvent<string>).detail),
    );
    vi.advanceTimersByTime(15500);
    expect(steps.mock.calls.length).toBeGreaterThan(10);
    expect(point()).not.toEqual(origin);
    expect(cues).toContain("day");
    expect(character).not.toHaveAttribute("data-yield");
    walker.dispatchEvent(new CustomEvent("nia-call"));
    vi.advanceTimersByTime(14500);
    expect(point()).toEqual(origin);
    expect(cues.at(-1)).toBe("hello");
  });
  it("aproxima-se do alvo de orientação sem cobrir o botão", () => {
    const cues: string[] = [];
    walker.addEventListener("nia-cue", (e) =>
      cues.push((e as CustomEvent<string>).detail),
    );
    walker.dispatchEvent(
      new CustomEvent("nia-guide", {
        detail: document.querySelector("main button"),
      }),
    );
    vi.advanceTimersByTime(9000);
    expect(cues).toContain("guide");
    expect(character).not.toHaveAttribute("data-yield");
  });
  it("arrastar não abre a conversa e ela não rouba o clique sobre uma ação", () => {
    const click = vi.fn();
    character.addEventListener("click", click);
    drag("pointerdown", 55, 65);
    drag("pointermove", 470, 495);
    drag("pointerup", 470, 495);
    character.dispatchEvent(new MouseEvent("click", { detail: 1 }));
    expect(click).not.toHaveBeenCalled();
    expect(character).toHaveAttribute("data-yield");
    vi.advanceTimersByTime(4800);
    expect(character).not.toHaveAttribute("data-yield");
    character.click();
    expect(click).toHaveBeenCalledOnce();
  });
  it("suspende o percurso em diálogos e volta após fechá-los", async () => {
    const origin = point();
    const modal = document.createElement("dialog");
    modal.setAttribute("open", "");
    document.querySelector("main")!.append(modal);
    await Promise.resolve();
    vi.advanceTimersByTime(8000);
    expect(point()).toEqual(origin);
    expect(walker).toHaveAttribute("paused");
    modal.remove();
    await Promise.resolve();
    vi.advanceTimersByTime(5500);
    expect(walker).not.toHaveAttribute("paused");
    expect(point()).not.toEqual(origin);
  });
  it("aceita as setas e interrompe todo o trajeto ao desmontar", () => {
    const origin = point();
    character.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(point()).not.toEqual(origin);
    const value = point();
    dispose();
    walker.dispatchEvent(new CustomEvent("nia-call"));
    vi.advanceTimersByTime(40000);
    expect(point()).toEqual(value);
    expect(character).not.toHaveAttribute("data-positioned");
  });
});
