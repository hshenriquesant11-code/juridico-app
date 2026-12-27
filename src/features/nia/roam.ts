// This module only measures visible rectangles. No document text, form values,
// or pointer history are read or stored. The character cannot operate controls.
type Point = { x: number; y: number };
type Stop = Point & { pose: string };
const actions =
  "button,a[href],input,textarea,select,summary,label,[role='button'],[contenteditable='true'],[tabindex='0']";
const destinations = [
  [".day-focus, .insights-schedule, .calendar-panel", "day"],
  [
    ".nia-launch, [data-nia='document-list'], [data-nia='document-search']",
    "help",
  ],
  [".tasks-panel, [data-nia='new-task'], [data-nia='task-title']", "draft"],
  [".feature-page h1, .insights-welcome, .nav-list", "hello"],
] as const;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function confine(
  p: Point,
  w: number,
  h: number,
  width: number,
  height: number,
) {
  return {
    x: Math.max(0, Math.min(p.x, width - w)),
    y: Math.max(0, Math.min(p.y, height - h)),
  };
}
export function covers(p: Point, w: number, h: number, rect: DOMRect) {
  return (
    p.x + w + 4 > rect.left &&
    p.x - 4 < rect.right &&
    p.y + h + 4 > rect.top &&
    p.y - 4 < rect.bottom
  );
}

// Place the feet on the chosen spot. Higher steps turn into a little hop,
// with zero vertical offset at both ends and a slower arrival.
export function pathPoint(a: Point, b: Point, t: number) {
  const u = t * t * (3 - 2 * t);
  const lift = Math.min(64, Math.abs(b.y - a.y) * 0.55, distance(a, b) * 0.21);
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u - 4 * u * (1 - u) * lift,
  };
}

export function roam(actor: HTMLElement) {
  const body = actor.parentElement!;
  const scope = new AbortController();
  const options = { signal: scope.signal };
  let w = 0,
    h = 0,
    width = 0,
    height = 0;
  let obstacles: DOMRect[] = [];
  let writing: DOMRect[] = [];
  let p: Point = { x: 0, y: 0 };
  let trip:
    { from: Point; to: Stop; start: number; duration: number } | undefined;
  let drag: { id: number; dx: number; dy: number; start: Point } | undefined;
  let moved = false;
  let timer = 0,
    frame = 0,
    refresh = 0,
    scrollEnd = 0;
  let turn = 0;
  let suspended = false;
  const fit = (pos: Point) => confine(pos, w, h, width, height);
  const blocked = (pos: Point) => obstacles.some((r) => covers(pos, w, h, r));
  const busy = (pos: Point) => writing.some((r) => covers(pos, w, h, r));
  const inside = (r: DOMRect) =>
    r.width > 0 &&
    r.height > 0 &&
    r.right > 0 &&
    r.left < width &&
    r.bottom > 0 &&
    r.top < height;
  function measure() {
    w = body.offsetWidth;
    h = body.offsetHeight;
    width = document.documentElement.clientWidth;
    height = document.documentElement.clientHeight;
    const rectangles = (selector: string) =>
      Array.from(document.querySelectorAll(selector))
        .filter((el) => el !== body)
        .map((el) => el.getBoundingClientRect())
        .filter(inside);
    obstacles = rectangles(actions);
    writing = rectangles(
      "h1,h2,h3,td,p,[role='alert'],[role='status'],.topbar,.nia-ask",
    );
  }
  function draw(pos: Point) {
    p = fit(pos);
    // Assign one numeric CSSOM property. No style string is injected into
    // the markup or interpreted from the page.
    body.style.transform =
      "translate3d(" + Math.round(p.x) + "px," + Math.round(p.y) + "px,0)";
    body.toggleAttribute("data-yield", !drag && blocked(p));
    body.toggleAttribute("data-muted", !drag && busy(p));
  }
  function cue(name: string) {
    actor.dispatchEvent(new CustomEvent("nia-cue", { detail: name }));
  }
  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    trip = undefined;
    body.removeAttribute("data-walking");
    delete actor.dataset.errand;
  }
  function plan(ms: number) {
    clearTimeout(timer);
    timer = window.setTimeout(explore, ms);
  }
  function walk(now: number) {
    if (!trip) return;
    if (h <= 0 || w <= 0) {
      stop();
      plan(1200);
      return;
    }
    const { from, to, start, duration } = trip;
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    draw(pathPoint(from, to, t));
    if (t < 1) {
      const side = to.x >= from.x ? 1 : -1;
      const stride = (distance(from, p) * 56) / h;
      actor.dispatchEvent(
        new CustomEvent("nia-step", { detail: side * stride }),
      );
      frame = requestAnimationFrame(walk);
    } else {
      stop();
      measure();
      draw(to);
      cue(to.pose);
      plan(blocked(p) ? 300 : 4800 + Math.random() * 4500);
    }
  }
  function travel(to: Stop) {
    stop();
    const duration = Math.min(4100, Math.max(480, distance(p, to) * 4.6));
    trip = { from: p, to, duration, start: performance.now() };
    body.setAttribute("data-walking", "");
    actor.dataset.errand = to.pose;
    frame = requestAnimationFrame(walk);
  }
  function explore() {
    if (suspended || drag) return;
    if (body.matches(":hover,:focus-visible") && !blocked(p)) {
      plan(1800);
      return;
    }
    measure();
    const points: Stop[] = [];
    function add(x: number, y: number, pose: string) {
      const q = fit({ x, y });
      if (distance(q, p) > Math.min(135, width / 3) && !blocked(q))
        points.push({ ...q, pose });
    }
    for (const [selector, pose] of destinations) {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      if (!rect || !inside(rect)) continue;
      for (const x of [
        rect.left - w - 10,
        rect.right + 10,
        rect.right - w - 12,
        rect.left + 12,
      ]) {
        add(x, rect.top - h - 6, pose);
        add(x, rect.bottom - h - 10, pose);
        add(x, rect.top + 8, pose);
      }
    }
    const clear = points.filter((q) => !busy(q));
    // Rotate between destinations and the full usable viewport, even on pages
    // that don't expose a guide anchor. A small amount of variation avoids loops.
    const stops: Stop[] = [];
    for (let i = 0; i < 32; i++) {
      const x =
        i % 3 === 0 ? 10 : i % 3 === 1 ? width - w - 10 : Math.random() * width;
      const y = i % 4 === 0 ? height - h - 10 : Math.random() * height;
      const q = fit({ x, y });
      if (!blocked(q) && !busy(q) && distance(p, q) > Math.min(170, width / 3))
        stops.push({
          ...q,
          pose: ["news", "draft", "help", "hello"][turn % 4],
        });
    }
    const list =
      clear.length && (turn % 2 === 0 || !stops.length)
        ? clear
        : stops.length
          ? stops
          : points;
    turn++;
    if (!list.length) {
      plan(3400);
      return;
    }
    const far = list.filter(
      (q) => Math.abs(q.y - p.y) > Math.min(200, height / 4),
    );
    const choices = far.length ? far : list;
    travel(choices[Math.floor(Math.random() * choices.length)]);
  }
  function home() {
    const dock = document.querySelector(".nia-home")?.getBoundingClientRect();
    if (dock && inside(dock))
      return fit({
        x: dock.left + (dock.width - w) / 2,
        y: dock.bottom - h - 6,
      });
    const anchor = document
      .querySelector(".nia-call,.nia-reopen")
      ?.getBoundingClientRect();
    if (!anchor || !inside(anchor))
      return fit({ x: width - w - 16, y: height - h - 16 });
    return fit({
      x: anchor.right + 8,
      y: anchor.top + (anchor.height - h) / 2,
    });
  }
  function summon() {
    if (drag || suspended) return;
    measure();
    const pos = home();
    const anchor = document
      .querySelector(".nia-call,.nia-reopen")
      ?.getBoundingClientRect();
    const choices = [
      pos,
      ...(anchor
        ? [
            fit({ x: anchor.left, y: anchor.bottom + 8 }),
            fit({ x: anchor.left, y: anchor.top - h - 8 }),
          ]
        : []),
    ];
    const best = choices.find((q) => !blocked(q)) ?? pos;
    travel({ ...best, pose: "hello" });
  }
  function refreshLayout() {
    if (refresh) return;
    refresh = requestAnimationFrame(() => {
      refresh = 0;
      if (suspended) return;
      measure();
      draw(p);
      if (!trip && !drag && blocked(p)) plan(180);
    });
  }
  function visibility() {
    const unavailable =
      document.hidden ||
      !!document.querySelector('dialog[open], [aria-modal="true"]');
    if (suspended === unavailable) return;
    suspended = unavailable;
    if (unavailable) {
      stop();
      finish();
      clearTimeout(timer);
      actor.setAttribute("paused", "");
    } else {
      actor.removeAttribute("paused");
      refreshLayout();
      plan(900);
    }
  }
  function finish() {
    if (!drag) return;
    drag = undefined;
    body.removeAttribute("data-dragging");
    measure();
    draw(p);
    cue("hello");
    plan(blocked(p) ? 180 : 12000);
  }
  body.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      stop();
      moved = false;
      drag = {
        id: e.pointerId,
        start: p,
        dx: e.clientX - p.x,
        dy: e.clientY - p.y,
      };
      body.setPointerCapture(e.pointerId);
      body.setAttribute("data-dragging", "");
      cue("guide");
    },
    options,
  );
  body.addEventListener(
    "pointermove",
    (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const next = { x: e.clientX - drag.dx, y: e.clientY - drag.dy };
      if (!moved && distance(next, drag.start) < 5) return;
      moved = true;
      draw(next);
    },
    options,
  );
  for (const event of ["lostpointercapture", "pointerup", "pointercancel"])
    body.addEventListener(event, finish, options);
  body.addEventListener(
    "click",
    (e) => {
      if (moved && e.detail !== 0) {
        e.preventDefault();
        e.stopPropagation();
      }
      moved = false;
    },
    { ...options, capture: true },
  );
  body.addEventListener(
    "keydown",
    (e) => {
      const step = 32;
      const arrows: Record<string, Point> = {
        ArrowUp: { x: 0, y: -step },
        ArrowDown: { x: 0, y: step },
        ArrowLeft: { x: -step, y: 0 },
        ArrowRight: { x: step, y: 0 },
      };
      if (!Object.hasOwn(arrows, e.key)) return;
      e.preventDefault();
      stop();
      const d = arrows[e.key];
      draw({ x: p.x + d.x, y: p.y + d.y });
      cue("guide");
      plan(10000);
    },
    options,
  );
  actor.addEventListener("nia-call", summon, options);
  window.addEventListener("resize", refreshLayout, options);
  // Avoid forcing layout for every scroll event on a long case list.
  window.addEventListener(
    "scroll",
    () => {
      body.setAttribute("data-scrolling", "");
      clearTimeout(scrollEnd);
      scrollEnd = window.setTimeout(() => {
        body.removeAttribute("data-scrolling");
        refreshLayout();
      }, 100);
    },
    {
      ...options,
      passive: true,
      capture: true,
    },
  );
  document.addEventListener("visibilitychange", visibility, options);
  const observer = new MutationObserver(() => {
    visibility();
    if (!suspended) refreshLayout();
  });
  const main = document.getElementById("main-content");
  if (main)
    observer.observe(main.closest(".app-shell") ?? main, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open", "aria-modal"],
    });
  measure();
  draw(home());
  body.setAttribute("data-positioned", "");
  visibility();
  if (!suspended) plan(1300);
  return () => {
    scope.abort();
    stop();
    observer.disconnect();
    cancelAnimationFrame(refresh);
    clearTimeout(scrollEnd);
    body.removeAttribute("data-positioned");
  };
}
