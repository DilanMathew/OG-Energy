/* OG · order tracking page (track.html). Kept out of the HTML so the Content-Security-Policy can block inline scripts. */
(() => {
  const $ = (s) => document.querySelector(s);
  const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (d) => d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "";
  const q = new URLSearchParams(location.search);
  if (q.get("id")) $("#t-id").value = q.get("id");
  try { const c = JSON.parse(localStorage.getItem("og-customer") || "{}"); if (c.phone) $("#t-phone").value = c.phone; } catch {}

  const STEPS = [["paid", "Payment received"], ["packed", "Packed"], ["shipped", "Shipped"], ["delivered", "Delivered"]];
  $("#trackForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#err").textContent = ""; $("#result").innerHTML = "";
    const btn = $("#go"); btn.classList.add("loading");
    try {
      const res = await fetch("/api/orders/lookup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: $("#t-id").value.trim(), phone: $("#t-phone").value }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Not found");
      const o = data.order;
      const idx = STEPS.findIndex((s) => s[0] === o.status);
      const isUpi = o.paymentProvider === "upi";
      let body = "";
      if (o.status === "pending_payment" && isUpi) body = `<div class="status-i"><b>Awaiting payment.</b> This order is saved but not yet paid. Complete the UPI payment to confirm it.</div>
        <button class="btn btn-fire btn-block" id="payNow" type="button">Complete payment · ${inr(o.total)}</button><div id="upiPanel"></div>`;
      else if (o.status === "pending_payment") body = `<div class="status-x">Payment for this order was not completed, so it has not been confirmed. Please place the order again from the shop.</div>`;
      else if (o.status === "verifying") body = `<ol class="timeline"><li class="now">Payment submitted, verifying${o.paymentRef ? `<small>UPI reference ${esc(o.paymentRef)}</small>` : ""}</li>${STEPS.map((s) => `<li>${s[1]}</li>`).join("")}</ol>
        <div class="status-i">We're matching your UPI payment with our account. Your order is confirmed as soon as it's verified, usually within a few hours. Delivery to ${esc(o.city)}, ${esc(o.state)} takes ${esc(o.eta)} from confirmation, subject to availability.</div>`;
      else if (o.status === "cancelled" || o.status === "refunded") body = `<div class="status-x">This order was ${esc(o.status)}. ${o.status === "refunded" ? "The refund goes back to your original payment method." : ""}</div>`;
      else body = `<ol class="timeline">${STEPS.map((s, i) => `<li class="${i <= idx ? "done" : ""}">${s[1]}${i === 0 ? `<small>${fmt(o.paidAt)}</small>` : ""}${s[0] === "shipped" && o.tracking && idx >= 2 ? `<small>Tracking: ${esc(o.tracking)}</small>` : ""}</li>`).join("")}</ol>
        ${o.status !== "delivered" ? `<p style="color:var(--muted);font-size:14px">Expected delivery to ${esc(o.city)}, ${esc(o.state)} within ${esc(o.eta)} of payment, subject to availability.</p>` : ""}`;
      $("#result").innerHTML = `
        <div class="order-box" style="margin-top:22px">
          <div><span>Order</span><b class="order-id">${esc(o.id)}</b></div>
          ${o.items.map((i) => `<div><span>${i.qty} × ${esc(i.name)} (${esc(i.flavor)})</span><b>${inr(i.qty * (i.mrp || i.price))}</b></div>`).join("")}
          ${(() => { const s = o.items.reduce((a, i) => a + (i.mrp || i.price) * i.qty, 0) - (o.subtotal - (o.discount || 0)); return s > 0 ? `<div><span>${o.discount ? "Winter Sale" : "Discount on MRP"}</span><b style="color:var(--ok)">−${inr(s)}</b></div>` : ""; })()}
          ${o.coupon && o.coupon.discount ? `<div><span>Coupon ${esc(o.coupon.code)} (${o.coupon.percent}%)</span><b style="color:var(--ok)">−${inr(o.coupon.discount)}</b></div>` : ""}
          <div><span>Total</span><b>${inr(o.total)}</b></div>
        </div>${body}`;
      const payNow = $("#payNow");
      if (payNow) payNow.addEventListener("click", () => openUpi(o.id, payNow));
    } catch (err) { $("#err").textContent = err.message; }
    finally { btn.classList.remove("loading"); }
  });
  async function openUpi(id, btn) {
    $("#err").textContent = "";
    btn.classList.add("loading");
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(id)}/upi`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: $("#t-phone").value }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't load payment details. Please try again.");
      btn.hidden = true;
      const panel = $("#upiPanel");
      panel.className = "upi-inline";
      window.OGUPI.render(panel, data, { phone: $("#t-phone").value, onSubmitted: () => $("#trackForm").requestSubmit() });
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) { $("#err").textContent = err.message; }
    finally { btn.classList.remove("loading"); }
  }
  if (q.get("id") && $("#t-phone").value) $("#trackForm").requestSubmit();
})();
