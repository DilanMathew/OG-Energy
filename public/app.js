/* OG · Only Gods · storefront */
(() => {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong"), { status: res.status, data });
    return data;
  }

  // ---------- Visitor id (anonymous, for conversion analytics) ----------
  let sid = store.get("og-sid", "");
  if (!/^[a-z0-9]{8,40}$/.test(sid)) { sid = (Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 24); store.set("og-sid", sid); }
  const track = (type) => { fetch("/api/track", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sid, type }), keepalive: true }).catch(() => {}); };
  track("visit");

  // Product pages (/products/<id>) are served this same page; the homepage sections are swapped for #pdp.
  const pdpMatch = location.pathname.match(/^\/products\/([a-z0-9-]{2,40})\/?$/);
  const dealMatch = location.pathname.match(/^\/sale\/([a-z0-9-]{2,40})\/?$/);
  const isPdp = !!(pdpMatch || dealMatch); // product and deal pages share the #pdp layout
  if (isPdp) { document.body.classList.add("is-pdp"); $("#top").hidden = true; $("#pdp").hidden = false; }

  document.body.classList.add("loading");
  $("#year").textContent = new Date().getFullYear();

  // ---------- Preloader ----------
  const pre = $("#preloader");
  const finishLoad = () => { pre.classList.add("done"); document.body.classList.remove("loading"); setTimeout(() => document.body.classList.add("ready"), 150); };
  if (reduced || isPdp) finishLoad();
  else {
    let p = 0;
    const tick = () => {
      p = Math.min(100, p + Math.random() * 10 + 4);
      $("#preBar").style.width = p + "%";
      $("#preCount").textContent = Math.floor(p);
      if (p < 100) setTimeout(tick, 40); else setTimeout(finishLoad, 220);
    };
    tick();
  }

  // ---------- State ----------
  let config = { paymentMode: "off", shippingFee: 0, states: [] };
  let products = [];
  let cart = store.get("og-cart-v2", []);
  const productById = (id) => products.find((p) => p.id === id);
  const saveCart = () => store.set("og-cart-v2", cart);

  // ---------- Statement words ----------
  const statement = $("#statement");
  (function wrap(node) {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === 3) {
        const frag = document.createDocumentFragment();
        child.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) frag.appendChild(document.createTextNode(part));
          else { const s = document.createElement("span"); s.className = "w"; s.textContent = part; frag.appendChild(s); }
        });
        child.replaceWith(frag);
      } else if (child.nodeType === 1) wrap(child);
    });
  })(statement);
  const words = $$(".w", statement);

  // ---------- 28-day grid ----------
  const grid = $("#sachetGrid");
  const sachetImgs = ["/img/sachet-whey-choco-green.webp", "/img/sachet-whey-vanilla-green.webp", "/img/sachet-yeast-vanilla.webp"]; // all green-topped
  for (let i = 1; i <= 28; i++) {
    const s = document.createElement("div");
    s.className = "sachet";
    s.innerHTML = `<img src="${sachetImgs[(i - 1) % 3]}" alt="" loading="lazy" width="341" height="700" /><small>D${String(i).padStart(2, "0")}</small>`;
    grid.appendChild(s);
  }
  const sachets = $$(".sachet", grid);
  const phases = [
    ["Week 1: Start", "Tear the first sachet. 24g of protein, no scoops, no guesswork."],
    ["Week 2: Routine", "One sachet, every day. The box on your shelf keeps count so you don't have to."],
    ["Week 3: Momentum", "The habit runs itself now. Gym bag, desk drawer, car. OG goes where you go."],
    ["Week 4: Own it", "28 days. 28 sachets. Zero missed. Time to order the next box."],
  ];
  const journey = $("#journey");
  const weeks = $$(".wk");
  let lastDay = -1, lastWeek = -1;
  function updateJourney() {
    const r = journey.getBoundingClientRect();
    const total = journey.offsetHeight - window.innerHeight;
    const prog = Math.min(1, Math.max(0, -r.top / total));
    const day = Math.max(1, Math.min(28, Math.ceil(prog * 28.5)));
    if (day !== lastDay) {
      lastDay = day;
      $("#dayNum").textContent = String(day).padStart(2, "0");
      sachets.forEach((s, i) => { s.classList.toggle("on", i < day); s.classList.toggle("current", i === day - 1); });
    }
    const week = Math.min(3, Math.floor((day - 1) / 7));
    weeks.forEach((w, i) => { w.style.setProperty("--p", Math.min(1, Math.max(0, (day - i * 7) / 7))); w.classList.toggle("active", i === week); });
    if (week !== lastWeek) {
      lastWeek = week;
      $("#phaseTitle").textContent = phases[week][0];
      $("#phaseText").textContent = phases[week][1];
      const ph = $("#phase"); ph.classList.remove("swap"); void ph.offsetWidth; ph.classList.add("swap");
    }
  }

  // ---------- Scroll effects ----------
  const nav = $("#nav"), progress = $("#progress"), buybar = $("#buybar"), shop = $("#shop");
  const heroProduct = $("#heroProduct"), hero = $("#hero"), lifestyleImg = $("#lifestyleImg");
  let lastY = window.scrollY, mx = 0, my = 0;
  function updateHeroTilt() {
    if (reduced || !fine) return; // gentle mouse tilt on desktop only; the spin itself works everywhere
    heroProduct.style.transform = `rotateY(${mx * 10}deg) rotateX(${-my * 6}deg)`;
  }
  function onScroll() {
    const y = window.scrollY;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    nav.classList.toggle("scrolled", y > 30);
    nav.classList.toggle("hide", y > lastY && y > 600 && !document.body.classList.contains("menu-open"));
    lastY = y;

    if (isPdp) { const b = $("#pdpBuy"); buybar.classList.toggle("show", !!b && b.getBoundingClientRect().bottom < 60); return; }
    const sr = shop.getBoundingClientRect();
    const jr = journey.getBoundingClientRect();
    const visible = (r) => r.top < window.innerHeight * 0.85 && r.bottom > 0;
    buybar.classList.toggle("show", y > window.innerHeight * 0.8 && !visible(sr) && !visible(jr));

    const st = statement.getBoundingClientRect();
    const sp = Math.min(1, Math.max(0, (window.innerHeight * 0.85 - st.top) / (st.height + window.innerHeight * 0.35)));
    const lit = Math.floor(sp * words.length);
    words.forEach((w, i) => w.classList.toggle("lit", i < lit));

    if (!reduced) {
      const lr = lifestyleImg.getBoundingClientRect();
      if (lr.bottom > 0 && lr.top < window.innerHeight) {
        const k = (lr.top + lr.height / 2 - window.innerHeight / 2) / window.innerHeight;
        lifestyleImg.style.setProperty("--py", `${-7 + k * 10}%`);
      }
    }
    updateJourney();
    updateHeroTilt();
  }
  let ticking = false;
  window.addEventListener("scroll", () => { if (!ticking) { requestAnimationFrame(() => { onScroll(); ticking = false; }); ticking = true; } }, { passive: true });
  window.addEventListener("resize", onScroll);
  onScroll();

  // ---------- Hero: two-sided 3D product spin (drag / swipe) ----------
  (function heroSpin() {
    const hv = $("#heroVisual"), spinner = $("#spinner"), hint = $("#spinHint");
    const btns = $$(".spin-ctl button"), origin = $("#chipOrigin");
    const FACES = [
      { origin: "Whey imported from Europe" },
      { origin: "Protein imported from Europe" },
    ];
    let angle = 0, vel = 0, target = null, dragging = false, moved = 0;
    let lastX = 0, lastInteract = 0, raf = null, face = 0;

    const norm = (a) => ((a % 360) + 360) % 360;
    function setFace(f) {
      if (f === face) return;
      face = f;
      hv.classList.toggle("is-yeast", f === 1);
      origin.textContent = FACES[f].origin;
      btns.forEach((b, i) => { b.classList.toggle("on", i === f); b.setAttribute("aria-pressed", String(i === f)); });
    }
    function render() {
      spinner.style.transform = `rotateY(${angle}deg)`;
      const a = norm(angle);
      setFace(a > 90 && a < 270 ? 1 : 0);
    }
    function loop() {
      if (!dragging) {
        if (target !== null) {
          const d = target - angle;
          angle += d * 0.1;
          if (Math.abs(d) < 0.25) { angle = target; target = null; vel = 0; render(); raf = null; return; }
        } else if (Math.abs(vel) > 0.6) {
          angle += vel;
          vel *= 0.94;
        } else {
          target = Math.round(angle / 180) * 180; // settle on whichever side faces the viewer
        }
      }
      render();
      raf = requestAnimationFrame(loop);
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
    const touched = () => { lastInteract = Date.now(); hint.classList.add("gone"); };

    hv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest(".spin-ctl")) return;
      dragging = true; moved = 0; vel = 0; target = null; lastX = e.clientX;
      hv.setPointerCapture(e.pointerId);
      hv.classList.add("dragging");
      touched(); kick();
    });
    hv.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      moved += Math.abs(dx);
      angle += dx * 0.55;
      vel = vel * 0.4 + dx * 0.55 * 0.6;
      render();
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      hv.classList.remove("dragging");
      if (moved < 4) target = Math.round(angle / 180) * 180 + 180; // a tap flips it
      touched(); kick();
    };
    hv.addEventListener("pointerup", end);
    hv.addEventListener("pointercancel", end);
    hv.addEventListener("lostpointercapture", end);

    function goTo(f) {
      const off = f === 1 ? 180 : 0;
      // nearest angle showing that face, continuing in the current direction
      let t = Math.round((angle - off) / 360) * 360 + off;
      if (t === angle) return;
      target = t; vel = 0; kick();
    }
    btns.forEach((b) => b.addEventListener("click", () => { touched(); goTo(Number(b.dataset.face)); }));

    // Idle showcase: flip every few seconds until the visitor interacts.
    if (!reduced) {
      let heroOn = true;
      new IntersectionObserver(([en]) => { heroOn = en.isIntersecting; }).observe(hv);
      setInterval(() => {
        if (dragging || !heroOn || document.hidden || Date.now() - lastInteract < 9000) return;
        target = Math.round(angle / 180) * 180 + 180; kick();
      }, 4500);
    }
    render();
  })();

  if (fine && !reduced) {
    window.addEventListener("pointermove", (e) => {
      mx = e.clientX / window.innerWidth - 0.5;
      my = e.clientY / window.innerHeight - 0.5;
      updateHeroTilt();
    }, { passive: true });
  }

  // ---------- Reviews ----------
  // Every rating shown on the site is worked out from the customer reviews in testimonials.js.
  const REVIEWS = (Array.isArray(window.OG_TESTIMONIALS) ? window.OG_TESTIMONIALS : []).filter((t) => t && t.name && t.text);
  const reviewStars = (t) => Math.max(1, Math.min(5, Math.round(Number(t.rating) || 5)));
  const STAR = '<svg viewBox="0 0 24 24"><path d="m12 2 3 6.9 7.5.7-5.7 5 1.7 7.4L12 18.1 5.5 22l1.7-7.4-5.7-5 7.5-.7z"/></svg>';
  const reviewCard = (t, hidden) => {
    const r = reviewStars(t);
    return `<figure class="review"${hidden ? ' aria-hidden="true"' : ""}>
          <div class="review-stars" aria-label="${r} out of 5 stars">${STAR.repeat(r)}</div>
          <blockquote>${esc(t.text)}</blockquote>
          <figcaption><span class="review-av">${esc(t.name.trim()[0].toUpperCase())}</span><span><b>${esc(t.name)}</b><small>${esc([t.city, t.product].filter(Boolean).join(" · "))}</small></span></figcaption>
        </figure>`;
  };
  // Reviews name the product as "OG Whey …", "OG Yeast Protein …", "OG Creatine …".
  const reviewsFor = (p) => { const word = (p.shortName || "").split(" ")[0]; const re = new RegExp("^OG\\s+" + word + "\\b", "i"); return word ? REVIEWS.filter((t) => re.test(t.product || "")) : []; };
  const ratingOf = (list) => (list.length ? { avg: Math.round((list.reduce((a, t) => a + reviewStars(t), 0) / list.length) * 10) / 10, count: list.length } : null);
  const starBar = (avg) => `<span class="stars" style="--pct:${(avg / 5) * 100}%" aria-hidden="true">★★★★★</span>`;
  const ratingLine = (r, href) => (r ? `<a class="rating-line" href="${href}" aria-label="Rated ${r.avg} out of 5 from ${r.count} reviews">${starBar(r.avg)}<b>${r.avg.toFixed(1)}</b><span>${r.count} review${r.count === 1 ? "" : "s"}</span></a>` : "");
  function reviewsSection(list, title) {
    const r = ratingOf(list);
    if (!r) return "";
    return `<section class="pdp-reviews" id="pdpReviews">
        <div class="pdp-rev-head">
          <div><p class="eyebrow">Customer reviews</p><h2 class="pdp-rev-title">${esc(title)}</h2></div>
          <div class="pdp-rev-score"><b>${r.avg.toFixed(1)}</b><span>${starBar(r.avg)}<small>Based on ${r.count} review${r.count === 1 ? "" : "s"}</small></span></div>
        </div>
        <div class="pdp-rev-grid">${list.map((t, i) => reviewCard(t).replace('<figure class="review"', `<figure class="review${i >= 6 ? " rev-more" : ""}"`)).join("")}</div>
        ${list.length > 6 ? `<button class="btn btn-ghost pdp-rev-all" type="button">Show all ${list.length} reviews</button>` : ""}
      </section>`;
  }
  const bindReviews = (root) => { const b = $(".pdp-rev-all", root); if (b) b.addEventListener("click", () => { $(".pdp-reviews", root).classList.add("all"); b.remove(); }); };

  // ---------- Testimonials (scrolling strip) ----------
  {
    const list = REVIEWS;
    if (list.length) {
      const card = reviewCard;
      const all = ratingOf(list);
      $("#reviews .section-head").insertAdjacentHTML("beforeend", `<p class="rev-summary reveal">${starBar(all.avg)}<b>${all.avg.toFixed(1)}</b> average from ${all.count} customer reviews</p>`);
      const track = $("#reviewsTrack");
      // Two copies side by side; the CSS animation slides by exactly one copy for a seamless loop.
      track.innerHTML = list.map((t) => card(t)).join("") + list.map((t) => card(t, true)).join("");
      track.style.setProperty("--dur", Math.max(30, list.length * 7) + "s");
      $("#reviews").hidden = false;
    }
  }

  // ---------- Reveal + counters ----------
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  const observeReveals = () => $$(".reveal:not(.in)").forEach((el) => io.observe(el));
  observeReveals();

  const countIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const el = en.target, target = +el.dataset.count, t0 = performance.now();
      const step = (t) => { const k = Math.min(1, (t - t0) / 1500); el.textContent = Math.round(target * (1 - Math.pow(1 - k, 4))); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
      countIO.unobserve(el);
    });
  }, { threshold: 0.6 });
  $$("[data-count]").forEach((el) => countIO.observe(el));

  function bindTilt(root = document) {
    if (!fine || reduced) return;
    $$(".tilt", root).forEach((card) => {
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.setProperty("--mx", x * 100 + "%"); card.style.setProperty("--my", y * 100 + "%");
        card.style.transform = `perspective(900px) rotateX(${(0.5 - y) * 8}deg) rotateY(${(x - 0.5) * 10}deg) translateY(-6px)`;
      });
      card.addEventListener("pointerleave", () => { card.style.transform = ""; });
    });
    $$(".magnetic", root).forEach((b) => {
      b.addEventListener("pointermove", (e) => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.2}px, ${(e.clientY - r.top - r.height / 2) * 0.3}px)`; });
      b.addEventListener("pointerleave", () => { b.style.transform = ""; });
    });
  }
  bindTilt();

  // ---------- Embers ----------
  const canvas = $("#embers"), ctx = canvas.getContext("2d");
  let W, H, embers = [], heroVisible = true;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const spawn = (any) => ({ x: Math.random() * W, y: any ? Math.random() * H : H + 10, r: Math.random() * 2.2 + 0.4, vy: Math.random() * 0.7 + 0.25, vx: (Math.random() - 0.5) * 0.3, life: Math.random() * 0.6 + 0.4, hue: 22 + Math.random() * 18, t: Math.random() * 100 });
  function resize() { W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); embers = Array.from({ length: Math.round(Math.min(60, (W * H) / 22000)) }, () => spawn(true)); }
  function draw() {
    if (heroVisible && !document.body.classList.contains("winter")) {
      ctx.clearRect(0, 0, W, H);
      for (const e of embers) {
        e.t += 0.02; e.y -= e.vy; e.x += e.vx + Math.sin(e.t) * 0.3;
        const a = Math.min(1, e.y / H) * e.life * 0.75;
        ctx.fillStyle = `hsla(${e.hue},95%,52%,${a})`;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 1.6, 0, Math.PI * 2); ctx.fill();
        if (e.y < -10) Object.assign(e, spawn(false));
      }
    }
    requestAnimationFrame(draw);
  }
  if (!reduced) { resize(); window.addEventListener("resize", resize); new IntersectionObserver(([en]) => { heroVisible = en.isIntersecting; }).observe(hero); requestAnimationFrame(draw); }

  // ---------- Menu ----------
  const burger = $("#burger");
  const setMenu = (open) => { document.body.classList.toggle("menu-open", open); burger.setAttribute("aria-expanded", String(open)); };
  burger.addEventListener("click", () => setMenu(!document.body.classList.contains("menu-open")));
  $$("#navLinks a").forEach((a) => a.addEventListener("click", () => setMenu(false)));

  // ---------- Toast ----------
  const toast = $("#toast");
  let toastT;
  function showToast(msg, ms = 2800) { toast.textContent = msg; toast.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => toast.classList.remove("show"), ms); }

  // ---------- Products ----------
  const safeColor = (c) => (/^#[0-9a-fA-F]{3,8}$/.test(c || "") ? c : null);
  const flavorStyle = (f) => {
    const c = safeColor(f.color), t = safeColor(f.text);
    return c ? ` style="--fc:${c};--fct:${t || "#111"}"` : "";
  };
  const flavorOf = (p, name) => p.flavors.find((f) => f.name === name) || p.flavors[0];
  // A box that holds several flavours (e.g. 14 Swiss Choco + 14 Vanilla) is one option, not a choice.
  const packOf = (p) => (p.flavors.length === 1 && Array.isArray(p.flavors[0].contents) && p.flavors[0].contents.length ? p.flavors[0] : null);
  const contentsText = (pack) => pack.contents.map((c) => `${c.name} (${c.count} Sachets)`).join(" / ");
  const productUrl = (p) => "/products/" + encodeURIComponent(p.id);
  function renderProducts() {
    const wrap = $("#products");
    wrap.innerHTML = "";
    products.forEach((p) => {
      const card = document.createElement("article");
      card.className = "p-card reveal";
      const f0 = p.flavors[0];
      card.style.setProperty("--accent", f0.color || p.accent);
      const off = p.mrp && p.mrp > p.price ? Math.round((1 - p.price / p.mrp) * 100) : 0;
      const hasSachet = p.flavors.some((f) => f.image && f.image !== p.image);
      const firstImg = p.flavors[0].image && p.flavors[0].image !== p.image ? p.flavors[0].image : null;
      card.innerHTML = `
        <a class="p-stage" href="${productUrl(p)}" aria-label="View ${esc(p.name)}">
          <div class="p-beam"></div>
          <div class="p-ghost" style="--chars:${p.shortName.split(" ")[0].length}">${esc(p.shortName.split(" ")[0])}</div>
          <img class="p-img" src="${esc(f0.main || p.image)}" alt="${esc(p.name)}, ${esc(f0.name)}" loading="lazy" />
          ${hasSachet ? `<img class="p-sachet${firstImg ? "" : " gone"}" src="${esc(firstImg || p.flavors.find((f) => f.image && f.image !== p.image).image)}" alt="" loading="lazy" />` : ""}
          ${!p.inStock ? `<span class="p-badge sold">Out of stock</span>` : p.lowStock ? `<span class="p-badge low">Only ${p.lowStock} left</span>` : ""}
          ${p.inStock ? saleBadge(p) : ""}
        </a>
        <div class="p-body">
          <h3><a href="${productUrl(p)}">${esc(p.name.replace(/^OG\s+/, ""))}</a></h3>
          ${ratingLine(ratingOf(reviewsFor(p)), productUrl(p) + "#pdpReviews")}
          <p class="p-sub">${esc(p.subtitle)}</p>
          <p class="p-desc">${esc(p.description)}</p>
          ${packOf(p)
            ? `<div class="p-contents"><span>In every box</span><b>${esc(contentsText(packOf(p)))}</b></div>`
            : `<div class="p-flavors" role="radiogroup" aria-label="Flavour">
            ${p.flavors.map((f, i) => `<button class="p-flavor${i === 0 ? " active" : ""}${f.color ? " has-color" : ""}" role="radio" aria-checked="${i === 0}" data-flavor="${esc(f.name)}"${flavorStyle(f)}>${esc(f.name)}</button>`).join("")}
          </div>`}
          <a class="p-more" href="${productUrl(p)}">View details <span aria-hidden="true">→</span></a>
          <div class="p-buy">
            <div class="p-price"><b>${inr(p.price)}</b>${off ? `<s>${inr(p.mrp)}</s>` : ""}</div>
            <div class="qty"><button aria-label="Decrease quantity" data-q="-1">−</button><span>1</span><button aria-label="Increase quantity" data-q="1">+</button></div>
            <button class="btn ${p.inStock ? "btn-fire" : "btn-ghost"} btn-block p-add" ${p.inStock ? "" : "disabled"}>${p.inStock ? "Add to cart" : "Out of stock"}</button>
          </div>
        </div>`;
      let flavor = p.flavors[0].name, qty = 1;
      const sachetEl = $(".p-sachet", card);
      $$(".p-flavor", card).forEach((b) => b.addEventListener("click", () => {
        $$(".p-flavor", card).forEach((x) => { x.classList.remove("active"); x.setAttribute("aria-checked", "false"); });
        b.classList.add("active"); b.setAttribute("aria-checked", "true");
        flavor = b.dataset.flavor;
        const f = p.flavors.find((x) => x.name === flavor);
        if (f) card.style.setProperty("--accent", f.color || p.accent);
        if (f && f.main) {
          const img = $(".p-img", card);
          if (!img.src.endsWith(f.main)) {
            img.classList.add("swapping");
            setTimeout(() => { img.src = f.main; img.alt = `${p.name}, ${f.name}`; img.classList.remove("swapping"); }, 220);
          }
        }
        if (sachetEl && f) {
          if (!f.image || f.image === p.image) { sachetEl.classList.add("gone"); return; }
          sachetEl.classList.add("swap");
          setTimeout(() => { sachetEl.src = f.image; sachetEl.classList.toggle("swap", false); sachetEl.classList.toggle("gone", false); }, 250);
        }
      }));
      $$(".qty button", card).forEach((b) => b.addEventListener("click", () => {
        qty = Math.max(1, Math.min(10, qty + Number(b.dataset.q)));
        $(".qty span", card).textContent = qty;
      }));
      $(".p-add", card).addEventListener("click", () => addToCart(p.id, flavor, qty));
      wrap.appendChild(card);
    });
    observeReveals();
    const min = products.filter((p) => p.inStock).reduce((m, p) => Math.min(m, p.price), Infinity);
    if (isFinite(min) && !isPdp) $("#buybarPrice").textContent = `from ${inr(min)} · delivered across India`;
    renderCreatine();
  }

  // ---------- Creatine spotlight ----------
  let crFlavor = "Fruit Fusion";
  function renderCreatine() {
    const c = productById("og-creatine");
    const btn = $("#crAdd");
    if (!c) { $("#creatine").hidden = true; return; }
    const off = c.mrp && c.mrp > c.price ? Math.round((1 - c.price / c.mrp) * 100) : 0;
    $("#crPrice").innerHTML = `<b>${inr(c.price)}</b>${off ? `<s>${inr(c.mrp)}</s>` : ""}`;
    const names = c.flavors.map((f) => f.name);
    $$("[data-cr-flavor]").forEach((b) => {
      b.hidden = !names.includes(b.dataset.crFlavor);
      const f = c.flavors.find((x) => x.name === b.dataset.crFlavor);
      if (f && safeColor(f.color)) { b.classList.add("has-color"); b.style.setProperty("--fc", f.color); b.style.setProperty("--fct", safeColor(f.text) || "#111"); }
    });
    if (!names.includes(crFlavor)) crFlavor = names[0];
    applyCrFlavor();
    btn.disabled = !c.inStock;
    btn.textContent = c.inStock ? "Add creatine to cart" : "Out of stock";
  }
  $$("[data-cr-flavor]").forEach((b) => b.addEventListener("click", () => {
    $$("[data-cr-flavor]").forEach((x) => { x.classList.toggle("active", false); x.setAttribute("aria-checked", "false"); });
    b.classList.add("active"); b.setAttribute("aria-checked", "true");
    crFlavor = b.dataset.crFlavor;
    applyCrFlavor();
  }));
  function applyCrFlavor() {
    const c = productById("og-creatine");
    if (!c) return;
    const f = flavorOf(c, crFlavor);
    const sec = $("#creatine"), img = $("#crImg");
    sec.style.setProperty("--cr", safeColor(f.color) || c.accent);
    sec.style.setProperty("--crt", safeColor(f.text) || "#111");
    if (f.main && !img.src.endsWith(f.main)) {
      img.classList.add("swapping");
      setTimeout(() => { img.src = f.main; img.alt = `${c.name}, ${f.name}`; img.classList.remove("swapping"); }, 220);
    }
    $("#crTag").textContent = `120g · ${f.name}`;
  }
  $("#crAdd").addEventListener("click", () => addToCart("og-creatine", crFlavor, 1));
  const etaText = (eta) => (/^7/.test(eta) ? "within 7 days" : "in " + eta);

  // ---------- Cart ----------
  const cartCount = $("#cartCount");
  let pending = null; // { orderId, payment } awaiting payment

  function addToCart(productId, flavor, qty) {
    const line = cart.find((l) => l.productId === productId && l.flavor === flavor);
    if (line) line.qty = Math.min(10, line.qty + qty); else cart.push({ productId, flavor, qty });
    pending = null;
    saveCart(); renderCart(); track("add_to_cart");
    cartCount.classList.remove("bump"); void cartCount.offsetWidth; cartCount.classList.add("bump");
    setTimeout(() => openCart(true), 220);
  }

  // Winter Sale maths lives in deals.js, shared with the server, so the cart shows exactly what is charged.
  const saleOn = () => !!(config.sale && config.sale.on && window.OGDeals);
  function cartCounts(lines) {
    const counts = {}, prices = {};
    lines.forEach((l) => { counts[l.productId] = (counts[l.productId] || 0) + l.qty; prices[l.productId] = l.product.price; });
    products.forEach((p) => { if (!(p.id in prices)) prices[p.id] = p.price; });
    return { counts, prices };
  }
  function cartTotals() {
    const lines = cart.map((l) => ({ ...l, product: productById(l.productId) })).filter((l) => l.product);
    const subtotal = lines.reduce((a, l) => a + l.product.price * l.qty, 0);
    let discount = 0, deals = [];
    if (saleOn() && lines.length) {
      const { counts, prices } = cartCounts(lines);
      const r = OGDeals.best(counts, prices, config.sale.deals);
      discount = Math.min(r.discount, subtotal); deals = r.applied;
    }
    const shipping = lines.length ? config.shippingFee : 0;
    // Prices are shown at MRP; the saving line is everything below MRP (everyday price + any sale deal).
    const mrpTotal = lines.reduce((a, l) => a + mrpOf(l.product) * l.qty, 0);
    const savings = mrpTotal - (subtotal - discount);
    // Influencer coupon: same maths as the server (a % of the items, rounded), and never during the sale.
    const couponOff = activeCoupon() && lines.length ? Math.min(subtotal - discount, Math.round((subtotal - discount) * coupon.percent / 100)) : 0;
    return { lines, subtotal, discount, deals, shipping, mrpTotal, savings, couponOff, total: subtotal - discount - couponOff + shipping };
  }

  // ---------- Influencer coupons ----------
  // A coupon is { code, percent } once the server has accepted it. Influencer links carry ?code=XYZ10.
  let coupon = store.get("og-coupon", null);
  const linkCode = (() => { const s = new URLSearchParams(location.search); return s.get("code") || s.get("coupon") || ""; })();
  const activeCoupon = () => (coupon && !saleOn() ? coupon : null);
  const setCoupon = (c) => { coupon = c; store.set("og-coupon", c); pending = null; };
  async function applyCoupon(code, { quiet = false } = {}) {
    try {
      const r = await api("/api/coupons/check", { method: "POST", body: JSON.stringify({ code, phone: (store.get("og-customer", {}) || {}).phone || "" }) });
      setCoupon({ code: r.code, percent: r.percent });
      if (!quiet || linkCode) showToast(`Coupon ${r.code} applied: ${r.percent}% off your order`);
      renderCart();
      return null;
    } catch (e) {
      if (quiet) setCoupon(null);
      renderCart();
      return e.message;
    }
  }
  // On load: an influencer link (?code=XYZ10) applies its code; a saved code is re-checked quietly.
  function initCoupon() {
    if (linkCode) {
      history.replaceState(null, "", location.pathname + location.hash); // keep the code out of shared/bookmarked URLs
      if (saleOn()) { showToast("Coupon codes work after the Winter Sale; sale prices already apply"); return; }
      applyCoupon(linkCode, { quiet: true }).then((err) => { if (err) showToast(err); });
    } else if (coupon && !saleOn()) applyCoupon(coupon.code, { quiet: true });
  }
  function renderCoupon() {
    const box = $("#couponBox");
    box.hidden = saleOn() || !cart.length;
    if (box.hidden) return;
    const c = activeCoupon();
    box.innerHTML = c
      ? `<div class="coupon-on"><span><b>${esc(c.code)}</b> · ${c.percent}% off applied</span><button type="button" class="coupon-remove">Remove</button></div>`
      : `<form class="coupon-form" novalidate><input name="code" placeholder="Coupon code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" aria-label="Coupon code" /><button class="btn btn-ghost btn-sm" type="submit">Apply</button></form><p class="coupon-msg" role="status"></p>`;
    if (c) $(".coupon-remove", box).addEventListener("click", () => { setCoupon(null); renderCart(); });
    else $(".coupon-form", box).addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = $("input", box), code = input.value.trim();
      if (!code) return;
      const btn = $("button", box); btn.classList.add("loading");
      const err = await applyCoupon(code);
      btn.classList.remove("loading");
      if (err) { $(".coupon-msg", $("#couponBox")).textContent = err; const i = $("#couponBox input"); if (i) i.value = code; }
    });
  }
  const mrpOf = (p) => (p.mrp && p.mrp > p.price ? p.mrp : p.price);
  // A placed order's items at MRP plus one saving line (orders placed before MRPs were recorded fall back to price).
  function orderLines(order) {
    const mrpTotal = order.items.reduce((a, i) => a + (i.mrp || i.price) * i.qty, 0);
    const savings = mrpTotal - (order.subtotal - (order.discount || 0));
    return order.items.map((i) => `<div><span>${i.qty} × ${esc(i.name.replace(/^OG\s+/, ""))} (${esc(i.flavor)})</span><b>${inr((i.mrp || i.price) * i.qty)}</b></div>`).join("") +
      (savings > 0 ? `<div class="sum-sale"><span>${order.discount ? "Winter Sale" : "Discount on MRP"}</span><b>−${inr(savings)}</b></div>` : "") +
      (order.coupon && order.coupon.discount ? `<div class="sum-sale"><span>Coupon ${esc(order.coupon.code)} (${order.coupon.percent}%)</span><b>−${inr(order.coupon.discount)}</b></div>` : "");
  }
  // Label for the saving line: the sale's name while it runs, otherwise a plain discount on MRP.
  const savingsLabel = (deals) => (saleOn() ? "Winter Sale" + (deals && deals.length ? " · " + dealsLabel(deals) : "") : "Discount on MRP");
  const dealsLabel = (deals) => deals.map((d) => d.name + (d.times > 1 ? " ×" + d.times : "")).join(" · ");

  function renderCart() {
    if (products.length) {
      const merged = [];
      cart.forEach((l) => {
        const p = productById(l.productId), pack = p && packOf(p);
        if (pack) l.flavor = pack.name;
        const same = merged.find((m) => m.productId === l.productId && m.flavor === l.flavor);
        if (same) same.qty = Math.min(10, same.qty + l.qty); else merged.push(l);
      });
      cart = merged.filter((l) => { const p = productById(l.productId); return p && p.flavors.some((f) => f.name === l.flavor); });
    }
    const { lines, deals, shipping, mrpTotal, savings, couponOff, total } = cartTotals();
    const count = cart.reduce((a, l) => a + l.qty, 0);
    $("#cartSaleRow").hidden = !savings;
    if (savings) { $("#cartSaleLabel").textContent = savingsLabel(deals); $("#cartSale").textContent = "−" + inr(savings); }
    $("#cartCouponRow").hidden = !couponOff;
    if (couponOff) { $("#cartCouponLabel").textContent = `Coupon ${coupon.code} (${coupon.percent}%)`; $("#cartCoupon").textContent = "−" + inr(couponOff); }
    renderCoupon();
    cartCount.textContent = count;
    cartCount.classList.toggle("show", count > 0);
    $("#cartSubtotal").textContent = inr(mrpTotal);
    $("#cartShipping").textContent = shipping ? inr(shipping) : "Free";
    $("#cartTotal").textContent = inr(total);
    $("#toDetails").disabled = !lines.length;
    const box = $("#cartItems");
    if (!lines.length) {
      box.innerHTML = `<div class="cart-empty"><img src="/img/logo-dark.png" alt="" />Your stack is empty.<br/>Day 01 is waiting.<br/><br/><a href="${saleOn() ? "/#sale" : "/#shop"}" class="btn btn-ghost btn-sm" id="emptyShop">Shop the lineup</a></div>`;
      $("#emptyShop").addEventListener("click", () => openCart(false));
      return;
    }
    box.innerHTML = "";
    lines.forEach((l) => {
      const p = l.product, f = p.flavors.find((x) => x.name === l.flavor);
      const row = document.createElement("div");
      row.className = "ci";
      row.innerHTML = `
        <div class="ci-thumb" style="--accent:${esc((f && f.color) || p.accent)}"><img src="${esc((f && f.main) || p.image)}" alt="" /></div>
        <div><h4>${esc(p.name)}</h4><small>${esc(f && f.contents ? contentsText(f) : f ? f.name : l.flavor)}${p.inStock ? "" : " · <b style='color:var(--danger)'>Out of stock</b>"}</small>
          <div class="qty"><button aria-label="Decrease">−</button><span>${l.qty}</span><button aria-label="Increase">+</button></div></div>
        <div class="ci-price">${inr(mrpOf(p) * l.qty)}<small class="ci-mrp">MRP</small><button class="ci-remove">Remove</button></div>`;
      const [dec, inc] = $$(".qty button", row);
      const change = (d) => { l.qty += d; const ref = cart.find((c) => c.productId === l.productId && c.flavor === l.flavor); if (ref) ref.qty = Math.min(10, l.qty); cart = cart.filter((c) => c.qty > 0); pending = null; saveCart(); renderCart(); };
      dec.addEventListener("click", () => change(-1));
      inc.addEventListener("click", () => change(1));
      $(".ci-remove", row).addEventListener("click", () => change(-l.qty));
      box.appendChild(row);
    });
    if (saleOn()) {
      const { counts, prices } = cartCounts(lines);
      const n = OGDeals.nudge(counts, prices, config.sale.deals), np = n && productById(n.productId);
      if (np && np.inStock) {
        const tip = document.createElement("div");
        tip.className = "cart-nudge";
        tip.innerHTML = `<span class="nudge-flake" aria-hidden="true">❄</span><p>Add <b>${esc(np.name.replace(/^OG\s+/, ""))}</b> and save <b>${inr(n.gain)}</b> more with the Winter Sale.</p><button class="btn btn-sm btn-fire" type="button">Add · ${inr(np.price)}</button>`;
        $("button", tip).addEventListener("click", () => addToCart(np.id, np.flavors[0].name, 1));
        box.appendChild(tip);
      }
    }
  }

  // ---------- Drawer & steps ----------
  const stepCart = $("#stepCart"), stepDetails = $("#stepDetails");
  function setStep(n) {
    stepCart.hidden = n !== 1; stepDetails.hidden = n !== 2;
    $("#cartBack").hidden = n === 1;
    $("#cartTitle").textContent = n === 1 ? "Your stack" : "Delivery";
    $$("#stepsInd span").forEach((s, i) => s.classList.toggle("on", i < n + (n === 2 ? 0 : 0)));
  }
  function openCart(open) {
    document.body.classList.toggle("cart-open", open);
    $("#cart").setAttribute("aria-hidden", String(!open));
    if (open) setStep(1);
  }
  $("#cartOpen").addEventListener("click", () => openCart(true));
  $("#cartClose").addEventListener("click", () => openCart(false));
  $("#cartOverlay").addEventListener("click", () => openCart(false));
  $("#cartBack").addEventListener("click", () => setStep(1));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!$("#modal").hidden) closeModal(); else openCart(false); setMenu(false); } });

  $("#toDetails").addEventListener("click", () => {
    const { lines } = cartTotals();
    if (!lines.length) return;
    const oos = lines.find((l) => !l.product.inStock);
    if (oos) return showToast(`${oos.product.name} is out of stock. Please remove it`);
    setStep(2);
    track("checkout_start");
    renderSummary();
    const first = $$("input", stepDetails).find((i) => !i.value);
    if (first && fine) first.focus();
  });

  // ---------- Details form ----------
  const form = stepDetails;
  const saved = store.get("og-customer", {});
  ["name", "phone", "email", "address1", "address2", "pincode", "city", "state"].forEach((k) => { if (saved[k] && form.elements[k]) form.elements[k].value = saved[k]; });

  function fieldMsg(name, msg, hint) {
    const el = form.elements[name]; if (!el) return;
    const wrap = el.closest(".field"), small = $("small", wrap);
    wrap.classList.toggle("err", !!msg && !hint);
    small.textContent = msg || "";
    small.classList.toggle("hint", !!hint);
  }
  function renderSummary() {
    const { lines, deals, shipping, mrpTotal, savings, couponOff, total } = cartTotals();
    $("#summary").innerHTML =
      lines.map((l) => `<div><span>${l.qty} × ${esc(l.product.name.replace(/^OG\s+/, ""))} (${esc(l.flavor)})</span><b>${inr(mrpOf(l.product) * l.qty)}</b></div>`).join("") +
      `<div><span>Subtotal (MRP)</span><b>${inr(mrpTotal)}</b></div>` +
      (savings ? `<div class="sum-sale"><span>${esc(savingsLabel(deals))}</span><b>−${inr(savings)}</b></div>` : "") +
      (couponOff ? `<div class="sum-sale"><span>Coupon ${esc(coupon.code)} (${coupon.percent}%)</span><b>−${inr(couponOff)}</b></div>` : "") +
      `<div><span>Shipping</span><b>${shipping ? inr(shipping) : "Free"}</b></div><div class="tot"><span>Total to pay</span><b>${inr(total)}</b></div>`;
    const upi = config.paymentMode === "upi";
    $("#payBtn").textContent = pending
      ? (upi ? `Complete UPI payment · ${inr(total)}` : `Retry payment · ${inr(total)}`)
      : (upi ? `Continue to pay ${inr(total)} via UPI` : `Pay ${inr(total)} securely`);
  }

  let pinTimer;
  form.elements.pincode.addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6);
    clearTimeout(pinTimer);
    fieldMsg("pincode", "");
    if (e.target.value.length === 6) pinTimer = setTimeout(async () => {
      try {
        const r = await api("/api/pincode/" + e.target.value);
        if (r.ok && r.priority) { form.elements.state.value = r.state; fieldMsg("state", ""); fieldMsg("pincode", `✓ Delivers to ${r.state} in ${r.eta}`, true); }
        else if (r.ok) {
          if (["Tamil Nadu", "Karnataka", "Kerala"].includes(form.elements.state.value)) form.elements.state.value = "";
          fieldMsg("pincode", "✓ We deliver here within 7 days", true);
        } else fieldMsg("pincode", "Enter a valid 6-digit pincode");
      } catch {}
    }, 250);
  });
  form.elements.phone.addEventListener("input", (e) => { e.target.value = e.target.value.replace(/[^\d+ ]/g, "").slice(0, 14); });

  function readForm() {
    const c = {};
    ["name", "phone", "email", "address1", "address2", "pincode", "city", "state"].forEach((k) => (c[k] = form.elements[k].value.trim()));
    return c;
  }
  function clientValidate(c) {
    const e = {};
    if (c.name.length < 2) e.name = "Enter your full name";
    if (!/^[6-9]\d{9}$/.test(c.phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, ""))) e.phone = "Enter a valid 10-digit mobile number";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) e.email = "Enter a valid email";
    if (c.address1.length < 5) e.address1 = "Enter your house / street address";
    if (!/^\d{6}$/.test(c.pincode)) e.pincode = "Enter a valid 6-digit pincode";
    if (c.city.length < 2) e.city = "Enter your city";
    if (!c.state) e.state = "Select your state";
    return e;
  }

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    $("#formError").textContent = "";
    if (pending) return startPayment(pending);
    const c = readForm();
    ["name", "phone", "email", "address1", "pincode", "city", "state"].forEach((k) => fieldMsg(k, ""));
    const errs = clientValidate(c);
    if (Object.keys(errs).length) { Object.entries(errs).forEach(([k, v]) => fieldMsg(k, v)); form.elements[Object.keys(errs)[0]].focus(); return; }
    store.set("og-customer", c);
    const btn = $("#payBtn");
    btn.classList.add("loading");
    try {
      const cp = activeCoupon();
      const r = await api("/api/orders", { method: "POST", body: JSON.stringify({ sid, customer: c, items: cart, couponCode: cp ? cp.code : undefined }) });
      pending = { ...r, phone: c.phone };
      startPayment(pending);
    } catch (e) {
      if (e.data && e.data.fields) Object.entries(e.data.fields).forEach(([k, v]) => fieldMsg(k, v));
      $("#formError").textContent = e.data && e.data.fields && e.data.fields.coupon
        ? `${e.data.fields.coupon}. Go back to your cart to remove the coupon.` : e.message;
    } finally {
      btn.classList.remove("loading");
    }
  });

  // ---------- Payment ----------
  function loadRazorpay() {
    if (window.Razorpay) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = resolve; s.onerror = () => reject(new Error("Could not load the payment window. Check your connection and try again."));
      document.head.appendChild(s);
    });
  }

  async function startPayment(r) {
    renderSummary();
    if (r.payment.provider === "demo") return demoPayment(r);
    if (r.payment.provider === "upi") return upiPayment(r);
    try {
      await loadRazorpay();
    } catch (e) { $("#formError").textContent = e.message; return; }
    const rzp = new window.Razorpay({
      key: r.payment.key,
      amount: r.payment.amount,
      currency: r.payment.currency,
      order_id: r.payment.gatewayOrderId,
      name: "OG · Only Gods",
      description: `Order ${r.order.id}`,
      prefill: r.payment.prefill,
      notes: { og_order_id: r.order.id },
      theme: { color: "#F7931E" },
      handler: async (resp) => {
        try {
          const v = await api(`/api/orders/${encodeURIComponent(r.order.id)}/verify`, { method: "POST", body: JSON.stringify(resp) });
          paid(v.order);
        } catch (e) { $("#formError").textContent = e.message; }
      },
      modal: { ondismiss: () => { $("#formError").textContent = "Payment not completed. Your order is saved. Tap below to try again."; } },
    });
    rzp.on("payment.failed", (resp) => { $("#formError").textContent = (resp.error && resp.error.description) || "Payment failed. Please try again."; });
    rzp.open();
  }

  function demoPayment(r) {
    openModal(`
      <div class="modal-icon demo"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/></svg></div>
      <span class="test-pill" style="margin-top:16px">Test mode</span>
      <h3 id="modalTitle">Payment gateway</h3>
      <p>Real payments are not switched on yet. This simulates a successful prepaid payment so the full order flow can be tested.</p>
      <div class="order-box"><div><span>Order</span><b class="order-id">${esc(r.order.id)}</b></div><div><span>Amount</span><b>${inr(r.order.total)}</b></div></div>
      <button class="btn btn-fire btn-block" id="demoOk">Simulate successful payment</button>
      <button class="btn btn-ghost btn-block" id="demoCancel">Cancel</button>`);
    $("#demoCancel").addEventListener("click", () => { closeModal(); $("#formError").textContent = "Payment not completed. Your order is saved. Tap below to try again."; });
    $("#demoOk").addEventListener("click", async (e) => {
      e.currentTarget.classList.add("loading");
      try { const v = await api(`/api/orders/${encodeURIComponent(r.order.id)}/demo-pay`, { method: "POST", body: "{}" }); paid(v.order); }
      catch (err) { closeModal(); $("#formError").textContent = err.message; }
    });
  }

  // Direct UPI: show QR / UPI ID, collect the UTR, then wait for the admin to verify.
  function upiPayment(r) {
    openModal(`<div id="upiMount"></div>`);
    $("#modalCard").classList.add("wide");
    window.OGUPI.render($("#upiMount"), r, {
      phone: r.phone,
      onSubmitted: submitted,
      onLater: () => { closeModal(); $("#formError").textContent = "Your order is saved. Tap below whenever you're ready to complete the UPI payment."; },
    });
    $("#modalCard").scrollTop = 0;
  }

  function submitted(order) {
    pending = null; cart = []; saveCart(); coupon = null; store.set("og-coupon", null); renderCart(); openCart(false); setStep(1);
    openModal(`
      <div class="modal-icon wait"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div>
      <h3 id="modalTitle">Payment submitted</h3>
      <p>Thanks! We're verifying your UPI payment of <b>${inr(order.total)}</b>. Once it's confirmed (usually within a few hours), your order ships to ${esc(order.city)}, ${esc(order.state)} ${esc(etaText(order.eta))}*.</p>
      <div class="order-box">
        <div><span>Order ID</span><b class="order-id">${esc(order.id)}</b></div>
        ${orderLines(order)}
        <div><span>Amount</span><b>${inr(order.total)}</b></div>
        ${order.paymentRef ? `<div><span>UPI reference</span><b>${esc(order.paymentRef)}</b></div>` : ""}
        <div><span>Status</span><b>Verifying payment</b></div>
      </div>
      <p style="font-size:13px">Save your order ID. Track it any time with your mobile number.</p>
      <a class="btn btn-ghost btn-block" href="/track?id=${encodeURIComponent(order.id)}">Track order</a>
      <button class="btn btn-fire btn-block" id="doneBtn">Done</button>`);
    $("#doneBtn").addEventListener("click", closeModal);
  }

  function paid(order) {
    pending = null; cart = []; saveCart(); coupon = null; store.set("og-coupon", null); renderCart(); openCart(false); setStep(1);
    openModal(`
      <div class="modal-icon"><svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
      <h3 id="modalTitle">You're an OG.</h3>
      <p>Payment received. Your order is confirmed and will reach ${esc(order.city)}, ${esc(order.state)} ${esc(etaText(order.eta))}*.</p>
      <div class="order-box">
        <div><span>Order ID</span><b class="order-id">${esc(order.id)}</b></div>
        ${orderLines(order)}
        <div><span>Paid</span><b>${inr(order.total)}</b></div>
      </div>
      <p style="font-size:13px">Save your order ID. Track it any time with your mobile number.</p>
      <a class="btn btn-ghost btn-block" href="/track?id=${encodeURIComponent(order.id)}">Track order</a>
      <button class="btn btn-fire btn-block" id="doneBtn">Keep moving</button>`);
    $("#doneBtn").addEventListener("click", closeModal);
    confetti();
  }

  // ---------- Modal ----------
  const modal = $("#modal");
  function openModal(html) { const c = $("#modalCard"); c.classList.remove("wide"); c.innerHTML = html; modal.hidden = false; document.body.classList.add("modal-open"); }
  function closeModal() { modal.hidden = true; document.body.classList.remove("modal-open"); }
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });

  function confetti() {
    if (reduced) return;
    const c = document.createElement("canvas"); c.className = "confetti"; document.body.appendChild(c);
    const x = c.getContext("2d"); c.width = innerWidth * dpr; c.height = innerHeight * dpr; x.scale(dpr, dpr);
    const colors = ["#F7931E", "#111111", "#8DC63F", "#FFB547", "#F7931E"];
    const bits = Array.from({ length: 160 }, () => ({ x: innerWidth / 2, y: innerHeight / 2, vx: (Math.random() - 0.5) * 16, vy: Math.random() * -16 - 4, s: Math.random() * 6 + 4, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: colors[(Math.random() * colors.length) | 0] }));
    const t0 = performance.now();
    (function frame(t) {
      x.clearRect(0, 0, innerWidth, innerHeight);
      bits.forEach((b) => { b.vy += 0.4; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.r += b.vr; x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.fillStyle = b.c; x.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); x.restore(); });
      if (t - t0 < 3200) requestAnimationFrame(frame); else c.remove();
    })(t0);
  }

  // ---------- Pincode checker ----------
  function bindPinCheck(formEl, input, out) {
  input.addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6); });
  formEl.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pin = input.value;
    out.className = "pin-result";
    if (!/^\d{6}$/.test(pin)) { out.textContent = "Enter a 6-digit pincode"; out.classList.add("no"); return; }
    try {
      const r = await api("/api/pincode/" + pin);
      if (r.ok && r.priority) { out.textContent = `✓ Express zone: we deliver to ${pin} (${r.state}) in ${r.eta}, subject to availability.`; out.classList.add("ok"); }
      else if (r.ok) { out.textContent = `✓ We deliver to ${pin} within 7 days, subject to availability.`; out.classList.add("ok"); }
      else { out.textContent = "That doesn't look like a valid pincode."; out.classList.add("no"); }
    } catch { out.textContent = "Couldn't check right now. Please try again."; out.classList.add("no"); }
  });
  }
  bindPinCheck($("#pinForm"), $("#pinInput"), $("#pinResult"));

  // ---------- Winter Sale ----------
  const shortTitle = (p) => p.shortName.replace(/\s*\+\s*Taurine$/i, "");
  const dealTitle = (d) => {
    const parts = Object.entries(d.parts);
    return parts.length === 1 ? shortTitle(productById(parts[0][0])) + (parts[0][1] > 1 ? ` × ${parts[0][1]}` : "") : parts.map(([id]) => shortTitle(productById(id))).join(" + ");
  };
  const dealReady = (d) => Object.keys(d.parts).every((id) => productById(id));
  function dealNumbers(d) {
    let mrp = 0;
    Object.entries(d.parts).forEach(([id, n]) => { const p = productById(id); mrp += (p.mrp && p.mrp > p.price ? p.mrp : p.price) * n; });
    if (Object.values(d.parts).reduce((a, n) => a + n, 0) > 1 && mrp % 1000 === 998) mrp += 1; // show combined MRPs as ...999
    return { mrp, price: d.price, save: mrp - d.price };
  }
  const unitText = (p, n) => {
    const pack = packOf(p);
    if (pack) { const per = pack.contents.reduce((a, c) => a + c.count, 0); return `${n > 1 ? n + " boxes · " : ""}${per * n} sachets`; }
    const unit = (p.subtitle.split(" · ")[0] || "").trim();
    return n > 1 ? `${n} × ${unit}` : unit;
  };
  // Which flavour goes in the cart for each item of a deal. choices: { productId: flavourName | "mix" }.
  function dealPicks(d, choices = {}) {
    const out = [];
    Object.entries(d.parts).forEach(([id, n]) => {
      const p = productById(id);
      for (let k = 0; k < n; k++) {
        const c = choices[id];
        const fl = c === "mix" ? p.flavors[k % p.flavors.length].name : p.flavors.some((f) => f.name === c) ? c : p.flavors[0].name;
        out.push({ productId: id, flavor: fl });
      }
    });
    return out;
  }
  function addDeal(picks) {
    const grouped = new Map();
    picks.forEach((x) => { const k = x.productId + "|" + x.flavor; grouped.set(k, (grouped.get(k) || 0) + 1); });
    grouped.forEach((q, k) => { const [id, fl] = k.split("|"); addToCart(id, fl, q); });
  }
  const saleBadge = (p) => {
    if (!saleOn()) return "";
    const d = config.sale.deals.find((x) => x.kind === "pair" && x.parts[p.id] && dealReady(x));
    return d ? `<span class="p-sale"><i aria-hidden="true">❄</i> ${d.parts[p.id]} for ${inr(d.price)}</span>` : "";
  };

  function startWinter() {
    if (!saleOn()) return;
    const links = $("#navLinks");
    if (links && !$(".nav-sale", links)) links.insertAdjacentHTML("afterbegin", `<a href="/#sale" class="nav-sale">Winter Sale</a>`);
    // The lineup and creatine sections are hidden during the sale, so "Shop" links lead to the deals.
    $$('a[href="#shop"], a[href="/#shop"]').forEach((a) => a.setAttribute("href", isPdp ? "/#sale" : "#sale"));
    $$('#navLinks a[href="/#creatine"]').forEach((a) => { a.hidden = true; });
    if (window.OGSanta) {
      const pair = config.sale.deals.find((d) => d.parts["og-whey"] === 2);
      const combo = config.sale.deals.find((d) => d.parts["og-whey"] === 1 && d.parts["og-creatine"] === 1);
      window.OGSanta.start({ messages: [
        "Have any doubts? Tap me to reach the OG team!",
        ...(pair ? [`Ho ho ho! 2 Whey boxes for just ${inr(pair.price)}.`] : []),
        "Need help with your order? I'm right here.",
        ...(combo ? [`Whey + Creatine combo: only ${inr(combo.price)} this winter.`] : []),
      ] });
    }
    if (isPdp) return;
    document.body.classList.add("winter");
    if (window.OGWinter) window.OGWinter.start();
    const eb = $(".hero-copy .eyebrow");
    if (eb) eb.innerHTML = `<span class="dot"></span> The Grand Winter Sale is on`;
    const cta = $(".hero-ctas .btn-fire");
    if (cta) { cta.setAttribute("href", "#sale"); $("span", cta).textContent = "Shop the sale"; }
  }

  function dealCard(d) {
    const n = dealNumbers(d), ids = Object.keys(d.parts);
    const lead = productById(ids.find((id) => packOf(productById(id))) || ids[0]);
    const accent = safeColor(lead.flavors[0].color) || safeColor(lead.accent) || "#f7931e";
    const chooser = ids.map(productById).find((p) => !packOf(p) && p.flavors.length > 1);
    // What's inside a pair of mixed boxes, e.g. "28 Swiss Choco + 28 Vanilla sachets".
    const packId = ids.find((id) => packOf(productById(id)));
    const packNote = packId ? packOf(productById(packId)).contents.map((c) => `${c.count * d.parts[packId]} ${c.name}`).join(" + ") + " sachets" : "";
    const imgs = [];
    ids.forEach((id) => { const p = productById(id); for (let k = 0; k < d.parts[id]; k++) imgs.push(p.flavors[chooser === p ? k % p.flavors.length : 0].main || p.image); });
    // Singles open the product page; pairs and combos open their own deal page.
    const href = d.kind === "single" ? productUrl(productById(ids[0])) : `/sale/${encodeURIComponent(d.id)}`;
    const el = document.createElement("article");
    el.className = `deal deal-${d.kind === "combo" ? "combo" : d.kind === "single" ? "single" : "pair"} reveal`;
    el.style.setProperty("--dc", accent);
    el.innerHTML = `
      <div class="deal-top"><span class="deal-tag">${d.kind === "combo" ? "Combo" : "Buy " + d.parts[ids[0]]}</span><a class="deal-more" href="${href}">View details <span aria-hidden="true">→</span></a></div>
      <a class="deal-visual" href="${href}" aria-label="View ${esc(dealTitle(d))} details">${imgs.slice(0, 3).map((src, i) => `<img src="${esc(src)}" alt="" loading="lazy" style="--i:${i}" />`).join("")}</a>
      <h3><a href="${href}">${esc(dealTitle(d))}</a></h3>
      <p class="deal-what">${ids.map((id) => esc(unitText(productById(id), d.parts[id]))).join(" + ")}</p>
      <div class="deal-ladder" role="group" aria-label="Price comparison">
        <div class="rung"><span>MRP</span><s>${inr(n.mrp)}</s></div>
        <div class="rung now"><span>Winter price</span><b>${inr(d.price)}</b></div>
      </div>
      <div class="deal-meter" aria-hidden="true"><i class="m-now" style="--w:${(d.price / n.mrp) * 100}%"></i></div>
      <p class="deal-save">You save <b>${inr(n.save)}</b> on MRP</p>
      ${!chooser && packNote ? `<p class="deal-note">${esc(packNote)}</p>` : ""}
      ${chooser ? `<div class="deal-choose" role="radiogroup" aria-label="${esc(shortTitle(chooser))} flavour">
        ${chooser.flavors.map((f, i) => `<button type="button" class="p-flavor${i === 0 ? " active" : ""}${f.color ? " has-color" : ""}" role="radio" aria-checked="${i === 0}" data-choice="${esc(f.name)}"${flavorStyle(f)}>${esc(f.name)}${d.parts[chooser.id] > 1 ? " ×" + d.parts[chooser.id] : ""}</button>`).join("")}
        ${d.parts[chooser.id] > 1 ? `<button type="button" class="p-flavor" role="radio" aria-checked="false" data-choice="mix">One of each</button>` : ""}
      </div>` : ""}
      <button class="btn btn-fire btn-block deal-add" type="button">${d.kind === "combo" ? "Add combo to cart" : d.kind === "single" ? "Add to cart" : "Add both to cart"}</button>`;
    let choice = chooser ? chooser.flavors[0].name : null;
    $$(".deal-choose .p-flavor", el).forEach((b) => b.addEventListener("click", () => {
      $$(".deal-choose .p-flavor", el).forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-checked", String(x === b)); });
      choice = b.dataset.choice;
    }));
    $(".deal-add", el).addEventListener("click", () => addDeal(dealPicks(d, chooser ? { [chooser.id]: choice } : {})));
    return el;
  }

  function renderSale() {
    const sec = $("#sale");
    const deals = saleOn() && !isPdp ? config.sale.deals.filter(dealReady) : [];
    sec.hidden = !deals.length;
    if (!deals.length) return;
    const maxSave = Math.max(...deals.map((d) => dealNumbers(d).save));
    $("#saleMax").textContent = inr(maxSave);
    $("#buybarTitle").textContent = "Winter Sale";
    $("#buybarPrice").textContent = `Save up to ${inr(maxSave)} on pairs & combos`;
    $("#buybarCta").setAttribute("href", "#sale");
    $("#buybarCta").textContent = "Shop the sale";
    const grid = $("#saleGrid");
    grid.innerHTML = "";
    const pairs = deals.filter((d) => d.kind !== "combo"), combos = deals.filter((d) => d.kind === "combo");
    // Single boxes at their everyday winter price, for customers who want just one.
    const singles = products.filter((p) => p.inStock && p.mrp && p.mrp > p.price)
      .map((p) => ({ id: "single-" + p.id, kind: "single", parts: { [p.id]: 1 }, price: p.price }));
    [[pairs, "sale-row pairs"], [combos, "sale-row combos"], [singles, "sale-row singles"]].forEach(([list, cls]) => {
      if (!list.length) return;
      if (cls.endsWith("singles")) grid.insertAdjacentHTML("beforeend", `<p class="sale-sub reveal">Prefer just one?</p>`);
      const row = document.createElement("div");
      row.className = cls;
      list.forEach((d) => row.appendChild(dealCard(d)));
      grid.appendChild(row);
    });
    observeReveals();
  }

  function pdpSaleBox(p) {
    const ds = saleOn() ? config.sale.deals.filter((d) => d.parts[p.id] && dealReady(d)) : [];
    if (!ds.length) return "";
    return `<div class="pdp-sale">
      <p class="pdp-sale-h"><span aria-hidden="true">❄</span> Winter Sale <a href="/#sale">All deals</a></p>
      ${ds.map((d) => { const n = dealNumbers(d); return `<button class="pdp-deal" type="button" data-deal="${esc(d.id)}">
        <span class="pd-name">${esc(dealTitle(d))}<small>Save ${inr(n.save)} on MRP</small></span>
        <span class="pd-price"><s>${inr(n.mrp)}</s><b>${inr(d.price)}</b></span>
        <span class="pd-add" aria-hidden="true">+</span></button>`; }).join("")}
    </div>`;
  }

  // ---------- Shared product/deal page blocks ----------
  const pageTrust = (upi) => `
          <ul class="pdp-trust">
            <li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/></svg><span><b>2–3 days</b> to TN, KA &amp; KL · 7 days elsewhere*</span></li>
            <li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><span><b>100% prepaid</b> · ${upi ? "pay by any UPI app" : "UPI, cards &amp; netbanking"}</span></li>
            <li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg><span><b>Certified</b> · GMP · HACCP · ISO 22000</span></li>
          </ul>

          <form class="pin-check pdp-pin" id="pdpPinForm" autocomplete="off">
            <label for="pdpPin">Check delivery to your pincode</label>
            <div class="pin-row"><input id="pdpPin" inputmode="numeric" maxlength="6" placeholder="e.g. 600001" aria-describedby="pdpPinResult" /><button class="btn btn-ghost" type="submit">Check</button></div>
            <p class="pin-result" id="pdpPinResult" role="status"></p>
          </form>`;
  const pageShipping = (upi) => `
          <details><summary>Delivery<i></i></summary><p>We deliver across India. Orders to Tamil Nadu, Karnataka and Kerala reach you in 2–3 days; everywhere else within 7 days. Both are subject to availability. Track any order on the <a href="/track">Track order</a> page.</p></details>
          <details><summary>Payment &amp; refunds<i></i></summary><p>${upi ? "All orders are prepaid by UPI. Scan our QR with GPay, PhonePe, Paytm or any UPI app at checkout." : "All orders are prepaid online via UPI, debit/credit card or netbanking."} No cash on delivery. See our <a href="/policies">policies</a> for cancellations and refunds.</p></details>`;

  // ---------- Deal page (/sale/<deal id>) ----------
  function renderDealPage(id) {
    const root = $("#pdp");
    const d = saleOn() ? config.sale.deals.find((x) => x.id === id && dealReady(x)) : null;
    if (!d) {
      document.title = "Offer ended | OG";
      root.innerHTML = `<div class="pdp-missing"><h1 class="section-title">Offer <span class="hl">ended.</span></h1><p>This Winter Sale offer isn't available right now.</p><a class="btn btn-fire" href="${saleOn() ? "/#sale" : "/#shop"}">${saleOn() ? "See all deals" : "Shop the lineup"}</a></div>`;
      return;
    }
    const n = dealNumbers(d), ids = Object.keys(d.parts), items = ids.map((pid) => ({ p: productById(pid), qty: d.parts[pid] }));
    const upi = config.paymentMode === "upi";
    const title = dealTitle(d);
    const inStock = items.every(({ p }) => p.inStock);
    const chooser = items.map((x) => x.p).find((p) => !packOf(p) && p.flavors.length > 1);
    const lead = items.find(({ p }) => packOf(p)) || items[0];
    document.title = `${title} · Winter Sale | OG`;
    root.style.setProperty("--accent", safeColor(lead.p.flavors[0].color) || safeColor(lead.p.accent) || "#f7931e");

    const imgs = [];
    const addImg = (src, alt) => { if (src && !imgs.some((i) => i.src === src)) imgs.push({ src, alt }); };
    items.forEach(({ p }) => { p.flavors.forEach((f) => addImg(f.main, `${p.name}, ${f.name}`)); addImg(p.image, p.name); });
    items.forEach(({ p }) => { const pack = packOf(p); (pack ? pack.contents : p.flavors).forEach((c) => addImg(c.image, `${c.name} sachet`)); });

    const others = config.sale.deals.filter((x) => x.id !== d.id && dealReady(x));
    const dealReviews = items.flatMap(({ p }) => reviewsFor(p));
    root.innerHTML = `
      <nav class="pdp-crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/#sale">Winter Sale</a><span>/</span><b>${esc(title)}</b></nav>
      <div class="pdp-grid">
        <div class="pdp-gallery">
          <div class="pdp-stage deal-stage">
            <span class="deal-tag deal-stage-tag">${d.kind === "combo" ? "Combo" : "Buy " + d.parts[ids[0]]}</span>
            <div class="deal-stage-imgs" id="dealHero">${items.flatMap(({ p, qty }) => Array.from({ length: qty }, (_, k) => `<img src="${esc((chooser === p ? p.flavors[k % p.flavors.length] : p.flavors[0]).main || p.image)}" alt="${esc(p.name)}" />`)).join("")}</div>
          </div>
          ${imgs.length > 1 ? `<div class="pdp-thumbs" role="list">${imgs.map((im, i) => `<button class="pdp-thumb" role="listitem" data-i="${i}" aria-label="Show image ${i + 1}"><img src="${esc(im.src)}" alt="" loading="lazy" /></button>`).join("")}</div>` : ""}
        </div>

        <div class="pdp-info">
          <p class="eyebrow">Winter Sale · ${d.kind === "combo" ? "Combo" : "Buy " + d.parts[ids[0]]}</p>
          <h1 class="pdp-title">${esc(title)}</h1>
          ${ratingLine(ratingOf(dealReviews), "#pdpReviews")}
          <p class="pdp-sub">${items.map(({ p, qty }) => esc(unitText(p, qty))).join(" + ")}</p>
          <div class="pdp-price"><b>${inr(d.price)}</b><s>MRP ${inr(n.mrp)}</s></div>
          <p class="pdp-tax">Inclusive of all taxes${config.shippingFee ? "" : " · Free shipping"} · <b class="deal-page-save">You save ${inr(n.save)} on MRP</b></p>

          <div class="pdp-pack">
            <p class="pdp-label">What's included</p>
            <div class="deal-items">
              ${items.map(({ p, qty }) => { const pack = packOf(p); return `<a class="deal-item" href="${productUrl(p)}">
                <span class="deal-item-img" style="--accent:${esc(safeColor(p.flavors[0].color) || safeColor(p.accent) || "#f7931e")}"><img src="${esc(p.flavors[0].main || p.image)}" alt="" loading="lazy" /></span>
                <span class="deal-item-body"><b>${qty > 1 ? qty + " × " : ""}${esc(p.name.replace(/^OG\s+/, ""))}</b><small>${esc(pack ? contentsText(pack).replace(/\((\d+) Sachets\)/g, (m, c) => `(${c * qty} Sachets)`) : p.subtitle)}</small><span class="deal-item-link">View product details →</span></span>
              </a>`; }).join("")}
            </div>
          </div>

          ${chooser ? `<div class="pdp-opt">
            <p class="pdp-label">${esc(shortTitle(chooser))} flavour: <b id="dealFlavorName">${esc(chooser.flavors[0].name)}</b></p>
            <div class="p-flavors" role="radiogroup" aria-label="Flavour">
              ${chooser.flavors.map((f, i) => `<button type="button" class="p-flavor${i === 0 ? " active" : ""}${f.color ? " has-color" : ""}" role="radio" aria-checked="${i === 0}" data-choice="${esc(f.name)}"${flavorStyle(f)}>${esc(f.name)}${d.parts[chooser.id] > 1 ? " ×" + d.parts[chooser.id] : ""}</button>`).join("")}
              ${d.parts[chooser.id] > 1 ? `<button type="button" class="p-flavor" role="radio" aria-checked="false" data-choice="mix">One of each</button>` : ""}
            </div>
          </div>` : ""}

          <div class="pdp-buy" id="pdpBuy">
            <button class="btn ${inStock ? "btn-fire" : "btn-ghost"} pdp-add" id="pdpAdd" ${inStock ? "" : "disabled"}>${inStock ? (d.kind === "combo" ? "Add combo to cart" : "Add both to cart") : "Out of stock"}</button>
          </div>
          ${inStock ? `<button class="btn btn-dark btn-block pdp-now" id="pdpNow">Buy it now</button>` : ""}
          ${pageTrust(upi)}
        </div>
      </div>

      <section class="faq pdp-faq">
        <div class="faq-list">
          ${items.map(({ p }, i) => { const dd = DETAILS[p.id] || { about: [p.description] }; return `<details${i === 0 ? " open" : ""}><summary>About ${esc(p.name.replace(/^OG\s+/, ""))}<i></i></summary>${dd.about.map((t) => `<p>${esc(t)}</p>`).join("")}<p><a href="${productUrl(p)}">See full product details</a></p></details>`; }).join("")}
          <details><summary>How the Winter Sale works<i></i></summary><p>Add this ${d.kind === "combo" ? "combo" : "pair"} to your cart and the winter price of ${inr(d.price)} is applied automatically at checkout. While stocks last.</p></details>
          ${pageShipping(upi)}
        </div>
      </section>

      ${reviewsSection(dealReviews, "What people say")}

      ${others.length ? `
      <section class="pdp-more">
        <p class="eyebrow">More Winter Sale deals</p>
        <div class="pdp-related">
          ${others.map((o) => { const on = dealNumbers(o), op = productById(Object.keys(o.parts)[0]); return `<a class="pdp-rel" href="/sale/${esc(o.id)}" style="--accent:${esc(safeColor(op.flavors[0].color) || safeColor(op.accent) || "#f7931e")}">
            <span class="pdp-rel-img"><img src="${esc(op.flavors[0].main || op.image)}" alt="" loading="lazy" /></span>
            <span class="pdp-rel-body"><b>${esc(dealTitle(o))}</b><small>MRP <s>${inr(on.mrp)}</s></small><span class="pdp-rel-price">${inr(o.price)}</span></span>
          </a>`; }).join("")}
        </div>
      </section>` : ""}`;

    let choice = chooser ? chooser.flavors[0].name : null;
    $$(".pdp-opt .p-flavor", root).forEach((b) => b.addEventListener("click", () => {
      $$(".pdp-opt .p-flavor", root).forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-checked", String(x === b)); });
      choice = b.dataset.choice;
      $("#dealFlavorName").textContent = choice === "mix" ? "One of each" : choice;
      const heroImgs = $$("#dealHero img", root);
      let k = 0;
      items.forEach(({ p, qty }) => { for (let j = 0; j < qty; j++, k++) if (p === chooser && heroImgs[k]) { const f = choice === "mix" ? p.flavors[j % p.flavors.length] : flavorOf(p, choice); heroImgs[k].src = f.main || p.image; } });
    }));
    $$(".pdp-thumb", root).forEach((t) => t.addEventListener("click", () => {
      const im = imgs[+t.dataset.i];
      $("#dealHero", root).innerHTML = `<img src="${esc(im.src)}" alt="${esc(im.alt)}" />`;
      $$(".pdp-thumb", root).forEach((x) => x.classList.toggle("on", x === t));
    }));
    const add = () => addDeal(dealPicks(d, chooser ? { [chooser.id]: choice } : {}));
    if (inStock) {
      $("#pdpAdd").addEventListener("click", add);
      $("#pdpNow").addEventListener("click", () => { add(); setTimeout(() => $("#toDetails").click(), 260); });
    }
    bindPinCheck($("#pdpPinForm"), $("#pdpPin"), $("#pdpPinResult"));
    bindReviews(root);

    $("#buybarTitle").textContent = title;
    $("#buybarPrice").textContent = `${inr(d.price)} · save ${inr(n.save)}`;
    const cta = $("#buybarCta");
    cta.textContent = inStock ? "Add to cart" : "Out of stock";
    cta.addEventListener("click", (e) => { e.preventDefault(); if (inStock) add(); });
    onScroll();
  }

  // ---------- Product page ----------
  // Copy here sticks to what is printed on the packs and stated elsewhere on the site.
  const HOW_PROTEIN = [
    ["Tear", "Rip open today's sachet. One a day. The box keeps you honest."],
    ["Shake", "Mix with 200–250ml of cold water or milk until smooth."],
    ["Keep moving", "Drink it after training or whenever you need a protein hit. Repeat tomorrow."],
  ];
  const DETAILS = {
    "og-whey": {
      eyebrow: "Whey protein",
      // "Made from cow's milk" belongs to whey only (yeast protein is dairy-free).
      highlights: ["24g protein per sachet", "28 sachets × 34g", "Imported from Europe", "With papain", "Made from cow's milk"],
      about: [
        "OG Whey Protein Concentrate is European-imported whey in single-serve 34g sachets. Every sachet carries 24g of protein, pre-measured so every serve is the same.",
        "Each box holds 28 sachets: 14 Swiss Choco and 14 Vanilla. Switch flavours whenever you like. One sachet a day is one box a month.",
        "Every serve also includes papain, a naturally occurring enzyme from papaya. Dairy-based protein made from cow's milk.",
      ],
      how: HOW_PROTEIN,
      gallery: ["/img/lineup.webp"],
      nutrition: "/img/nutrition-whey.webp",
      ingredients: "/img/ingredients-whey.webp",
    },
    "og-yeast": {
      eyebrow: "Dairy-free protein",
      highlights: ["24g protein per sachet", "28 sachets × 34g", "Imported from Europe", "Dairy-free"],
      about: [
        "OG Fermented Yeast Protein is a dairy-free protein source imported from Europe, in the same grab-and-go 34g sachet format.",
        "Each box holds 28 sachets: 14 Choco Berry and 14 Vanilla. Switch flavours whenever you like. Every sachet carries 24g of protein, and one sachet a day is one box a month.",
      ],
      how: HOW_PROTEIN,
      gallery: ["/img/lineup.webp"],
      nutrition: "/img/nutrition-yeast.webp",
      ingredients: "/img/ingredients-yeast.webp",
    },
    "og-creatine": {
      eyebrow: "The strength stack",
      highlights: ["120g net weight", "Creatine monohydrate", "With taurine", "Vegetarian"],
      about: [
        "OG Creatine Monohydrate + Taurine pairs the most researched strength supplement with taurine, in a 120g tub that mixes clean into water.",
        "Made to improve muscle strength, support cognitive function and boost performance, as stated on the pack.",
      ],
      how: [["Measure", "Use the serving size printed on the label."], ["Mix", "Stir into water until dissolved."], ["Follow the label", "Refer to the pack for directions."]],
      gallery: [],
      nutrition: "/img/nutrition-creatine.webp",
      ingredients: "/img/ingredients-creatine.webp",
    },
  };

  function renderPdp(id) {
    const root = $("#pdp");
    const p = productById(id);
    if (!p) {
      document.title = "Product not found | OG";
      root.innerHTML = `<div class="pdp-missing"><h1 class="section-title">Not <span class="hl">found.</span></h1><p>We couldn't find that product.</p><a class="btn btn-fire" href="/#shop">Shop the lineup</a></div>`;
      return;
    }
    const d = DETAILS[p.id] || { eyebrow: p.shortName, highlights: [], about: [p.description], how: [], gallery: [] };
    const pack = packOf(p);
    const upi = config.paymentMode === "upi";
    const name = p.name.replace(/^OG\s+/, "");
    const off = p.mrp && p.mrp > p.price ? Math.round((1 - p.price / p.mrp) * 100) : 0;
    document.title = `${p.name} | OG`;

    const imgs = [];
    const addImg = (src, alt, doc = false) => { if (src && !imgs.some((i) => i.src === src)) imgs.push({ src, alt, doc }); };
    p.flavors.forEach((f) => addImg(f.main, `${p.name}, ${f.name}`));
    addImg(p.image, p.name);
    if (pack) pack.contents.forEach((c) => addImg(c.image, `${c.name} sachet`));
    else p.flavors.forEach((f) => addImg(f.image, `${f.name} sachet`));
    d.gallery.forEach((src) => addImg(src, "OG range"));
    // Nutrition facts and ingredients go last: shown larger, with a link to open them at full size.
    addImg(d.nutrition, `${p.name} nutrition facts`, true);
    addImg(d.ingredients, `${p.name} ingredients`, true);

    const others = products.filter((x) => x.id !== p.id);
    root.style.setProperty("--accent", p.flavors[0].color || p.accent);
    root.innerHTML = `
      <nav class="pdp-crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/#shop">Shop</a><span>/</span><b>${esc(name)}</b></nav>
      <div class="pdp-grid">
        <div class="pdp-gallery">
          <div class="pdp-stage">
            <img id="pdpMain" src="${esc(imgs[0].src)}" alt="${esc(imgs[0].alt)}" />
            ${!p.inStock ? `<span class="p-badge sold">Out of stock</span>` : ""}
            <a class="pdp-zoom" id="pdpZoom" href="#" target="_blank" rel="noopener" hidden>View full size</a>
          </div>
          ${imgs.length > 1 ? `<div class="pdp-thumbs" role="list">${imgs.map((im, i) => `<button class="pdp-thumb${i === 0 ? " on" : ""}${im.doc ? " doc" : ""}" role="listitem" data-i="${i}" aria-label="${im.doc ? `Show ${im.src.includes("ingredients") ? "ingredients" : "nutrition facts"}` : `Show image ${i + 1}`}"><img src="${esc(im.src)}" alt="" loading="lazy" /></button>`).join("")}</div>` : ""}
        </div>

        <div class="pdp-info">
          <p class="eyebrow">${esc(d.eyebrow)}</p>
          <h1 class="pdp-title">${esc(name)}</h1>
          ${ratingLine(ratingOf(reviewsFor(p)), "#pdpReviews")}
          <p class="pdp-sub">${esc(p.subtitle)}</p>
          <div class="pdp-price"><b>${inr(p.price)}</b>${off ? `<s>MRP ${inr(p.mrp)}</s>` : ""}</div>
          <p class="pdp-tax">Inclusive of all taxes${config.shippingFee ? "" : " · Free shipping"}</p>
          ${p.inStock ? pdpSaleBox(p) : ""}
          ${d.highlights.length ? `<ul class="pdp-highlights">${d.highlights.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}

          ${pack ? `
          <div class="pdp-pack">
            <p class="pdp-label">What's in the box</p>
            <p class="pdp-pack-line">${esc(contentsText(pack))}</p>
            <div class="pdp-pack-items">
              ${pack.contents.map((c) => `<div class="pack-item">${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" />` : ""}<div><b>${esc(c.name)}</b><small>${c.count} sachets</small></div></div>`).join("")}
            </div>
            <p class="pdp-pack-note">Both flavours come in every box, ${pack.contents.reduce((a, c) => a + c.count, 0)} sachets in total.</p>
          </div>` : `
          <div class="pdp-opt">
            <p class="pdp-label">Flavour: <b id="pdpFlavorName">${esc(p.flavors[0].name)}</b></p>
            <div class="p-flavors" role="radiogroup" aria-label="Flavour">
              ${p.flavors.map((f, i) => `<button class="p-flavor${i === 0 ? " active" : ""}${f.color ? " has-color" : ""}" role="radio" aria-checked="${i === 0}" data-flavor="${esc(f.name)}"${flavorStyle(f)}>${esc(f.name)}</button>`).join("")}
            </div>
          </div>`}

          <div class="pdp-buy" id="pdpBuy">
            <div class="qty"><button aria-label="Decrease quantity" data-q="-1">−</button><span>1</span><button aria-label="Increase quantity" data-q="1">+</button></div>
            <button class="btn ${p.inStock ? "btn-fire" : "btn-ghost"} pdp-add" id="pdpAdd" ${p.inStock ? "" : "disabled"}>${p.inStock ? "Add to cart" : "Out of stock"}</button>
          </div>
          ${p.inStock ? `<button class="btn btn-dark btn-block pdp-now" id="pdpNow">Buy it now</button>` : ""}

          ${pageTrust(upi)}
        </div>
      </div>

      <section class="faq pdp-faq">
        <div class="faq-list">
          <details open><summary>Description<i></i></summary>${d.about.map((t) => `<p>${esc(t)}</p>`).join("")}</details>
          ${d.how.length ? `<details><summary>How to use<i></i></summary><ol class="pdp-how">${d.how.map(([h, t]) => `<li><b>${esc(h)}</b><span>${esc(t)}</span></li>`).join("")}</ol></details>` : ""}
          ${pageShipping(upi)}
        </div>
      </section>

      ${reviewsSection(reviewsFor(p), `What people say about ${name}`)}

      ${others.length ? `
      <section class="pdp-more">
        <p class="eyebrow">Complete your stack</p>
        <div class="pdp-related">
          ${others.map((o) => `<a class="pdp-rel" href="${productUrl(o)}" style="--accent:${esc(safeColor(o.flavors[0].color) || safeColor(o.accent) || "#f7931e")}">
            <span class="pdp-rel-img"><img src="${esc(o.flavors[0].main || o.image)}" alt="" loading="lazy" /></span>
            <span class="pdp-rel-body"><b>${esc(o.name.replace(/^OG\s+/, ""))}</b><small>${esc(o.subtitle)}</small><span class="pdp-rel-price">${inr(o.price)}</span></span>
          </a>`).join("")}
        </div>
      </section>` : ""}`;

    let flavor = p.flavors[0].name, qty = 1;
    const main = $("#pdpMain", root), zoom = $("#pdpZoom", root), stage = main.parentElement;
    const show = (src, alt) => {
      if (main.src.endsWith(src)) return;
      const doc = imgs.some((i) => i.src === src && i.doc);
      main.classList.add("swapping");
      setTimeout(() => {
        main.src = src; main.alt = alt; main.classList.remove("swapping");
        stage.classList.toggle("doc", doc); zoom.hidden = !doc; zoom.href = src;
      }, 180);
      $$(".pdp-thumb", root).forEach((t) => t.classList.toggle("on", imgs[+t.dataset.i].src === src));
    };
    $$(".pdp-thumb", root).forEach((t) => t.addEventListener("click", () => show(imgs[+t.dataset.i].src, imgs[+t.dataset.i].alt)));
    main.addEventListener("click", () => { if (!zoom.hidden) window.open(zoom.href, "_blank", "noopener"); });
    $$(".pdp-opt .p-flavor", root).forEach((b) => b.addEventListener("click", () => {
      $$(".pdp-opt .p-flavor", root).forEach((x) => { x.classList.remove("active"); x.setAttribute("aria-checked", "false"); });
      b.classList.add("active"); b.setAttribute("aria-checked", "true");
      flavor = b.dataset.flavor;
      $("#pdpFlavorName").textContent = flavor;
      const f = flavorOf(p, flavor);
      root.style.setProperty("--accent", f.color || p.accent);
      if (f.main) show(f.main, `${p.name}, ${f.name}`);
    }));
    $$(".pdp-buy .qty button", root).forEach((b) => b.addEventListener("click", () => {
      qty = Math.max(1, Math.min(10, qty + Number(b.dataset.q)));
      $(".pdp-buy .qty span", root).textContent = qty;
    }));
    const add = () => addToCart(p.id, flavor, qty);
    $$(".pdp-deal", root).forEach((b) => b.addEventListener("click", () => {
      const d = config.sale.deals.find((x) => x.id === b.dataset.deal);
      if (d) addDeal(dealPicks(d, { [p.id]: flavor }));
    }));
    if (p.inStock) {
      $("#pdpAdd").addEventListener("click", add);
      $("#pdpNow").addEventListener("click", () => { add(); setTimeout(() => $("#toDetails").click(), 260); });
    }
    bindPinCheck($("#pdpPinForm"), $("#pdpPin"), $("#pdpPinResult"));
    bindReviews(root);

    // Mobile bar: name, price and a quick add once the main button scrolls away.
    $("#buybarTitle").textContent = name;
    $("#buybarPrice").textContent = inr(p.price) + (pack ? ` · ${pack.contents.map((c) => c.count).join(" + ")} sachets` : "");
    const cta = $("#buybarCta");
    cta.textContent = p.inStock ? "Add to cart" : "Out of stock";
    cta.addEventListener("click", (e) => { e.preventDefault(); if (p.inStock) add(); });
    onScroll();
  }

  // Payment wording follows the live payment mode (elements carry the UPI-only text in data-upi).
  function applyPaymentCopy() {
    if (config.paymentMode !== "upi") return;
    $$("[data-upi]").forEach((el) => { el.innerHTML = el.dataset.upi; });
  }

  // ---------- Boot ----------
  renderCart();
  Promise.all([api("/api/config"), api("/api/products")])
    .then(([c, p]) => { config = c; products = p.products; applyPaymentCopy(); startWinter(); renderProducts(); renderSale(); renderCart(); if (pdpMatch) renderPdp(pdpMatch[1]); else if (dealMatch) renderDealPage(dealMatch[1]); initCoupon(); })
    .catch(() => { if (isPdp) $("#pdp").innerHTML = `<p class="pdp-missing">Couldn't load this product. Please refresh the page.</p>`; $("#products").innerHTML = `<p style="grid-column:1/-1;text-align:center;color:var(--muted)">Couldn't load products. Please refresh the page.</p>`; });
})();
