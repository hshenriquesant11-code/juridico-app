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

  // Full-screen companion. Keep the cup still. Split frame six at the
  // waist and articulate each boot separately, including the sole pixels.
  function strideFrame(ctx, distance) {
    const phase = (distance / 36) % 1;
    ctx.drawImage(sheet, 384, 107, 64, 2, -32, 51, 64, 2);
    for (const side of [0, 1]) {
      const cycle = (phase + side * 0.5) % 1;
      const swing = cycle >= 0.5;
      const t = (cycle * 2) % 1;
      const rise = swing ? round(4 * Math.sin(t * Math.PI)) : 0;
      const shift = swing ? 16 * ease(t) - 8 : 8 - 16 * t;
      const x = side ? 35 : 20;
      // Draw the 5px shin in aligned strips, shortening the airborne leg.
      const ankle = x + (side ? 0 : 6);
      const length = 7 - rise;
      for (let row = 0; row < length; row++) {
        const offset = round((shift * row) / length);
        ctx.drawImage(
          sheet,
          384 + ankle,
          96,
          5,
          1,
          ankle - 32 + offset,
          38 + row,
          5,
          1,
        );
      }
      // Keep the entire boot rigid, including the dark sole.
      ctx.drawImage(
        sheet,
        384 + x,
        100,
        11,
        7,
        x - 32 + round(shift),
        44 - rise,
        11,
        7,
      );
    }
    ctx.drawImage(sheet, 384, 56, 64, 38, -32, 0, 64, 38);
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
      ctx.fillStyle = "#6341bd";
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
  function draw(ctx, time, direction, track) {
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
    track?.(ctx.getTransform().e - home);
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

  // App-only choreography. Each scene has its own pose and prop. When a
  // user explores a shortcut mid-trip, walk back from the current position.
  function dashboard(ctx, scene) {
    const rows = {
      hello: 0,
      guide: 1,
      draft: 2,
      week: 3,
      saved: 4,
      help: 5,
      day: 6,
      news: 4,
    };
    const trips = ["paper", "help", "calendar", "draft", "hello"];
    let next = 0;
    let action = scene === "welcome" ? trips[0] : scene;
    let position = 0;
    let from = 0;
    const track = (x) => {
      position = x;
    };

    function spark(x, y, size, color) {
      ctx.fillStyle = color;
      ctx.fillRect(round(x) - size, round(y) - 1, 2 * size + 1, 3);
      ctx.fillRect(round(x) - 1, round(y) - size, 3, 2 * size + 1);
    }
    function prop(t) {
      const progress = Math.min(1, t / 0.3, (2.8 - t) / 0.45);
      const flutter = Math.sin(t * 4);
      ctx.globalAlpha = ease(progress);
      ctx.translate(0, round(5 * (1 - progress)));
      if (action === "day" || action === "week") {
        paper(ctx, 19, 28 + flutter, 0.14, true);
      } else if (action === "draft" || action === "guide") {
        paper(ctx, 16, 34, 0, false);
        ctx.translate(
          12 + round(8 * ((t * 2) % 1)),
          32 + 2 * Math.min(3, Math.floor(t * 2)),
        );
        ctx.rotate(Math.PI / 5);
        ctx.fillStyle = "#460d54";
        ctx.fillRect(-3, -19, 6, 17);
        ctx.fillRect(-1, -2, 2, 3);
        ctx.fillStyle = "#ffcb79";
        ctx.fillRect(-2, -17, 4, 14);
        ctx.fillStyle = "#f885bb";
        ctx.fillRect(-2, -18, 4, 3);
      } else if (action === "help") {
        ctx.translate(10 + round(4 * flutter), 23 + round(2 * Math.cos(t * 4)));
        ctx.strokeStyle = "#460d54";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(6, 6);
        ctx.lineTo(16, 16);
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffcb79";
        ctx.stroke();
        ctx.strokeStyle = "#460d54";
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fillStyle = "#c4a4fb88";
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.fillRect(-5, -6, 4, 2);
        ctx.fillRect(-6, -4, 2, 3);
      } else if (action === "news") {
        ctx.translate(19, 27 + round(2 * flutter));
        ctx.fillStyle = "#460d54";
        ctx.fillRect(-11, -8, 22, 16);
        ctx.fillStyle = "#ffedc1";
        ctx.fillRect(-10, -7, 20, 14);
        ctx.fillStyle = "#975a77";
        for (let i = 0; i < 10; i++)
          for (const side of [-1, 1])
            ctx.fillRect(side * i - 1, -round(i * 0.67), 2, 2);
        spark(9, -7, 4, "#ffca92");
      } else if (action === "saved") {
        // Two small arcs of pixel confetti follow the confirmed-save jump.
        for (let i = 0; i < 6; i++) {
          const age = t - i * 0.08;
          if (age < 0 || age > 1.55) continue;
          const x = 18 + (7 + i) * age;
          const y = 24 - (42 + i) * age + 31 * age * age;
          spark(
            i % 2 ? x : -x,
            y,
            i % 3 ? 2 : 3,
            i % 3 ? "#ffba7c" : "#ffcb79",
          );
        }
      } else {
        for (const side of [-1, 1]) {
          spark(26 * side, 16 + 3 * side * flutter, 3, "#ffba7c");
          spark(27 * side, 32 - 4 * side * flutter, 2, "#ab7cfa");
        }
      }
    }
    return {
      cue(name, elapsed) {
        if (!Object.hasOwn(rows, name) || (action === name && elapsed < 1.6))
          return false;
        from = position;
        action = name;
        return true;
      },
      frame(time) {
        if (action === "calendar" || action === "paper")
          return draw(ctx, time, action === "calendar" ? -1 : 1, track);
        const width = ctx.canvas.width;
        ctx.clearRect(0, 0, width, 56);
        ctx.save();
        ctx.translate(round(width / 2), 0);
        const t = time - Math.abs(from) / 84;
        if (t < 0) {
          position = round(from - Math.sign(from) * time * 84);
          ctx.translate(position, 0);
          ctx.scale(-Math.sign(from), 1);
          walk(ctx, time * 84);
        } else {
          position = 0;
          const frame = t < 1.6 ? Math.floor(t * 10) : 16;
          if (t > 4.3 && t < 4.7)
            pose(ctx, 0, round(2 - Math.abs(t - 4.5) * 10));
          else pose(ctx, rows[action], frame);
          if (t < 2.8) prop(t);
        }
        ctx.restore();
        if (t >= 8) return 0;
        return t >= 2.8 && t < 4.3 ? 4.3 - t : t >= 4.7 ? 8 - t : 0.05;
      },
      advance() {
        from = 0;
        next = (next + 1) % trips.length;
        // A success gesture should only follow a real confirmation.
        action =
          scene === "welcome"
            ? trips[next]
            : scene === "saved"
              ? "hello"
              : scene;
      },
    };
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
      const app = this.dataset.scene
        ? dashboard(ctx, this.dataset.scene)
        : null;

      let walking = false;
      function step(event) {
        if (
          !loaded ||
          !visible ||
          document.hidden ||
          reduced.matches ||
          this.hasAttribute("paused") ||
          !Number.isFinite(event.detail)
        )
          return;
        walking = true;
        clearTimeout(timer);
        ctx.clearRect(0, 0, canvas.width, 56);
        ctx.save();
        ctx.translate(round(canvas.width / 2), 0);
        ctx.scale(event.detail < 0 ? -1 : 1, 1);
        const distance = Math.abs(event.detail);
        strideFrame(ctx, distance);
        ctx.restore();
      }
      const tick = () => {
        const now = performance.now();
        if (last) elapsed += Math.min(delay + 0.1, (now - last) / 1000);
        last = now;
        delay = app ? app.frame(elapsed) : draw(ctx, elapsed, direction);
        if (!delay) {
          app?.advance();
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
          !this.isConnected ||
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
      const react = (event) => {
        if (!app?.cue(event.detail, walking ? Infinity : elapsed)) return;
        walking = false;
        elapsed = 0;
        sync();
      };
      if (app) this.addEventListener("nia-cue", react);
      if (app && this.hasAttribute("data-free"))
        this.addEventListener("nia-step", step);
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
        this.removeEventListener("nia-cue", react);
        this.removeEventListener("nia-step", step);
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
