// OG · storefront + order API + admin dashboard. Data lives in PostgreSQL (lib/db.js).
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const db = require("./lib/db");
const pay = require("./lib/payments");
const { buildDemoOrders } = require("./lib/demo");
const totp = require("./lib/totp");
const Deals = require("./public/deals.js");

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, "public");
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
// Two-step sign-in: when set, admin login also needs the 6-digit code from an authenticator app.
// Generate a value in Admin → Settings → Two-step sign-in. Remove the variable to switch it off.
const ADMIN_TOTP_SECRET = String(process.env.ADMIN_TOTP_SECRET || "").toUpperCase().replace(/[\s=-]/g, "");
const TWO_FACTOR = totp.isValidSecret(ADMIN_TOTP_SECRET);
const MIN_PASSWORD_LENGTH = 12;
const WEAK_PASSWORD = ADMIN_PASSWORD.length > 0 && ADMIN_PASSWORD.length < MIN_PASSWORD_LENGTH;
if (!process.env.SESSION_SECRET) console.warn("[og] SESSION_SECRET not set; admin sessions reset on every restart.");
if (!ADMIN_PASSWORD) console.warn("[og] ADMIN_PASSWORD not set; admin login is disabled.");
if (WEAK_PASSWORD) console.warn(`[og] ADMIN_PASSWORD is shorter than ${MIN_PASSWORD_LENGTH} characters; use a longer one.`);
if (ADMIN_TOTP_SECRET && !TWO_FACTOR) console.warn("[og] ADMIN_TOTP_SECRET is not a valid secret; two-step sign-in is OFF.");
console.log(`[og] admin two-step sign-in: ${TWO_FACTOR ? "on" : "off"}`);
console.log(`[og] payment mode: ${pay.mode} · database: ${db.DB_LABEL}`);

// ---------------- Delivery rules ----------------
// Priority states (2–3 days), identified by pincode prefix: Tamil Nadu 60–66, Karnataka 56–59, Kerala 67–69.
// Everywhere else in India: within 7 days. Both are subject to availability.
const PRIORITY = {
  "Tamil Nadu": ["60", "61", "62", "63", "64", "65", "66"],
  Karnataka: ["56", "57", "58", "59"],
  Kerala: ["67", "68", "69"],
};
const ALL_STATES = [
  "Tamil Nadu", "Karnataka", "Kerala",
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
  "Jharkhand", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland",
  "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
];
// Territories whose pincodes share a priority-state prefix (e.g. Puducherry 605xxx, Lakshadweep 682xxx).
const PREFIX_EXEMPT = new Set(["Puducherry", "Lakshadweep"]);
const ETA_FAST = "2–3 days";
const ETA_STD = "7 days";
const etaFor = (state) => (PRIORITY[state] ? ETA_FAST : ETA_STD);
function priorityStateForPincode(pin) {
  if (!/^[1-9]\d{5}$/.test(pin)) return null;
  const p = pin.slice(0, 2);
  return Object.keys(PRIORITY).find((s) => PRIORITY[s].includes(p)) || null;
}

// ---------------- Helpers ----------------
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
};
// Version tag for CSS/JS URLs, derived from their contents at startup.
const ASSET_VERSION = (() => {
  const h = crypto.createHash("sha1");
  for (const f of ["styles.css", "app.js", "upi.js", "track.js", "deals.js", "winter.js", "santa.js", "testimonials.js", "admin/admin.css", "admin/admin.js"]) {
    try { h.update(fs.readFileSync(path.join(ROOT, f))); } catch {}
  }
  return h.digest("hex").slice(0, 10);
})();
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".json", ".svg", ".txt"]);

const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "X-Frame-Options": "DENY",
};
// Browsers only honour HSTS over HTTPS, so it is sent on HTTPS requests only (see isHttps).
const HSTS = "max-age=15552000";
// Pages may run only our own scripts plus Razorpay Checkout, and may not be framed by other sites.
// Inline style attributes are used throughout the UI, so styles keep 'unsafe-inline'; scripts do not.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://*.razorpay.com",
  "connect-src 'self' https://*.razorpay.com",
  "frame-src https://*.razorpay.com",
  "form-action 'self' https://*.razorpay.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

function json(res, status, body, extra = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, { ...BASE_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra });
  res.end(data);
}
const fail = (res, status, error) => json(res, status, { error });

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0, tooBig = false;
    const chunks = [];
    req.on("data", (c) => {
      if (tooBig) return; // keep draining so a proper 413 reply can be sent (requestTimeout caps slow senders)
      size += c.length;
      if (size > limit) { tooBig = true; chunks.length = 0; reject(Object.assign(new Error("Payload too large"), { status: 413 })); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
async function readJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  let body;
  try { body = JSON.parse(raw); } catch { throw Object.assign(new Error("Invalid JSON"), { status: 400 }); }
  // Every route expects an object; `null`, arrays and bare values are rejected up front.
  if (!body || typeof body !== "object" || Array.isArray(body)) throw Object.assign(new Error("Invalid request"), { status: 400 });
  return body;
}

// The visitor's address for rate limiting. Each proxy in front of the app appends the address it saw to
// X-Forwarded-For, and everything to the left of those entries is whatever the visitor sent, so it can be
// forged. Count TRUST_PROXY_HOPS entries from the right (default 1: Railway's edge); 0 ignores the header.
const PROXY_HOPS = (() => {
  const n = parseInt(process.env.TRUST_PROXY_HOPS ?? "1", 10);
  return Number.isInteger(n) && n >= 0 ? n : 1;
})();
function clientIp(req) {
  const socketIp = req.socket.remoteAddress || "?";
  if (!PROXY_HOPS) return socketIp;
  const hops = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
  return hops.length >= PROXY_HOPS ? hops[hops.length - PROXY_HOPS] : socketIp;
}
const isHttps = (req) => req.headers["x-forwarded-proto"] === "https";

// Rate-limit key for an address. One IPv6 customer line is given a whole /64 (2^64 addresses), so IPv6
// visitors are grouped by their /64 network; otherwise one person could use a fresh address per request.
function limitKey(ip) {
  let a = String(ip).replace(/^::ffff:(?=\d+\.)/i, ""); // IPv4-mapped IPv6 → plain IPv4
  if (!a.includes(":")) return a;
  a = a.split("%")[0].toLowerCase();
  const [head, tail = ""] = a.split("::");
  const h = head ? head.split(":") : [];
  const t = a.includes("::") && tail ? tail.split(":") : [];
  const groups = a.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(":") + "::/64";
}

// Simple in-memory rate limiter
const buckets = new Map();
function rateLimit(name, req, max, windowMs) {
  const key = name + ":" + limitKey(clientIp(req));
  const t = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < t) { buckets.set(key, { n: 1, reset: t + windowMs }); return true; }
  b.n++;
  return b.n <= max;
}
setInterval(() => { const t = Date.now(); for (const [k, b] of buckets) if (b.reset < t) buckets.delete(k); }, 60000).unref();

// ---------------- Admin session ----------------
const COOKIE = "og_admin";
const SESSION_HOURS = 12;
// The signing key also depends on the admin password and two-step secret, so changing either one on the
// server signs every existing session out. "Sign out all devices" bumps a counter stored in the database.
const SESSION_KEY = crypto.createHmac("sha256", SESSION_SECRET)
  .update("og-admin-session|" + crypto.createHash("sha256").update(ADMIN_PASSWORD).digest("hex") + "|" + ADMIN_TOTP_SECRET)
  .digest();
const sign = (s) => crypto.createHmac("sha256", SESSION_KEY).update(s).digest("base64url");
const sessionEpoch = async () => parseInt(await db.getSetting("admin_session_epoch", "0"), 10) || 0;
async function makeToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_HOURS * 3600e3, ep: await sessionEpoch() })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}
async function verifyToken(tok) {
  if (!tok || !tok.includes(".")) return false;
  const [payload, sig] = tok.split(".");
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  let data;
  try { data = JSON.parse(Buffer.from(payload, "base64url").toString()); } catch { return false; }
  return !!data && data.exp > Date.now() && data.ep === (await sessionEpoch());
}
function getCookie(req, name) {
  const m = (req.headers.cookie || "").split(";").map((s) => s.trim()).find((s) => s.startsWith(name + "="));
  if (!m) return "";
  try { return decodeURIComponent(m.slice(name.length + 1)); } catch { return ""; }
}
const isAdmin = (req) => verifyToken(getCookie(req, COOKIE));
function passwordMatches(input) {
  const a = crypto.createHash("sha256").update(String(input)).digest();
  const b = crypto.createHash("sha256").update(ADMIN_PASSWORD).digest();
  return ADMIN_PASSWORD.length > 0 && crypto.timingSafeEqual(a, b);
}
// A two-step code can be used once: remember the newest time step accepted.
let lastTotpStep = -1;
function totpMatches(code) {
  if (!TWO_FACTOR) return true;
  const step = totp.verify(ADMIN_TOTP_SECRET, code);
  if (step === null || step <= lastTotpStep) return false;
  lastTotpStep = step;
  return true;
}
/** Password (and two-step code, when on) check shared by login and sensitive settings changes. */
function checkAdminCredentials(req, b, what) {
  const ok = passwordMatches(b.password || "") && totpMatches(b.code);
  if (!ok) console.warn(`[og] security: failed admin ${what} from ${clientIp(req)}`);
  return ok;
}

// ---------------- WhatsApp reorder reminder ----------------
const DEFAULT_REMINDER =
  "Hi {name}! 👋 Your {product} sachets are almost over. They run out around {date}.\n\n" +
  "Reorder now so you don't miss a day: {link}\n\nTeam OG";
const reminderTemplate = () => db.getSetting("reminder_template", DEFAULT_REMINDER);

// ---------------- Direct UPI ----------------
const DEFAULT_UPI_PAYEE = "Hirthik Jebasekaran J"; // name on the UPI QR
async function upiConfig() {
  const vpa = (await db.getSetting("upi_id", "")) || pay.UPI_ID_ENV;
  const payee = (await db.getSetting("upi_payee", "")) || pay.UPI_PAYEE_ENV || DEFAULT_UPI_PAYEE;
  return { vpa: pay.isValidVpa(vpa) ? vpa : "", payee };
}

// ---------------- Validation ----------------
const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
function validateCustomer(c = {}) {
  const out = {
    name: clean(c.name, 80),
    phone: clean(c.phone, 15).replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, ""),
    email: clean(c.email, 120).toLowerCase(),
    address1: clean(c.address1, 200),
    address2: clean(c.address2, 200),
    city: clean(c.city, 60),
    state: clean(c.state, 30),
    pincode: clean(c.pincode, 6),
  };
  const errors = {};
  if (out.name.length < 2) errors.name = "Enter your full name";
  if (!/^[6-9]\d{9}$/.test(out.phone)) errors.phone = "Enter a valid 10-digit mobile number";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(out.email)) errors.email = "Enter a valid email";
  if (out.address1.length < 5) errors.address1 = "Enter your house / street address";
  if (out.city.length < 2) errors.city = "Enter your city";
  if (!ALL_STATES.includes(out.state)) errors.state = "Select your state";
  const pinState = priorityStateForPincode(out.pincode);
  if (!/^[1-9]\d{5}$/.test(out.pincode)) errors.pincode = "Enter a valid 6-digit pincode";
  else if (!PREFIX_EXEMPT.has(out.state)) {
    if (PRIORITY[out.state] && pinState !== out.state) errors.pincode = `This pincode is not in ${out.state}`;
    else if (pinState && pinState !== out.state) errors.pincode = `This pincode is in ${pinState}`;
  }
  return { customer: out, errors };
}

const saleOn = async () => (await db.getSetting("winter_sale", "0")) === "1";

const normCode = (v) => String(v == null ? "" : v).toUpperCase().replace(/[\s-]/g, "").slice(0, 24);
const isCode = (v) => /^[A-Z0-9]{3,20}$/.test(v);
const couponError = (msg) => Object.assign(new Error(msg), { status: 400, fields: { coupon: msg } });

/** A coupon a customer typed, checked for use now (not during the Winter Sale). Returns the coupon or throws. */
async function usableCoupon(rawCode, phone) {
  const code = normCode(rawCode);
  if (!isCode(code)) throw couponError("Enter a valid coupon code");
  if (await saleOn()) throw couponError("Coupons can't be used during the Winter Sale; sale prices already apply");
  const c = await db.getCoupon(code);
  if (!c) throw couponError("That coupon code doesn't exist");
  const err = await db.couponLimitError(c, phone);
  if (err) throw couponError(err);
  return c;
}

async function priceCart(rawItems, couponCode, phone) {
  if (!Array.isArray(rawItems) || !rawItems.length) throw Object.assign(new Error("Your cart is empty"), { status: 400 });
  if (rawItems.length > 20) throw Object.assign(new Error("Too many items"), { status: 400 });
  const merged = new Map();
  for (const it of rawItems) {
    const product = await db.getProduct(String(it.productId || ""));
    if (!product || !product.active) throw Object.assign(new Error("A product in your cart is no longer available"), { status: 400 });
    const flavor = product.flavors.find((f) => f.name === it.flavor);
    if (!flavor) throw Object.assign(new Error(`Choose a valid flavour for ${product.name}`), { status: 400 });
    const qty = Math.floor(Number(it.qty));
    if (!(qty >= 1 && qty <= 10)) throw Object.assign(new Error("Quantity must be between 1 and 10"), { status: 400 });
    const key = product.id + "|" + flavor.name;
    const prev = merged.get(key);
    // mrp is kept on the order so confirmations and the track page can show savings against MRP.
    const mrp = product.mrp && product.mrp > product.price ? product.mrp : product.price;
    merged.set(key, { productId: product.id, name: product.name, flavor: flavor.name, price: product.price, mrp, qty: (prev ? prev.qty : 0) + qty, product });
  }
  const items = [...merged.values()];
  // The same item sent on several lines is merged above, so the limit is checked again on the totals.
  if (items.some((it) => it.qty > 10)) throw Object.assign(new Error("You can order up to 10 of each item"), { status: 400 });
  const perProduct = {};
  for (const it of items) perProduct[it.productId] = (perProduct[it.productId] || 0) + it.qty;
  for (const it of items) {
    const p = it.product;
    if (!p.inStock) throw Object.assign(new Error(`${p.name} is currently out of stock`), { status: 409 });
    if (p.stock !== null && perProduct[p.id] > p.stock) throw Object.assign(new Error(`Only ${p.stock} left of ${p.name}`), { status: 409 });
  }
  const subtotal = items.reduce((a, i) => a + i.price * i.qty, 0);
  const shipping = Math.max(0, parseInt(await db.getSetting("shipping_fee", "0"), 10) || 0);
  // Winter sale: the same deal maths as the cart (public/deals.js), worked out here so the amount charged is ours.
  let discount = 0, deals = [];
  if (await saleOn()) {
    const counts = {}, prices = {};
    for (const it of items) { counts[it.productId] = (counts[it.productId] || 0) + it.qty; prices[it.productId] = it.price; }
    const r = Deals.best(counts, prices);
    discount = Math.min(r.discount, subtotal);
    deals = r.applied;
  }
  // Influencer coupon: a percentage off the items (not shipping), only while the sale is off.
  let coupon = null;
  if (couponCode) {
    const c = await usableCoupon(couponCode, phone);
    coupon = { code: c.code, percent: c.percent, discount: Math.min(subtotal - discount, Math.round((subtotal - discount) * c.percent / 100)) };
  }
  const couponDiscount = coupon ? coupon.discount : 0;
  return { items: items.map(({ product, ...rest }) => rest), subtotal, discount, deals, coupon, shipping, total: subtotal - discount - couponDiscount + shipping };
}

function newOrderId() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let s = "";
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return `OG-${db.istDay().slice(2).replace(/-/g, "")}-${s}`;
}

const publicOrder = (o) => ({
  id: o.id, status: o.status, createdAt: o.createdAt, paidAt: o.paidAt, items: o.items,
  subtotal: o.subtotal, discount: o.discount, deals: o.deals, coupon: o.coupon, shipping: o.shipping, total: o.total, tracking: o.tracking,
  city: o.customer.city, state: o.customer.state, eta: etaFor(o.customer.state),
  paymentProvider: o.paymentProvider,
  paymentRef: o.paymentProvider === "upi" && o.paymentId ? "••••" + String(o.paymentId).slice(-4) : null,
});

// ---------------- API routes ----------------
const MAX_UNPAID_PER_PHONE = 5; // unpaid orders per phone number in 24 hours
const ORDER_STATUSES = ["pending_payment", "verifying", "paid", "packed", "shipped", "delivered", "cancelled", "refunded"];

async function handleApi(req, res, url) {
  const p = url.pathname;
  const m = req.method;

  // --- Public ---
  if (m === "GET" && p === "/api/config") {
    return json(res, 200, {
      paymentMode: pay.mode,
      razorpayKey: pay.mode === "razorpay" ? pay.keyId : null,
      states: ALL_STATES,
      priorityStates: Object.keys(PRIORITY),
      eta: { priority: ETA_FAST, standard: ETA_STD },
      shippingFee: parseInt(await db.getSetting("shipping_fee", "0"), 10) || 0,
      sale: (await saleOn()) ? { on: true, deals: Deals.DEALS } : { on: false, deals: [] },
    });
  }
  if (m === "GET" && p === "/api/products") {
    return json(res, 200, { products: (await db.listProducts()).map(({ inStockFlag, active, stock, ...rest }) => ({ ...rest, lowStock: stock !== null && stock > 0 && stock <= 10 ? stock : null })) });
  }
  if (m === "GET" && p.startsWith("/api/pincode/")) {
    const pin = p.split("/").pop();
    if (!/^[1-9]\d{5}$/.test(pin)) return json(res, 200, { ok: false });
    const state = priorityStateForPincode(pin);
    return json(res, 200, state ? { ok: true, priority: true, state, eta: ETA_FAST } : { ok: true, priority: false, state: null, eta: ETA_STD });
  }
  // Checks a coupon before checkout. Rate-limited so codes can't be guessed by trying many.
  if (m === "POST" && p === "/api/coupons/check") {
    if (!rateLimit("coupon", req, 20, 10 * 60000)) return fail(res, 429, "Too many attempts. Please wait a few minutes.");
    const b = await readJson(req);
    const phone = clean(b.phone, 15).replace(/\D/g, "").slice(-10);
    try {
      const c = await usableCoupon(b.code, /^[6-9]\d{9}$/.test(phone) ? phone : null);
      return json(res, 200, { ok: true, code: c.code, percent: c.percent });
    } catch (e) {
      if (!e.status) throw e;
      return json(res, e.status, { error: e.message });
    }
  }
  if (m === "POST" && p === "/api/track") {
    const b = await readJson(req);
    if (!rateLimit("track", req, 60, 60000)) return json(res, 200, { ok: true });
    if (/^[a-z0-9]{8,40}$/.test(b.sid || "") && ["visit", "add_to_cart", "checkout_start"].includes(b.type)) await db.trackEvent(b.sid, b.type);
    return json(res, 200, { ok: true });
  }

  if (m === "POST" && p === "/api/orders") {
    if (!rateLimit("order", req, 30, 10 * 60000)) return fail(res, 429, "Too many attempts. Please wait a few minutes.");
    if (pay.mode === "off") return fail(res, 503, "Online payments are being set up. Please check back shortly.");
    const b = await readJson(req);
    const { customer, errors } = validateCustomer(b.customer);
    if (Object.keys(errors).length) return json(res, 400, { error: "Please check your details", fields: errors });
    // Stops one person filling the order book with unpaid orders.
    if ((await db.countRecentUnpaid(customer.phone, 24)) >= MAX_UNPAID_PER_PHONE) {
      return fail(res, 429, "You have several unpaid orders already. Complete one of them from the Track order page, or contact us.");
    }
    let priced, order;
    try {
      priced = await priceCart(b.items, b.couponCode, customer.phone);
      order = await db.createOrder({ id: newOrderId(), customer, ...priced, paymentProvider: pay.mode });
    } catch (e) {
      if (!e.status) throw e;
      return json(res, e.status, { error: e.message, ...(e.fields ? { fields: e.fields } : {}) });
    }
    if (/^[a-z0-9]{8,40}$/.test(b.sid || "")) db.trackEvent(b.sid, "checkout_start").catch((e) => console.error("[og] track failed:", e.message));

    if (pay.mode === "razorpay") {
      try {
        const g = await pay.createGatewayOrder(order);
        await db.setGatewayOrderId(order.id, g.id);
        return json(res, 201, {
          order: publicOrder(order),
          payment: { provider: "razorpay", key: pay.keyId, gatewayOrderId: g.id, amount: g.amount, currency: g.currency,
            prefill: { name: customer.name, email: customer.email, contact: "+91" + customer.phone } },
        });
      } catch (e) {
        console.error("[og] razorpay order failed:", e.message);
        await db.updateOrderAdmin(order.id, { status: "cancelled", adminNote: "Gateway error: " + e.message });
        return fail(res, 502, "Payment gateway is unavailable right now. Please try again.");
      }
    }
    if (pay.mode === "upi") {
      return json(res, 201, { order: publicOrder(order), payment: await pay.upiPayment(order, await upiConfig()) });
    }
    return json(res, 201, { order: publicOrder(order), payment: { provider: "demo" } });
  }

  let mm;
  if (m === "POST" && (mm = p.match(/^\/api\/orders\/([A-Z0-9-]{6,30})\/verify$/))) {
    if (pay.mode !== "razorpay") return fail(res, 400, "Not available");
    if (!rateLimit("verify", req, 30, 10 * 60000)) return fail(res, 429, "Too many attempts. Please wait a few minutes.");
    const b = await readJson(req);
    if (![b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature].every((v) => typeof v === "string" && v.length > 0 && v.length <= 200)) {
      return fail(res, 400, "Payment could not be verified.");
    }
    const order = await db.getOrder(mm[1]);
    if (!order || !order.gatewayOrderId || order.gatewayOrderId !== b.razorpay_order_id) return fail(res, 404, "Order not found");
    if (!pay.verifyCheckoutSignature(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature)) {
      return fail(res, 400, "Payment could not be verified. If money was debited, it will be confirmed automatically or refunded.");
    }
    const updated = await db.markPaid(order.id, String(b.razorpay_payment_id).slice(0, 64));
    return json(res, 200, { order: publicOrder(updated) });
  }
  // Direct UPI: re-open payment instructions for an unpaid order (e.g. "Complete payment" on the track page).
  if (m === "POST" && (mm = p.match(/^\/api\/orders\/([A-Z0-9-]{6,30})\/upi$/))) {
    if (!rateLimit("upi", req, 30, 10 * 60000)) return fail(res, 429, "Too many attempts. Please wait a few minutes.");
    const b = await readJson(req);
    const order = await db.getOrder(mm[1]);
    const phone = clean(b.phone, 15).replace(/\D/g, "").slice(-10);
    if (!order || order.customer.phone !== phone || order.paymentProvider !== "upi") return fail(res, 404, "Order not found");
    if (order.status !== "pending_payment") return fail(res, 409, "This order doesn't need a payment");
    return json(res, 200, { order: publicOrder(order), payment: await pay.upiPayment(order, await upiConfig()) });
  }
  // Direct UPI: customer submits the 12-digit UPI reference (UTR) after paying; the admin then confirms it.
  if (m === "POST" && (mm = p.match(/^\/api\/orders\/([A-Z0-9-]{6,30})\/upi-submit$/))) {
    if (!rateLimit("utr", req, 15, 10 * 60000)) return fail(res, 429, "Too many attempts. Please wait a few minutes.");
    const b = await readJson(req);
    const order = await db.getOrder(mm[1]);
    // The phone number on the order is required, so knowing an order ID alone can't replace its UPI reference.
    const phone = clean(b.phone, 15).replace(/\D/g, "").slice(-10);
    if (!order || order.customer.phone !== phone || order.paymentProvider !== "upi") return fail(res, 404, "Order not found");
    const utr = pay.normaliseUtr(b.utr);
    if (!pay.isValidUtr(utr)) return json(res, 400, { error: "Enter the 12-digit UPI reference number", fields: { utr: "Enter the 12-digit UPI reference number" } });
    const r = await db.submitUpiPayment(order.id, utr);
    if (r.error === "duplicate") return json(res, 409, { error: "This UPI reference is already linked to another order. Please check the number.", fields: { utr: "Already used for another order" } });
    if (r.error === "state") return fail(res, 409, r.status === "cancelled" ? "This order was cancelled. Please place a new order." : "This order is already confirmed.");
    if (r.error) return fail(res, 404, "Order not found");
    return json(res, 200, { order: publicOrder(r.order) });
  }
  if (m === "POST" && (mm = p.match(/^\/api\/orders\/([A-Z0-9-]{6,30})\/demo-pay$/))) {
    if (pay.mode !== "demo") return fail(res, 400, "Not available");
    const order = await db.getOrder(mm[1]);
    if (!order) return fail(res, 404, "Order not found");
    const updated = await db.markPaid(order.id, "demo_" + crypto.randomBytes(6).toString("hex"));
    return json(res, 200, { order: publicOrder(updated) });
  }
  if (m === "POST" && p === "/api/orders/lookup") {
    if (!rateLimit("lookup", req, 20, 10 * 60000)) return fail(res, 429, "Too many attempts. Please wait a few minutes.");
    const b = await readJson(req);
    const order = await db.getOrder(clean(b.id, 30).toUpperCase());
    const phone = clean(b.phone, 15).replace(/\D/g, "").slice(-10);
    if (!order || order.customer.phone !== phone) return fail(res, 404, "No order found with that ID and phone number");
    return json(res, 200, { order: publicOrder(order) });
  }

  if (m === "POST" && p === "/api/razorpay/webhook") {
    const raw = await readBody(req, 512 * 1024);
    if (!pay.verifyWebhook(raw, req.headers["x-razorpay-signature"])) return fail(res, 400, "Invalid signature");
    let evt;
    try { evt = JSON.parse(raw); } catch { return fail(res, 400, "Invalid JSON"); }
    const payment = evt.payload && evt.payload.payment && evt.payload.payment.entity;
    if ((evt.event === "payment.captured" || evt.event === "order.paid") && payment && payment.order_id) {
      const order = await db.getOrderByGatewayId(payment.order_id);
      if (order && payment.amount === order.total * 100) await db.markPaid(order.id, payment.id);
    }
    return json(res, 200, { ok: true });
  }

  // --- Admin ---
  if (p.startsWith("/api/admin/")) {
    if (m !== "GET" && req.headers["x-og-admin"] !== "1") return fail(res, 403, "Forbidden");

    // Tells the sign-in form whether to ask for a two-step code.
    if (m === "GET" && p === "/api/admin/auth-info") return json(res, 200, { twoFactor: TWO_FACTOR });
    if (m === "POST" && p === "/api/admin/login") {
      if (!ADMIN_PASSWORD) return fail(res, 503, "Admin login is not configured. Set ADMIN_PASSWORD on the server.");
      if (!rateLimit("login", req, 8, 15 * 60000)) return fail(res, 429, "Too many attempts. Try again in 15 minutes.");
      const b = await readJson(req);
      if (!checkAdminCredentials(req, b, "sign-in")) return fail(res, 401, TWO_FACTOR ? "Incorrect password or code" : "Incorrect password");
      console.log(`[og] security: admin signed in from ${clientIp(req)}`);
      const cookie = `${COOKIE}=${await makeToken()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${isHttps(req) ? "; Secure" : ""}`;
      return json(res, 200, { ok: true }, { "Set-Cookie": cookie });
    }
    const signOutCookie = `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${isHttps(req) ? "; Secure" : ""}`;
    if (m === "POST" && p === "/api/admin/logout") return json(res, 200, { ok: true }, { "Set-Cookie": signOutCookie });
    if (!(await isAdmin(req))) return fail(res, 401, "Not signed in");

    if (m === "GET" && p === "/api/admin/me") {
      const u = await upiConfig();
      return json(res, 200, {
        ok: true, paymentMode: pay.mode, webhook: pay.hasWebhookSecret, upi: { vpa: u.vpa, payee: u.payee, qrImage: pay.UPI_QR_IMAGE },
        security: { twoFactor: TWO_FACTOR, weakPassword: WEAK_PASSWORD, minPasswordLength: MIN_PASSWORD_LENGTH, sessionSecretSet: !!process.env.SESSION_SECRET },
      });
    }
    // Ends every admin session on every device, including this one.
    if (m === "POST" && p === "/api/admin/logout-all") {
      await db.setSetting("admin_session_epoch", (await sessionEpoch()) + 1);
      console.log(`[og] security: all admin sessions signed out from ${clientIp(req)}`);
      return json(res, 200, { ok: true }, { "Set-Cookie": signOutCookie });
    }
    // Two-step sign-in setup: a fresh secret + QR to scan. Nothing is stored; the owner puts the secret in
    // ADMIN_TOTP_SECRET on the server, so a stolen session can't switch two-step sign-in on or off.
    if (m === "GET" && p === "/api/admin/2fa/new") {
      const secret = totp.newSecret();
      const uri = totp.otpauthUri(secret);
      const qrSvg = await require("qrcode").toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#ffffff" } });
      return json(res, 200, { secret, qrSvg });
    }
    if (m === "POST" && p === "/api/admin/2fa/check") {
      const b = await readJson(req);
      if (!totp.isValidSecret(b.secret)) return fail(res, 400, "Invalid secret");
      return totp.verify(b.secret, b.code) === null ? fail(res, 400, "That code doesn't match. Check the time on your phone and try again.") : json(res, 200, { ok: true });
    }
    if (m === "GET" && p === "/api/admin/stats") {
      const days = parseInt(url.searchParams.get("days"), 10);
      return json(res, 200, await db.stats([7, 30, 90, 365].includes(days) ? days : 0));
    }
    if (m === "GET" && p === "/api/admin/orders") {
      return json(res, 200, { orders: await db.listOrders({ status: url.searchParams.get("status"), q: clean(url.searchParams.get("q"), 60) }) });
    }
    if (m === "GET" && p === "/api/admin/orders.csv") {
      const rows = await db.listOrders({ status: url.searchParams.get("status"), limit: 100000 });
      const esc = (v) => {
        let s = String(v == null ? "" : v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // guard against spreadsheet formula injection
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const head = ["Order ID", "Created", "Status", "Name", "Phone", "Email", "Address", "City", "State", "Pincode", "Items", "Subtotal", "Discount", "Coupon", "Coupon discount", "Shipping", "Total", "Payment ID", "Paid at", "Tracking"];
      const lines = rows.map((o) => [o.id, o.createdAt, o.status, o.customer.name, o.customer.phone, o.customer.email,
        [o.customer.address1, o.customer.address2].filter(Boolean).join(", "), o.customer.city, o.customer.state, o.customer.pincode,
        o.items.map((i) => `${i.qty}× ${i.name} (${i.flavor})`).join("; "), o.subtotal, o.discount, o.coupon ? `${o.coupon.code} (${o.coupon.percent}%)` : "", o.coupon ? o.coupon.discount : 0, o.shipping, o.total, o.paymentId, o.paidAt, o.tracking].map(esc).join(","));
      res.writeHead(200, { ...BASE_HEADERS, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="og-orders-${db.istDay()}.csv"`, "Cache-Control": "no-store" });
      return res.end("﻿" + [head.join(","), ...lines].join("\n"));
    }
    if ((mm = p.match(/^\/api\/admin\/orders\/([A-Z0-9-]{6,30})$/))) {
      if (m === "GET") { const o = await db.getOrder(mm[1]); return o ? json(res, 200, { order: o }) : fail(res, 404, "Not found"); }
      if (m === "PATCH") {
        const b = await readJson(req);
        const o = await db.getOrder(mm[1]);
        if (!o) return fail(res, 404, "Not found");
        if (b.status !== undefined) {
          if (!ORDER_STATUSES.includes(b.status)) return fail(res, 400, "Invalid status");
          if (b.status === "paid" && (o.status === "pending_payment" || o.status === "verifying")) {
            return fail(res, 400, o.paymentProvider === "upi" ? "Use “Confirm payment received” to mark a UPI order paid" : "Orders become paid only through the payment gateway");
          }
          if (b.status === "verifying" && o.status !== "verifying") return fail(res, 400, "Only the customer can submit a UPI payment for verification");
          if (b.status === "pending_payment" && o.status !== "pending_payment" && o.status !== "verifying") return fail(res, 400, "Cannot move a paid order back to pending");
        }
        const updated = await db.updateOrderAdmin(o.id, {
          status: b.status,
          tracking: b.tracking !== undefined ? clean(b.tracking, 120) : undefined,
          adminNote: b.adminNote !== undefined ? clean(b.adminNote, 500) : undefined,
        });
        return json(res, 200, { order: updated });
      }
    }
    // Direct UPI: admin confirms the money arrived (checked in their UPI / bank app) → order becomes paid.
    if (m === "POST" && (mm = p.match(/^\/api\/admin\/orders\/([A-Z0-9-]{6,30})\/confirm-payment$/))) {
      const o = await db.getOrder(mm[1]);
      if (!o) return fail(res, 404, "Not found");
      if (o.paymentProvider !== "upi") return fail(res, 400, "Only UPI orders are confirmed manually");
      if (o.status !== "pending_payment" && o.status !== "verifying") return fail(res, 409, "This order is not awaiting payment");
      const b = await readJson(req);
      const utr = b.utr ? pay.normaliseUtr(b.utr) : o.paymentId || "";
      if (!pay.isValidUtr(utr)) return fail(res, 400, "Enter the 12-digit UPI reference (UTR) from the payment you received");
      const r = await db.submitUpiPayment(o.id, utr); // records the reference + duplicate check
      if (r.error === "duplicate") return fail(res, 409, "That UPI reference is already used on another order");
      if (r.error) return fail(res, 409, "This order is not awaiting payment");
      return json(res, 200, { order: await db.markPaid(o.id, utr, "admin (UPI verified)") });
    }
    // Influencer coupons: create, pause / resume, and results. Terms can't be edited and nothing can be deleted.
    if (m === "GET" && p === "/api/admin/coupons") return json(res, 200, { coupons: await db.listCoupons() });
    if (m === "POST" && p === "/api/admin/coupons") {
      const b = await readJson(req);
      const code = normCode(b.code);
      const influencer = clean(b.influencer, 60);
      const percent = Math.round(Number(b.percent));
      const expiresOn = b.expiresOn ? String(b.expiresOn).trim() : null;
      const maxUses = b.maxUses === null || b.maxUses === "" || b.maxUses === undefined ? null : Math.round(Number(b.maxUses));
      if (influencer.length < 2) return fail(res, 400, "Enter the influencer's name");
      if (!isCode(code)) return fail(res, 400, "Code must be 3–20 letters or numbers, e.g. RAHUL10");
      if (!(percent >= 1 && percent <= 90)) return fail(res, 400, "Discount must be between 1% and 90%");
      if (expiresOn && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) || expiresOn < db.istDay())) return fail(res, 400, "Expiry must be today or a later date");
      if (maxUses !== null && !(maxUses >= 1 && maxUses <= 1000000)) return fail(res, 400, "Maximum uses must be blank or at least 1");
      const c = await db.createCoupon({ code, influencer, percent, expiresOn, maxUses, oncePerCustomer: b.oncePerCustomer !== false }, clientIp(req));
      console.log(`[og] coupon ${code} (${percent}% for ${influencer}) created from ${clientIp(req)}`);
      return json(res, 201, { coupon: c });
    }
    if (m === "POST" && (mm = p.match(/^\/api\/admin\/coupons\/([A-Z0-9]{3,20})\/(pause|resume)$/))) {
      const c = await db.setCouponActive(mm[1], mm[2] === "resume", clientIp(req));
      if (!c) return fail(res, 404, "Not found");
      console.log(`[og] coupon ${mm[1]} ${mm[2]}d from ${clientIp(req)}`);
      return json(res, 200, { coupon: c });
    }
    if (m === "GET" && (mm = p.match(/^\/api\/admin\/coupons\/([A-Z0-9]{3,20})$/))) {
      const c = await db.getCoupon(mm[1]);
      if (!c) return fail(res, 404, "Not found");
      return json(res, 200, { coupon: c, orders: await db.couponOrders(c.code), events: await db.couponEvents(c.code) });
    }
    if (m === "GET" && p === "/api/admin/products") return json(res, 200, { products: await db.listProducts({ includeInactive: true }) });
    if (m === "PATCH" && (mm = p.match(/^\/api\/admin\/products\/([a-z0-9-]{2,40})$/))) {
      const prod = await db.getProduct(mm[1]);
      if (!prod) return fail(res, 404, "Not found");
      const b = await readJson(req);
      const price = Math.round(Number(b.price));
      const mrp = b.mrp === null || b.mrp === "" ? null : Math.round(Number(b.mrp));
      const stock = b.stock === null || b.stock === "" ? null : Math.round(Number(b.stock));
      if (!(price >= 1 && price <= 1000000)) return fail(res, 400, "Enter a valid price");
      if (mrp !== null && !(mrp >= price)) return fail(res, 400, "MRP must be blank or at least the price");
      if (stock !== null && !(stock >= 0)) return fail(res, 400, "Stock must be blank (untracked) or 0 or more");
      const supplyDays = b.supplyDays === undefined ? prod.supplyDays : b.supplyDays === null || b.supplyDays === "" ? null : Math.round(Number(b.supplyDays));
      if (supplyDays !== null && !(supplyDays >= 1 && supplyDays <= 365)) return fail(res, 400, "Days per unit must be blank or 1–365");
      return json(res, 200, { product: await db.updateProduct(prod.id, { price, mrp, stock, inStock: !!b.inStock, active: !!b.active, supplyDays }) });
    }
    if (m === "GET" && p === "/api/admin/reminders") {
      return json(res, 200, { ...(await db.reorderReminders()), template: await reminderTemplate() });
    }
    if (m === "POST" && (mm = p.match(/^\/api\/admin\/reminders\/([A-Z0-9-]{6,30})$/))) {
      if (!(await db.getOrder(mm[1]))) return fail(res, 404, "Not found");
      const b = await readJson(req);
      if (!["sent", "skipped", "reset"].includes(b.action)) return fail(res, 400, "Invalid action");
      await db.setReminder(mm[1], b.action, b.action === "sent" ? String(b.message || "").slice(0, 2000) : null);
      return json(res, 200, { ok: true });
    }
    // Sample orders are switched off on the live store: they may only be removed, never loaded.
    if (p === "/api/admin/demo-orders") {
      if (m === "POST") return fail(res, 410, "Sample orders are switched off on the live store");
      if (m === "DELETE") await db.clearDemoOrders();
      return json(res, 200, { count: await db.countDemoOrders() });
    }
    if (p === "/api/admin/settings") {
      if (m === "PATCH") {
        const b = await readJson(req);
        if (b.shippingFee !== undefined) {
          const fee = Math.round(Number(b.shippingFee));
          if (!(fee >= 0 && fee <= 10000)) return fail(res, 400, "Enter a valid shipping fee");
          await db.setSetting("shipping_fee", fee);
        }
        // Changing where customers send money needs the password (and two-step code) again, so a stolen
        // session alone can't redirect payments.
        const cur = await upiConfig();
        const upiChange = (b.upiId !== undefined && String(b.upiId).trim() !== cur.vpa) || (b.upiPayee !== undefined && clean(b.upiPayee, 60) !== cur.payee);
        if (upiChange) {
          if (!rateLimit("reauth", req, 8, 15 * 60000)) return fail(res, 429, "Too many attempts. Try again in 15 minutes.");
          if (!checkAdminCredentials(req, b, "UPI change")) return fail(res, 403, TWO_FACTOR ? "Enter your admin password and current code to change UPI details" : "Enter your admin password to change UPI details");
          console.log(`[og] security: UPI details changed from ${clientIp(req)}: id "${cur.vpa}" → "${b.upiId !== undefined ? String(b.upiId).trim() : cur.vpa}", payee "${cur.payee}" → "${b.upiPayee !== undefined ? clean(b.upiPayee, 60) : cur.payee}"`);
        }
        if (b.upiId !== undefined) {
          const v = String(b.upiId).trim();
          if (v && !pay.isValidVpa(v)) return fail(res, 400, "Enter a valid UPI ID, e.g. name@okaxis");
          await db.setSetting("upi_id", v);
        }
        if (b.upiPayee !== undefined) {
          const v = clean(b.upiPayee, 60);
          if (v.length < 2) return fail(res, 400, "Enter the account holder name shown in UPI apps");
          await db.setSetting("upi_payee", v);
        }
        if (b.winterSale !== undefined) {
          await db.setSetting("winter_sale", b.winterSale ? "1" : "0");
          console.log(`[og] winter sale turned ${b.winterSale ? "ON" : "OFF"} from ${clientIp(req)}`);
        }
        if (b.reminderTemplate !== undefined) {
          const t = String(b.reminderTemplate).replace(/\r/g, "").trim().slice(0, 1000);
          if (!t) return fail(res, 400, "The reminder message can't be empty");
          await db.setSetting("reminder_template", t);
        }
      }
      const u = await upiConfig();
      return json(res, 200, {
        shippingFee: parseInt(await db.getSetting("shipping_fee", "0"), 10) || 0, reminderTemplate: await reminderTemplate(),
        upiId: u.vpa, upiPayee: u.payee, upiQrImage: pay.UPI_QR_IMAGE, winterSale: await saleOn(),
      });
    }
  }

  return fail(res, 404, "Not found");
}

// ---------------- Static files ----------------
function serveStatic(req, res, url) {
  let urlPath;
  try { urlPath = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end("Bad Request"); }
  // A NUL byte makes fs throw synchronously, which would otherwise stop the process.
  if (urlPath.includes("\0")) { res.writeHead(400); return res.end("Bad Request"); }
  if (urlPath === "/admin") { res.writeHead(301, { Location: "/admin/" }); return res.end(); }
  if (urlPath === "/track") urlPath = "/track.html";
  if (urlPath === "/policies") urlPath = "/policies.html";
  if (urlPath.endsWith("/")) urlPath += "index.html";

  const filePath = path.normalize(path.join(ROOT, urlPath));
  if (!filePath.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end("Forbidden"); }

  fs.stat(filePath, (err, stat) => {
    let target = filePath;
    let status = 200;
    if (err || !stat.isFile()) {
      if (path.extname(urlPath)) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found"); }
      target = path.join(ROOT, "index.html");
      // Product and deal pages are drawn by the homepage script; any other unknown address still shows the
      // homepage but answers 404, so search engines don't index made-up URLs as real pages.
      if (!/^\/(products|sale)\/[a-z0-9-]{2,40}\/?$/.test(urlPath)) status = 404;
    }
    const ext = path.extname(target).toLowerCase();
    fs.readFile(target, (readErr, data) => {
      if (readErr) { res.writeHead(500); return res.end("Server Error"); }
      // Stamp asset URLs in HTML with the build version so browsers never mix old CSS/JS with new pages.
      if (ext === ".html") data = Buffer.from(data.toString("utf8").replace(/__V__/g, ASSET_VERSION));
      const etag = '"' + crypto.createHash("sha1").update(data).digest("base64url").slice(0, 20) + '"';
      const headers = {
        ...BASE_HEADERS,
        "Content-Type": TYPES[ext] || "application/octet-stream",
        // HTML/CSS/JS: always revalidate (cheap 304s). Images: cache for a day.
        "Cache-Control": ext === ".webp" || ext === ".png" || ext === ".jpg" ? "public, max-age=86400" : "no-cache",
        ETag: etag,
      };
      if (ext === ".html") headers["Content-Security-Policy"] = CSP;
      if (target.includes(path.sep + "admin" + path.sep)) headers["X-Robots-Tag"] = "noindex, nofollow";
      if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
      if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
        headers["Content-Encoding"] = "gzip";
        headers["Vary"] = "Accept-Encoding";
        data = zlib.gzipSync(data);
      }
      headers["Content-Length"] = data.length;
      res.writeHead(status, headers);
      res.end(req.method === "HEAD" ? undefined : data);
    });
  });
}

// Close connections that send headers or bodies too slowly, so slow clients can't tie the server up.
// The timeouts are checked every connectionsCheckingInterval, so that is kept short too.
const server = http.createServer({ headersTimeout: 20000, requestTimeout: 30000, connectionsCheckingInterval: 5000 }, async (req, res) => {
  // A malformed request target (e.g. "GET http://[") makes new URL() throw; uncaught, that would stop the process.
  let url;
  try { url = new URL(req.url, "http://localhost"); } catch { res.writeHead(400, { "Content-Type": "text/plain" }); return res.end("Bad Request"); }
  // Behind the proxy, send plain-HTTP visitors to HTTPS (GET/HEAD only, so no form data is sent in the clear).
  if (req.headers["x-forwarded-proto"] === "http" && req.headers.host && (req.method === "GET" || req.method === "HEAD") && url.pathname !== "/health") {
    res.writeHead(308, { Location: `https://${req.headers.host}${url.pathname}${url.search}` });
    return res.end();
  }
  if (isHttps(req)) res.setHeader("Strict-Transport-Security", HSTS);
  if (url.pathname === "/health") {
    try { await db.ping(); res.writeHead(200, { "Content-Type": "text/plain" }); return res.end("ok"); }
    catch { res.writeHead(503, { "Content-Type": "text/plain" }); return res.end("database unavailable"); }
  }
  if (url.pathname.startsWith("/api/")) {
    try {
      await handleApi(req, res, url);
    } catch (e) {
      if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : "Something went wrong");
      if (!e.status) console.error("[og] API error:", e);
    }
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, { Allow: "GET, HEAD" }); return res.end(); }
  try { serveStatic(req, res, url); }
  catch (e) {
    console.error("[og] static error:", e);
    if (!res.headersSent) { res.writeHead(500); res.end("Server Error"); }
  }
});
// Log stray async errors instead of letting one bad request take the whole site down.
process.on("unhandledRejection", (e) => console.error("[og] unhandled rejection:", e));

db.ready.then(
  () => server.listen(PORT, "0.0.0.0", () => console.log(`[og] live on port ${PORT}`)),
  (e) => { console.error("[og] database startup failed:", e.message); process.exit(1); }
);

// Finish in-flight requests and close database connections cleanly on redeploy.
process.on("SIGTERM", () => {
  console.log("[og] shutting down");
  server.close(() => db.pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 10000).unref();
});
