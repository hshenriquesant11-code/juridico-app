// The app and the public demo share the same seven-row, 64 × 56 pixel artwork.
// All props are drawings. The character never reads fields or moves real files.
(() => {
  if (!window.customElements || customElements.get("nia-walk")) return;

  const sheet = new Image();
  sheet.src = "/nia/movimentos.webp";
  const decoded = sheet.decode();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const round = Math.round;
  const ease = (t) => t * t * (3 - 2 * t);

  function pose(ctx, row, frame) {
    ctx.drawImage(sheet, frame * 64, row * 56, 64, 56, -32, 0, 64, 56);
  }

  // Frame six turns to the side. Articulate each foot separately around the
  // hip. On the ground, the foot travels back at the speed the cup moves.
  function walk(ctx, distance) {
    const stride = (distance / 24) % 1;
    const lift = Math.abs(Math.sin(stride * 2 * Math.PI));
    const bob = round(2 * lift);
    ctx.drawImage(sheet, 384, 107, 64, 2, -32, 51, 64, 2);
    for (const side of [0, 1]) {
      const phase = (stride + side * 0.5) % 1;
      const swing = phase < 0.5 ? 6 - 24 * phase : 24 * phase - 18;
      const height = phase < 0.5 ? 0 : round(4 * lift);
      const x = side ? 35 : 21;
      ctx.save();
      ctx.translate(x - 32, 37 - bob);
      ctx.transform(1, 0, swing / 13, 1 + (bob - height) / 13, 0, 0);
      ctx.drawImage(sheet, 384 + x, 93, 14, 14, 0, 0, 14, 14);
      ctx.restore();
    }
    ctx.drawImage(sheet, 384, 56, 64, 38, -32, -bob, 64, 38);
  }

  function paper(ctx, x, y, tilt, calendar, checked = false) {
    ctx.save();
    ctx.translate(round(x), round(y));
    ctx.rotate(tilt);
    // The tick must still read correctly on a leftward trip.
    if (ctx.getTransform().a < 0) ctx.scale(-1, 1);
    ctx.fillStyle = "#460d54";
    ctx.fillRect(-8, -10, 16, 20);
    ctx.fillStyle = "#fffaf2";
    ctx.fillRect(-7, -9, 14, 18);
    ctx.fillStyle = "#9664ba";
    if (calendar) {
      ctx.fillRect(-7, -9, 14, 5);
      ctx.fillStyle = "#460d54";
      for (const x of [-5, 3]) ctx.fillRect(x, -11, 2, 5);
      for (const y of [-2, 2, 6])
        for (const x of [-5, -1, 3]) ctx.fillRect(x, y, 2, 2);
    } else {
      ctx.fillRect(-5, -6, 6, 2);
      ctx.fillRect(-5, -2, 10, 1);
      ctx.fillRect(-5, 1, 8, 1);
    }
    if (checked) {
      ctx.fillStyle = "#137261";
      ctx.fillRect(0, 1, 10, 10);
      ctx.fillStyle = "white";
      for (const [i, j] of [
        [2, 5],
        [3, 6],
        [4, 6],
        [5, 5],
        [6, 4],
        [7, 3],
      ])
        ctx.fillRect(i, j, 2, 2);
    }
    ctx.restore();
  }

  // Walk out to an incoming page, bring it back, read it and mark it.
  // Distances are in sprite pixels, so the same routine fits a small panel.
  function draw(ctx, time, direction) {
    const width = ctx.canvas.width;
    const home = round(width / 2);
    const calendar = direction === -1;
    const travel = Math.min(calendar ? 112 : 148, home - 31);
    const duration = travel / 52;
    const pickup = 1.6 + duration;
    const back = pickup + 0.62;
    const read = back + duration;
    ctx.clearRect(0, 0, width, 56);
    ctx.save();
    ctx.translate(home, 0);
    ctx.scale(direction, 1);
    if (travel < 10 || time < 1.15) {
      pose(ctx, 0, Math.min(16, Math.floor(time * 14)));
    } else if (time < pickup) {
      const progress = Math.min(1, (time - 1.15) / 0.65);
      paper(
        ctx,
        travel + 19,
        -12 + 53 * ease(progress),
        0.4 - progress * 0.5,
        calendar,
      );
      if (time < 1.6) {
        pose(ctx, 1, Math.floor((time - 1.15) * 13));
      } else {
        const x = (time - 1.6) * 52;
        ctx.translate(round(x), 0);
        walk(ctx, x);
      }
    } else if (time < back) {
      const rise = ease((time - pickup) / 0.62);
      ctx.translate(travel, 0);
      pose(ctx, 1, Math.floor(6 + 10 * rise));
      paper(ctx, 19 - 2 * rise, 41 - 12 * rise, -0.1 + rise * 0.32, calendar);
    } else if (time < read) {
      const x = (time - back) * 52;
      ctx.translate(travel - round(x), 0);
      ctx.scale(-1, 1);
      walk(ctx, x);
      paper(
        ctx,
        -17,
        29 - 2 * Math.abs(Math.sin((x * Math.PI) / 12)),
        -0.22,
        calendar,
      );
    } else {
      const elapsed = time - read;
      if (elapsed < 1.55) {
        pose(ctx, calendar ? 6 : 2, Math.floor(elapsed * 10));
      } else if (elapsed < 3.15) {
        pose(ctx, 4, Math.floor((elapsed - 1.55) * 10));
      } else {
        // A blink between trips keeps the reading area quiet.
        const blink = Math.max(0, 2 - Math.abs(elapsed - 5) * 13);
        pose(ctx, 0, round(blink));
      }
      if (elapsed < 2.75) {
        const rise = ease(Math.min(1, Math.max(0, (elapsed - 2.2) / 0.55)));
        ctx.globalAlpha = 1 - rise;
        paper(
          ctx,
          17,
          29 - 23 * rise,
          0.22 - 0.22 * rise,
          calendar,
          elapsed >= 1.55,
        );
      }
    }
    ctx.restore();
    const rest = time - read;
    if (rest >= 7) return 0;
    // No new frame is needed while the character rests.
    return rest >= 3.15 && rest < 4.8
      ? 4.8 - rest
      : rest > 5.2
        ? 7 - rest
        : 0.05;
  }

  class NiaWalk extends HTMLElement {
    connectedCallback() {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx || !window.ResizeObserver || !window.IntersectionObserver)
        return;
      canvas.setAttribute("aria-hidden", "true");
      this.replaceChildren(canvas);
      let loaded = false;
      let visible = false;
      let elapsed = 0;
      let last = 0;
      let direction = 1;
      let timer;
      let delay = 0;

      const tick = () => {
        const now = performance.now();
        if (last) elapsed += Math.min(delay + 0.1, (now - last) / 1000);
        last = now;
        delay = draw(ctx, elapsed, direction);
        if (!delay) {
          direction *= -1;
          elapsed = 0;
          delay = 0.05;
        }
        if (!this.hasAttribute("data-ready")) this.dataset.ready = "";
        timer = setTimeout(tick, Math.ceil(delay * 1000));
      };
      const sync = () => {
        clearTimeout(timer);
        last = 0;
        if (
          !loaded ||
          !visible ||
          document.hidden ||
          reduced.matches ||
          this.hasAttribute("paused")
        )
          return;
        tick();
      };
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        sync();
      });
      const size = new ResizeObserver(() => {
        if (!this.clientHeight || !this.clientWidth) return;
        canvas.height = 56;
        canvas.width = round((56 * this.clientWidth) / this.clientHeight);
        ctx.imageSmoothingEnabled = false;
        elapsed = 0;
        delete this.dataset.ready;
        sync();
      });
      observer.observe(this);
      size.observe(this);
      document.addEventListener("visibilitychange", sync);
      reduced.addEventListener("change", sync);
      this.sync = sync;
      this.dispose = () => {
        clearTimeout(timer);
        observer.disconnect();
        size.disconnect();
        reduced.removeEventListener("change", sync);
        document.removeEventListener("visibilitychange", sync);
        this.sync = undefined;
      };
      decoded
        .then(() => {
          if (this.sync !== sync) return;
          loaded = true;
          sync();
        })
        .catch(() => {
          /* Leave the fallback figure in place. */
        });
    }
    static observedAttributes = ["paused"];
    attributeChangedCallback() {
      this.sync?.();
    }
    disconnectedCallback() {
      this.dispose?.();
    }
  }
  customElements.define("nia-walk", NiaWalk);

  for (const stage of document.querySelectorAll("[data-nia-stage]")) {
    const still = stage.querySelector("img") ?? new Image(64, 56);
    still.src = "/nia/01-boas-vindas.webp";
    still.alt = "";
    const actor = document.createElement("nia-walk");
    actor.setAttribute("aria-hidden", "true");
    const control = document.createElement("button");
    control.type = "button";
    function toggle(paused) {
      actor.toggleAttribute("paused", paused);
      const label = paused
        ? "Retomar animação da NIA"
        : "Pausar animação da NIA";
      control.title = label;
      control.setAttribute("aria-label", label);
    }
    toggle(false);
    control.addEventListener("click", () =>
      toggle(!actor.hasAttribute("paused")),
    );
    stage.append(still, actor, control);
  }
})();
