/* OG · winter scene for the homepage hero: pale winter sky with glints and shooting stars, falling snow that
   parts around the cursor, a frost trail that crystallises along the pointer's path, Santa crossing the
   moon, and a snowy treeline. Started by app.js only while the Winter Sale is switched on. */
(function () {
  "use strict";

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);

  // Pines: a bare silhouette for the far row, and one with snow on each tier's ledge for the near row.
  const TREES = `<symbol id="wPine" viewBox="0 0 100 130"><path d="M50 2 72 36H61l22 32H69l25 38H6l25-38H17l22-32H28z" fill="currentColor"/><rect x="45" y="104" width="10" height="24" fill="currentColor"/></symbol>
    <symbol id="wPineSnow" viewBox="0 0 100 130">
      <path d="M50 2 72 36H61l22 32H69l25 38H6l25-38H17l22-32H28z" fill="currentColor"/><rect x="45" y="104" width="10" height="24" fill="#24170e"/>
      <path d="M50 2l7 11-3 2-4-3-4 3-3-2z" fill="#f6fafc"/>
      <path d="M29 36.5c6 2 10-1 14 1s8-2 14 0 9-2 15-1M18 68.5c7 2 12-1 18 1s10-2 16 0 11-2 17 0 9-1 14-1M7 106c8 2 14-1 21 1s12-2 19 0 13-2 20 0 12-2 19 0 6 0 7-1" fill="none" stroke="#f6fafc" stroke-width="4.2" stroke-linecap="round"/>
    </symbol>`;

  // Santa and three reindeer as one silhouette (drawn left to right, flipped by CSS to fly right-to-left).
  const SLEIGH = `<svg viewBox="0 0 260 70" aria-hidden="true">
      <g fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
        <g class="w-deer"><ellipse cx="188" cy="34" rx="15" ry="7"/><path d="M200 31l8-10 6 1-4 4" stroke-width="4" fill="none"/><path d="M208 21l-3-9M208 21l4-8M211 14l5-3M205 13l-4-4" stroke-width="1.6" fill="none"/><path d="M178 39l-6 12M182 40l-1 13M195 39l5 12M198 38l9 9" stroke-width="2.6" fill="none"/></g>
        <g class="w-deer" transform="translate(-44 4)"><ellipse cx="188" cy="34" rx="15" ry="7"/><path d="M200 31l8-10 6 1-4 4" stroke-width="4" fill="none"/><path d="M208 21l-3-9M208 21l4-8M211 14l5-3M205 13l-4-4" stroke-width="1.6" fill="none"/><path d="M178 39l-6 12M182 40l-1 13M195 39l5 12M198 38l9 9" stroke-width="2.6" fill="none"/></g>
        <g class="w-deer" transform="translate(-88 8)"><ellipse cx="188" cy="34" rx="15" ry="7"/><path d="M200 31l8-10 6 1-4 4" stroke-width="4" fill="none"/><path d="M208 21l-3-9M208 21l4-8M211 14l5-3M205 13l-4-4" stroke-width="1.6" fill="none"/><path d="M178 39l-6 12M182 40l-1 13M195 39l5 12M198 38l9 9" stroke-width="2.6" fill="none"/></g>
        <path d="M72 44 Q120 40 172 34 M72 46 Q140 44 216 30" stroke-width="1.2" fill="none" opacity=".8"/>
        <path d="M14 36h52c6 0 9 4 8 10l-2 8H22c-8 0-12-6-8-18z"/>
        <path d="M6 60h64c6 0 10-3 12-8" stroke-width="2.6" fill="none"/>
        <path d="M18 56v4M58 56v4" stroke-width="2.4"/>
        <circle cx="44" cy="26" r="6.5"/><path d="M36 38c0-8 4-12 8-12s9 4 9 12z"/><path d="M38 21l8-9 8 7z"/>
        <path d="M18 36c0-9 6-12 12-12s10 4 10 12z"/>
      </g>
    </svg>`;

  function treeline(width) {
    const back = [], front = [], deco = [];
    for (let x = -30; x < width + 30; x += rand(22, 46)) {
      const h = rand(56, 112), w = h * 0.74;
      back.push(`<use href="#wPine" x="${(x - w / 2).toFixed(0)}" y="${(158 - h + rand(0, 10)).toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}"/>`);
    }
    let i = 0;
    for (let x = rand(-20, 40); x < width + 60; x += rand(120, 210), i++) {
      // Keep trees under the hero text (left side) low enough not to reach it.
      const h = x < width * 0.45 ? rand(96, 122) : rand(104, 168), w = h * 0.74, y = 214 - h, left = x - w / 2;
      front.push(`<use href="#wPineSnow" x="${left.toFixed(0)}" y="${y.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}"/>`);
      if (i % 3 === 1) {
        // A decorated tree: gold star on top and lights hung inside the outline.
        const sx = x, sy = y + h * 0.02, r = h * 0.07;
        const pts = Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.45 : r; return `${(sx + Math.cos(a) * rr).toFixed(1)},${(sy + Math.sin(a) * rr).toFixed(1)}`; }).join(" ");
        deco.push(`<polygon points="${pts}" class="w-star"/>`);
        for (let k = 0; k < 9; k++) {
          const t = rand(0.22, 0.78), ly = y + t * h * 0.8, half = t * 0.42 * w;
          deco.push(`<circle cx="${(x + rand(-half, half)).toFixed(1)}" cy="${ly.toFixed(1)}" r="${rand(1.8, 2.8).toFixed(1)}" class="w-light" style="--d:${rand(0, 2.6).toFixed(2)}s;--c:${["#ffd36b", "#ff5d5d", "#fff3c4", "#9fe0ff"][k % 4]}"/>`);
        }
      }
    }
    return { back: back.join(""), front: front.join(""), deco: deco.join("") };
  }

  function buildScene(hero) {
    const sky = document.createElement("div");
    sky.className = "w-sky";
    sky.setAttribute("aria-hidden", "true");
    sky.innerHTML = `<div class="w-moon"></div><div class="w-sleigh">${SLEIGH}</div>`;

    const canvas = document.createElement("canvas");
    canvas.className = "w-canvas";
    canvas.setAttribute("aria-hidden", "true");

    const ground = document.createElement("div");
    ground.className = "w-ground";
    ground.setAttribute("aria-hidden", "true");
    hero.prepend(ground);
    // The scene is drawn to the box's exact shape (260 units tall, as wide as the screen needs), so trees are
    // never cropped on wide screens or squashed on narrow ones. It is redrawn when the width changes.
    let drawnFor = "";
    const draw = () => {
      const bw = ground.clientWidth, bh = ground.clientHeight;
      if (!bw || !bh) return;
      const W = Math.round((bw / bh) * 260), key = String(W);
      if (key === drawnFor) return;
      drawnFor = key;
      const t = treeline(W), sx = (W / 1600).toFixed(4);
      ground.innerHTML = `<svg viewBox="0 0 ${W} 260" preserveAspectRatio="xMidYMax meet">
        <defs>${TREES}<linearGradient id="wHill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e2edf4"/></linearGradient></defs>
        <g color="#6f9a90" opacity=".85">${t.back}</g>
        <path transform="scale(${sx} 1)" d="M0 150 C 220 128 420 150 640 138 S 1080 118 1300 140 S 1520 150 1600 136 V260 H0Z" fill="url(#wHill)"/>
        <g color="#0f3a2a">${t.front}</g>
        <g>${t.deco}</g>
        <path transform="scale(${sx} 1)" d="M0 206 C 260 192 520 214 800 202 S 1320 188 1600 206 V260 H0Z" fill="#f3f7fa"/>
        <path transform="scale(${sx} 1)" d="M0 230 C 300 214 560 240 860 228 S 1360 214 1600 230 V260 H0Z" fill="var(--snow-floor, #fbf6ec)"/>
      </svg>`;
    };
    draw();
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(draw, 200); });

    hero.prepend(canvas);
    hero.prepend(sky);
    return { canvas, sky, ground };
  }

  function start() {
    const hero = document.getElementById("hero");
    if (!hero || hero.dataset.winter) return;
    hero.dataset.winter = "1";
    const { canvas } = buildScene(hero);
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0, H = 0, stars = [], flakes = [], crystals = [], shooting = [], trail = [];
    let visible = true, mouse = { x: -999, y: -999, active: false }, parX = 0, last = performance.now(), nextShoot = 1500;

    const makeFlake = (anyY) => {
      const z = Math.random(); // depth: 0 far, 1 near
      return { x: rand(0, W), y: anyY ? rand(0, H) : rand(-40, -5), z, r: 0.6 + z * 2.4, vy: 0.25 + z * 0.9, vx: rand(-0.15, 0.15), sway: rand(0, TAU), ox: 0, oy: 0 };
    };
    function resize() {
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const area = W * H;
      stars = Array.from({ length: Math.round(Math.min(70, area / 16000)) }, () => ({ x: rand(0, W), y: rand(0, H * 0.62) * (Math.random() < 0.7 ? 0.7 : 1), r: rand(0.4, 1.4), p: rand(0, TAU), s: rand(0.6, 1.8) }));
      flakes = Array.from({ length: Math.round(Math.min(reduced ? 40 : 170, area / (reduced ? 26000 : 7500))) }, () => makeFlake(true));
    }

    // A six-armed snowflake that grows in, then fades: drawn where the pointer travels.
    function drawCrystal(c, k, alpha) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.strokeStyle = `rgba(52, 118, 186, ${alpha})`;
      ctx.lineWidth = c.w;
      ctx.lineCap = "round";
      const R = c.size * k;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        ctx.moveTo(0, 0); ctx.lineTo(ca * R, sa * R);
        // two pairs of side branches per arm
        [0.45, 0.72].forEach((f, j) => {
          const bx = ca * R * f, by = sa * R * f, bl = R * (j ? 0.22 : 0.3);
          [-1, 1].forEach((sgn) => { const b = a + sgn * 0.75; ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(b) * bl, by + Math.sin(b) * bl); });
        });
      }
      ctx.stroke();
      ctx.restore();
    }

    function frame(now) {
      const dt = Math.min(48, now - last); last = now;
      const f = dt / 16.67;
      if (visible) {
        ctx.clearRect(0, 0, W, H);
        parX += ((mouse.active ? (mouse.x / W - 0.5) : 0) - parX) * 0.04;

        // Stars
        for (const s of stars) {
          const a = reduced ? 0.8 : 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(now / 1000 * s.s + s.p), 3);
          const sx = s.x - parX * 6;
          ctx.fillStyle = `rgba(255, 255, 255, ${a})`;
          ctx.beginPath(); ctx.arc(sx, s.y, s.r * 0.9, 0, TAU); ctx.fill();
          if (s.r > 1.1) {
            // four-point glint
            const L = s.r * 4.5 * a;
            ctx.strokeStyle = `rgba(255, 255, 255, ${a * 0.9})`; ctx.lineWidth = 0.8;
            ctx.beginPath(); ctx.moveTo(sx - L, s.y); ctx.lineTo(sx + L, s.y); ctx.moveTo(sx, s.y - L); ctx.lineTo(sx, s.y + L); ctx.stroke();
          }
        }

        // Shooting stars
        if (!reduced) {
          nextShoot -= dt;
          if (nextShoot <= 0) {
            nextShoot = rand(2600, 6500);
            const fromLeft = Math.random() < 0.5, ang = rand(0.28, 0.5);
            shooting.push({ x: fromLeft ? rand(0, W * 0.5) : rand(W * 0.5, W), y: rand(0, H * 0.3), vx: (fromLeft ? 1 : -1) * Math.cos(ang) * rand(9, 13), vy: Math.sin(ang) * rand(9, 13), life: 1 });
          }
          shooting = shooting.filter((s) => s.life > 0);
          for (const s of shooting) {
            s.x += s.vx * f; s.y += s.vy * f; s.life -= 0.018 * f;
            const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 9, s.y - s.vy * 9);
            g.addColorStop(0, `rgba(255, 255, 255, ${s.life})`); g.addColorStop(1, "rgba(120, 180, 230, 0)");
            ctx.strokeStyle = g; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 9, s.y - s.vy * 9); ctx.stroke();
            ctx.fillStyle = `rgba(255, 255, 245, ${s.life})`; ctx.beginPath(); ctx.arc(s.x, s.y, 1.6, 0, TAU); ctx.fill();
          }
        }

        // Frost trail: a fading glow line through recent pointer positions
        trail = trail.filter((p) => now - p.t < 700);
        if (trail.length > 1) {
          for (let pass = 0; pass < 2; pass++) {
            ctx.lineCap = "round"; ctx.lineJoin = "round";
            for (let i = 1; i < trail.length; i++) {
              const a = 1 - (now - trail[i].t) / 700;
              ctx.strokeStyle = pass ? `rgba(255, 255, 255, ${a * 0.95})` : `rgba(60, 130, 200, ${a * 0.28})`;
              ctx.lineWidth = pass ? 1.2 + a * 1.2 : 8 * a + 2;
              ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
            }
          }
        }

        // Crystals forming along the trail
        crystals = crystals.filter((c) => now - c.t < c.life);
        for (const c of crystals) {
          const age = now - c.t, grow = Math.min(1, age / 280), k = 1 - Math.pow(1 - grow, 3);
          const alpha = age < 280 ? 0.95 : 0.95 * (1 - (age - 280) / (c.life - 280));
          c.y += c.vy * f; c.rot += c.spin * f;
          drawCrystal(c, k, Math.max(0, alpha));
        }

        // Snow, pushed aside around the cursor
        for (const s of flakes) {
          s.sway += 0.012 * f;
          s.y += s.vy * f; s.x += (s.vx + Math.sin(s.sway) * 0.25 * s.z) * f;
          if (mouse.active && !reduced) {
            const dx = s.x + s.ox - mouse.x, dy = s.y + s.oy - mouse.y, d2 = dx * dx + dy * dy, R = 110;
            if (d2 < R * R) { const d = Math.sqrt(d2) || 1, push = (1 - d / R) * 2.4; s.ox += (dx / d) * push * f; s.oy += (dy / d) * push * f; }
          }
          s.ox *= 0.96; s.oy *= 0.96;
          if (s.y > H + 6) Object.assign(s, makeFlake(false));
          if (s.x < -10) s.x = W + 10; else if (s.x > W + 10) s.x = -10;
          const px = s.x + s.ox - parX * 30 * s.z, py = s.y + s.oy;
          ctx.fillStyle = `rgba(255, 255, 255, ${0.55 + s.z * 0.45})`;
          ctx.beginPath(); ctx.arc(px, py, s.r, 0, TAU); ctx.fill();
          if (s.z > 0.45) { ctx.strokeStyle = `rgba(90, 140, 185, ${0.18 + s.z * 0.2})`; ctx.lineWidth = 0.6; ctx.stroke(); }
        }
      }
      requestAnimationFrame(frame);
    }

    let lastCrystal = { x: -999, y: -999 };
    hero.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top, now = performance.now();
      mouse = { x, y, active: true };
      if (reduced) return;
      trail.push({ x, y, t: now });
      if (trail.length > 40) trail.shift();
      const dx = x - lastCrystal.x, dy = y - lastCrystal.y;
      if (dx * dx + dy * dy > 34 * 34) {
        lastCrystal = { x, y };
        crystals.push({ x: x + rand(-10, 10), y: y + rand(-10, 10), t: now, life: rand(1100, 1700), size: rand(7, 15), w: rand(0.8, 1.3), rot: rand(0, TAU), spin: rand(-0.01, 0.01), vy: rand(0.1, 0.35) });
        if (crystals.length > 60) crystals.shift();
      }
    }, { passive: true });
    hero.addEventListener("pointerleave", () => { mouse.active = false; }, { passive: true });

    new IntersectionObserver((en) => { visible = en[0].isIntersecting; }).observe(hero);
    window.addEventListener("resize", resize);
    resize();
    requestAnimationFrame(frame);
  }

  window.OGWinter = { start };
})();
