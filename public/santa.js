/* OG · Santa helper. A small animated Santa in the bottom-right corner while the Winter Sale is on.
   He appears once the visitor scrolls down, waves, rotates a few short messages, and opens a contact
   card (WhatsApp, call, email, track order) when tapped. Started by app.js. */
(function () {
  "use strict";

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch {} },
  };

  // Contact details are read from the page so they stay in one place; these are the fallbacks.
  function contacts() {
    const href = (sel, fallback) => { const a = document.querySelector(sel); return a ? a.getAttribute("href") : fallback; };
    return {
      whatsapp: "https://wa.me/919842121163?text=" + encodeURIComponent("Hi OG! I have a question."),
      phone: href('a[href^="tel:"]', "tel:+919842121163"),
      email: href('a[href^="mailto:"]', "mailto:oonlygods@outlook.com"),
    };
  }

  const SANTA = `<svg viewBox="0 0 124 132" aria-hidden="true" class="santa-svg">
      <g class="s-arm"><path d="M96 112 L110 84" stroke="#c4202b" stroke-width="13" stroke-linecap="round"/><rect x="101" y="80" width="17" height="7" rx="3.5" fill="#fff" transform="rotate(-62 109 84)"/><circle cx="114" cy="72" r="8.5" fill="#1d6b45"/><path d="M107 70c1-5 5-7 9-6" stroke="#2d8a5a" stroke-width="3" fill="none" stroke-linecap="round"/></g>
      <path d="M12 132c0-26 20-40 50-40s50 14 50 40z" fill="#c4202b"/>
      <path d="M57 96h10v36H57z" fill="#fff"/>
      <path d="M24 60c-5 26 14 50 38 50s43-24 38-50c-8 9-22 13-38 13S32 69 24 60z" fill="#fff" stroke="#e3e8ee" stroke-width="1.5"/>
      <circle cx="62" cy="58" r="25" fill="#f6c8a4"/>
      <g class="s-eyes"><ellipse cx="52" cy="55" rx="2.8" ry="3.4" fill="#2b1d16"/><ellipse cx="72" cy="55" rx="2.8" ry="3.4" fill="#2b1d16"/></g>
      <path d="M46 48c3-3 8-3 11-1M67 47c3-2 8-2 11 1" stroke="#fff" stroke-width="3.4" stroke-linecap="round" fill="none"/>
      <circle cx="45" cy="64" r="5" fill="#f0968b" opacity=".55"/><circle cx="79" cy="64" r="5" fill="#f0968b" opacity=".55"/>
      <path d="M54 76c4 4 12 4 16 0" stroke="#8a3b2e" stroke-width="2.2" stroke-linecap="round" fill="none"/>
      <path d="M62 70c-6-7-19-5-21 4 8-2 14 0 21-2 7 2 13 0 21 2-2-9-15-11-21-4z" fill="#fff" stroke="#e3e8ee" stroke-width="1.2"/>
      <circle cx="62" cy="64" r="4.6" fill="#e9897b"/>
      <path d="M33 40c2-22 20-34 42-31 14 2 24 12 28 26l-6 3c-4-9-11-14-19-13 5 6 8 13 10 20z" fill="#d42a35"/>
      <rect x="30" y="35" width="66" height="14" rx="7" fill="#fff" stroke="#e3e8ee" stroke-width="1.2"/>
      <circle cx="103" cy="40" r="8" fill="#fff" stroke="#e3e8ee" stroke-width="1.2"/>
    </svg>`;

  const ICONS = {
    whatsapp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 11.6A8.5 8.5 0 0 1 8 19l-4.5 1.2L4.7 16A8.5 8.5 0 1 1 20.5 11.6z"/><path d="M9 9.2c.3 2.6 2.4 4.9 5.2 5.6l1.3-1.3 2 .8"/></svg>`,
    phone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>`,
    email: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>`,
    track: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/></svg>`,
  };

  function start({ messages = ["Have any doubts? Tap me!"] } = {}) {
    if (document.getElementById("santa")) return;
    const c = contacts();
    const el = document.createElement("div");
    el.className = "santa";
    el.id = "santa";
    el.innerHTML = `
      <div class="santa-bubble" id="santaBubble" role="status" aria-live="polite"><span id="santaMsg"></span><button type="button" class="santa-x" id="santaMute" aria-label="Hide Santa's messages">×</button></div>
      <div class="santa-card" id="santaCard" role="dialog" aria-label="Contact the OG team" hidden>
        <p class="sc-h">Ho ho ho! How can we help?</p>
        <p class="sc-sub">Questions about an order, delivery or the Winter Sale? Reach the OG team directly.</p>
        <a class="sc-row sc-wa" href="${c.whatsapp}" target="_blank" rel="noopener">${ICONS.whatsapp}<span><b>Chat on WhatsApp</b><small>Fastest reply</small></span></a>
        <a class="sc-row" href="${c.phone}">${ICONS.phone}<span><b>Call us</b><small>${c.phone.replace(/^tel:\+?91/, "+91 ").replace(/(\d{5})(\d{5})$/, "$1 $2")}</small></span></a>
        <a class="sc-row" href="${c.email}">${ICONS.email}<span><b>Email us</b><small>${c.email.replace(/^mailto:/, "")}</small></span></a>
        <a class="sc-row" href="/track">${ICONS.track}<span><b>Track my order</b><small>Order ID + mobile number</small></span></a>
      </div>
      <button type="button" class="santa-btn" id="santaBtn" aria-label="Questions? Contact the OG team" aria-expanded="false" aria-controls="santaCard">${SANTA}</button>`;
    document.body.appendChild(el);

    const bubble = el.querySelector("#santaBubble"), msg = el.querySelector("#santaMsg"), card = el.querySelector("#santaCard"), btn = el.querySelector("#santaBtn");
    let shown = false, muted = store.get("og-santa-muted") === "1", i = 0, timer = null;

    const setOpen = (open) => {
      card.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      el.classList.toggle("open", open);
      if (open) { bubble.classList.remove("show"); const first = card.querySelector("a"); if (first && window.matchMedia("(pointer: fine)").matches) first.focus({ preventScroll: true }); }
    };
    // Show a message for a few seconds, rest, then the next one.
    const cycle = () => {
      clearTimeout(timer);
      if (muted || !shown || !card.hidden) return;
      msg.textContent = messages[i % messages.length];
      i += 1;
      bubble.classList.add("show");
      timer = setTimeout(() => { bubble.classList.remove("show"); timer = setTimeout(cycle, 4500); }, 5500);
    };

    btn.addEventListener("click", () => { setOpen(card.hidden); if (card.hidden) timer = setTimeout(cycle, 3000); });
    el.querySelector("#santaMute").addEventListener("click", (e) => { e.stopPropagation(); muted = true; store.set("og-santa-muted", "1"); bubble.classList.remove("show"); clearTimeout(timer); });
    bubble.addEventListener("click", () => setOpen(true));
    document.addEventListener("click", (e) => { if (!card.hidden && !el.contains(e.target)) { setOpen(false); timer = setTimeout(cycle, 3000); } });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !card.hidden) { setOpen(false); btn.focus(); } });

    // Appear once the visitor has scrolled a little way down the page.
    const onScroll = () => {
      const want = window.scrollY > Math.min(window.innerHeight * 0.5, 420);
      if (want === shown) return;
      shown = want;
      el.classList.toggle("in", shown);
      if (shown) timer = setTimeout(cycle, reduced ? 400 : 1100);
      else { bubble.classList.remove("show"); setOpen(false); clearTimeout(timer); }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  window.OGSanta = { start };
})();
