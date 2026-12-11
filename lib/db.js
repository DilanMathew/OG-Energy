// PostgreSQL storage (DATABASE_URL). On first start against an empty database, any existing
// SQLite data (og.sqlite in DATA_DIR) is imported once; see lib/import-sqlite.js.
const { Pool } = require("pg");
const { importFromSqlite } = require("./import-sqlite");

if (!process.env.DATABASE_URL) {
  console.error("[og] DATABASE_URL is not set. Connect the Postgres service (DATABASE_URL=${{Postgres.DATABASE_URL}}).");
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PG_POOL_MAX) || 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});
pool.on("error", (e) => console.error("[og] idle Postgres connection error:", e.message));

const DB_LABEL = (() => {
  try { const u = new URL(process.env.DATABASE_URL); return `postgres://${u.hostname}${u.port ? ":" + u.port : ""}${u.pathname}`; }
  catch { return "postgres"; }
})();

const q = (sql, args = []) => pool.query(sql, args);
const one = async (sql, args) => (await q(sql, args)).rows[0];
const all = async (sql, args) => (await q(sql, args)).rows;

/** Run fn(client) in a transaction. */
async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// Timestamps are stored as ISO-8601 text (same as before), JSON fields as text.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS products (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    short_name  TEXT NOT NULL,
    subtitle    TEXT NOT NULL,
    description TEXT NOT NULL,
    flavors     TEXT NOT NULL,
    image       TEXT NOT NULL,
    accent      TEXT NOT NULL,
    price       INTEGER NOT NULL,
    mrp         INTEGER,
    stock       INTEGER,
    in_stock    INTEGER NOT NULL DEFAULT 1,
    active      INTEGER NOT NULL DEFAULT 1,
    sort        INTEGER NOT NULL DEFAULT 0,
    supply_days INTEGER
  );

  CREATE TABLE IF NOT EXISTS orders (
    id                TEXT PRIMARY KEY,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    status            TEXT NOT NULL,
    name              TEXT NOT NULL,
    phone             TEXT NOT NULL,
    email             TEXT NOT NULL,
    address1          TEXT NOT NULL,
    address2          TEXT,
    city              TEXT NOT NULL,
    state             TEXT NOT NULL,
    pincode           TEXT NOT NULL,
    items             TEXT NOT NULL,
    subtotal          INTEGER NOT NULL,
    shipping          INTEGER NOT NULL,
    total             INTEGER NOT NULL,
    payment_provider  TEXT NOT NULL,
    gateway_order_id  TEXT,
    payment_id        TEXT,
    paid_at           TEXT,
    tracking          TEXT,
    admin_note        TEXT,
    history           TEXT NOT NULL DEFAULT '[]'
  );
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS deals TEXT NOT NULL DEFAULT '[]';
  CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
  CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
  CREATE INDEX IF NOT EXISTS idx_orders_gateway ON orders(gateway_order_id);
  CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
  CREATE INDEX IF NOT EXISTS idx_orders_payment ON orders(payment_id);

  -- One row per visitor per day per funnel step (deduplicated, bounded growth).
  CREATE TABLE IF NOT EXISTS events (
    day  TEXT NOT NULL,
    sid  TEXT NOT NULL,
    type TEXT NOT NULL,
    PRIMARY KEY (day, sid, type)
  );

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Reorder reminders the admin has acted on (one per order): 'sent' or 'skipped'.
  CREATE TABLE IF NOT EXISTS reminders (
    order_id TEXT PRIMARY KEY REFERENCES orders(id),
    status   TEXT NOT NULL,
    at       TEXT NOT NULL,
    message  TEXT
  );

  -- Influencer coupons. Terms are fixed at creation: only 'active' (pause / resume) may change, and
  -- the database itself refuses any other edit or a delete, as it does for the coupon on an order.
  CREATE TABLE IF NOT EXISTS coupons (
    code              TEXT PRIMARY KEY,
    influencer        TEXT NOT NULL,
    percent           INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 90),
    expires_on        TEXT,
    max_uses          INTEGER CHECK (max_uses IS NULL OR max_uses >= 1),
    once_per_customer INTEGER NOT NULL DEFAULT 1,
    active            INTEGER NOT NULL DEFAULT 1,
    created_at        TEXT NOT NULL
  );
  -- Who created, paused or resumed a coupon, and when. Append-only.
  CREATE TABLE IF NOT EXISTS coupon_events (
    id     BIGSERIAL PRIMARY KEY,
    code   TEXT NOT NULL REFERENCES coupons(code),
    action TEXT NOT NULL,
    at     TEXT NOT NULL,
    ip     TEXT
  );
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code TEXT;
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_percent INTEGER;
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_discount INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX IF NOT EXISTS idx_orders_coupon ON orders(coupon_code);

  CREATE OR REPLACE FUNCTION og_coupon_guard() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Coupons cannot be deleted'; END IF;
    IF NEW.code IS DISTINCT FROM OLD.code OR NEW.influencer IS DISTINCT FROM OLD.influencer
       OR NEW.percent IS DISTINCT FROM OLD.percent OR NEW.expires_on IS DISTINCT FROM OLD.expires_on
       OR NEW.max_uses IS DISTINCT FROM OLD.max_uses OR NEW.once_per_customer IS DISTINCT FROM OLD.once_per_customer
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Coupon terms cannot be changed';
    END IF;
    RETURN NEW;
  END $$;
  DROP TRIGGER IF EXISTS og_coupon_guard ON coupons;
  CREATE TRIGGER og_coupon_guard BEFORE UPDATE OR DELETE ON coupons FOR EACH ROW EXECUTE FUNCTION og_coupon_guard();

  CREATE OR REPLACE FUNCTION og_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN RAISE EXCEPTION 'This record cannot be changed or deleted'; END $$;
  DROP TRIGGER IF EXISTS og_coupon_events_guard ON coupon_events;
  CREATE TRIGGER og_coupon_events_guard BEFORE UPDATE OR DELETE ON coupon_events FOR EACH ROW EXECUTE FUNCTION og_append_only();

  CREATE OR REPLACE FUNCTION og_order_coupon_guard() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP = 'DELETE' THEN
      IF OLD.coupon_code IS NOT NULL THEN RAISE EXCEPTION 'Orders placed with a coupon cannot be deleted'; END IF;
      RETURN OLD;
    END IF;
    IF NEW.coupon_code IS DISTINCT FROM OLD.coupon_code OR NEW.coupon_percent IS DISTINCT FROM OLD.coupon_percent
       OR NEW.coupon_discount IS DISTINCT FROM OLD.coupon_discount THEN
      RAISE EXCEPTION 'The coupon on an order cannot be changed';
    END IF;
    RETURN NEW;
  END $$;
  DROP TRIGGER IF EXISTS og_order_coupon_guard ON orders;
  CREATE TRIGGER og_order_coupon_guard BEFORE UPDATE OR DELETE ON orders FOR EACH ROW EXECUTE FUNCTION og_order_coupon_guard();
`;

const WHEY_MIX = {
  name: "Swiss Choco + Vanilla",
  image: "/img/sachet-whey-choco.webp",
  contents: [
    { name: "Swiss Choco", count: 14, image: "/img/sachet-whey-choco.webp" },
    { name: "Vanilla", count: 14, image: "/img/sachet-whey-vanilla.webp" },
  ],
};

const YEAST_MIX = {
  name: "Choco Berry + Vanilla",
  image: "/img/sachet-yeast-vanilla.webp",
  contents: [
    { name: "Choco Berry", count: 14, image: null },
    { name: "Vanilla", count: 14, image: "/img/sachet-yeast-vanilla.webp" },
  ],
};

// ---- Seed catalogue (only inserted if missing; admin edits are kept) ----
const SEED = [
  {
    id: "og-whey",
    name: "OG Whey Protein Concentrate",
    short_name: "Whey",
    subtitle: "1 box · 28 sachets × 34g · 24g protein each",
    description: "European-imported whey protein concentrate in single-serve sachets. Tear, shake, go. One for every day of the month.",
    // One box holds both flavours (14 + 14), so there is a single option to buy; `contents` lists what's inside.
    flavors: [WHEY_MIX],
    image: "/img/whey-box.webp",
    accent: "#F7931E",
    price: 3799,
    mrp: 3999,
    sort: 1,
    supply_days: 28, // 28 sachets = 28 days
  },
  {
    id: "og-yeast",
    name: "OG Fermented Yeast Protein",
    short_name: "Yeast Protein",
    subtitle: "1 box · 28 sachets × 34g · 24g protein each",
    description: "Fermented yeast protein imported from Europe. A dairy-free protein source in the same grab-and-go sachet format.",
    flavors: [YEAST_MIX],
    image: "/img/yeast-box.webp",
    accent: "#8DC63F",
    price: 2799,
    mrp: 2999,
    sort: 2,
    supply_days: 28,
  },
  {
    id: "og-creatine",
    name: "OG Creatine Monohydrate + Taurine",
    short_name: "Creatine + Taurine",
    subtitle: "120g tub · Fruit Fusion & Orange",
    description: "Creatine monohydrate with taurine, made to improve muscle strength, support cognitive function and boost performance.",
    // `main` swaps the product image per flavour; `color` matches the flavour badge on the pack.
    flavors: [
      { name: "Fruit Fusion", main: "/img/creatine-fruit-fusion.webp", color: "#E23A4E", text: "#ffffff" },
      { name: "Orange", main: "/img/creatine.webp", color: "#E9A23B", text: "#111111" },
    ],
    image: "/img/creatine-fruit-fusion.webp",
    accent: "#E9A23B",
    price: 799,
    mrp: 999,
    sort: 3,
    supply_days: null,
  },
];
const CATALOG_VERSION = 8;

/** Create tables, import legacy SQLite data once, seed the catalogue. Safe with several app replicas. */
async function init() {
  const c = await pool.connect();
  try {
    await c.query("SELECT pg_advisory_lock(726101)"); // one replica initialises at a time
    await c.query(SCHEMA);
    await importFromSqlite(c);

    const empty = Number((await c.query("SELECT COUNT(*) AS n FROM products")).rows[0].n) === 0;
    for (const p of SEED) {
      await c.query(
        `INSERT INTO products (id, name, short_name, subtitle, description, flavors, image, accent, price, mrp, sort, supply_days)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (id) DO NOTHING`,
        [p.id, p.name, p.short_name, p.subtitle, p.description, JSON.stringify(p.flavors), p.image, p.accent, p.price, p.mrp, p.sort, p.supply_days]
      );
    }
    await c.query("INSERT INTO settings (key, value) VALUES ('shipping_fee', '0') ON CONFLICT (key) DO NOTHING");
    if (empty) await c.query(`INSERT INTO settings (key, value) VALUES ('catalog_version', '${CATALOG_VERSION}') ON CONFLICT (key) DO NOTHING`);
    await upgradeCatalogue(c);
    await launchCleanup(c, "launch_cleanup_2026_12_03");
    await launchCleanup(c, "demo_cleanup_2026_12_11");
  } finally {
    await c.query("SELECT pg_advisory_unlock(726101)").catch(() => {});
    c.release();
  }
}

// One-time clean starts: every order and reorder reminder in the dashboard at that point is moved out.
// 3 Dec 2026: test orders before the client handover. 11 Dec 2026: demo orders placed since then.
// Orders are copied to orders_archive first, so nothing is lost for good. Each runs once, ever: its
// settings key records it.
async function launchCleanup(c, KEY) {
  if ((await c.query("SELECT 1 FROM settings WHERE key = $1", [KEY])).rowCount) return;
  await c.query("BEGIN");
  try {
    await c.query("CREATE TABLE IF NOT EXISTS orders_archive AS SELECT ''::text AS archived_at, o.* FROM orders o WHERE false");
    // Columns added to orders since the archive was made are added to it too, then copied by name.
    const missing = (await c.query(`
      SELECT column_name, format_type(a.atttypid, a.atttypmod) AS type
      FROM information_schema.columns ic
      JOIN pg_attribute a ON a.attrelid = 'orders'::regclass AND a.attname = ic.column_name
      WHERE ic.table_schema = current_schema() AND ic.table_name = 'orders'
        AND ic.column_name NOT IN (SELECT column_name FROM information_schema.columns
                                   WHERE table_schema = current_schema() AND table_name = 'orders_archive')`)).rows;
    for (const m of missing) await c.query(`ALTER TABLE orders_archive ADD COLUMN "${m.column_name}" ${m.type}`);
    const cols = (await c.query(`SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'orders' ORDER BY ordinal_position`)).rows.map((r) => `"${r.column_name}"`).join(", ");
    const archived = (await c.query(`INSERT INTO orders_archive (archived_at, ${cols}) SELECT $1::text, ${cols} FROM orders`, [now()])).rowCount;
    // Orders placed with a coupon are normally locked against deletion; the lock is lifted for this one step only.
    await c.query("ALTER TABLE orders DISABLE TRIGGER og_order_coupon_guard");
    await c.query("DELETE FROM reminders");
    const removed = (await c.query("DELETE FROM orders")).rowCount;
    await c.query("ALTER TABLE orders ENABLE TRIGGER og_order_coupon_guard");
    await c.query("INSERT INTO settings (key, value) VALUES ($1, $2)", [KEY, now()]);
    await c.query("COMMIT");
    console.log(`[og] ${KEY}: ${removed} demo orders removed from the dashboard (${archived} copied to orders_archive)`);
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  }
}

// One-time catalogue updates for databases carried over from older versions (same steps as the SQLite era).
async function upgradeCatalogue(c) {
  const ver = async () => Number(((await c.query("SELECT value FROM settings WHERE key = 'catalog_version'")).rows[0] || {}).value || 0);
  const setVer = (v) => c.query("INSERT INTO settings (key, value) VALUES ('catalog_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [String(v)]);
  if ((await ver()) < 2) {
    for (const p of SEED) {
      await c.query("UPDATE products SET price = $1, mrp = $2, flavors = $3, subtitle = $4, description = $5 WHERE id = $6",
        [p.price, p.mrp, JSON.stringify(p.flavors), p.subtitle, p.description, p.id]);
    }
    await setVer(2);
    console.log("[og] catalogue updated to v2");
  }
  if ((await ver()) < 3) {
    const cr = SEED.find((p) => p.id === "og-creatine");
    await c.query("UPDATE products SET flavors = $1, image = $2, description = $3 WHERE id = $4", [JSON.stringify(cr.flavors), cr.image, cr.description, cr.id]);
    await setVer(3);
    console.log("[og] catalogue updated to v3");
  }
  if ((await ver()) < 5) {
    const w = SEED.find((p) => p.id === "og-whey");
    await c.query("UPDATE products SET description = $1 WHERE id = $2", [w.description, w.id]);
    await setVer(5);
    console.log("[og] catalogue updated to v5");
  }
  if ((await ver()) < 6) {
    for (const p of SEED) await c.query("UPDATE products SET description = $1 WHERE id = $2", [p.description, p.id]);
    await setVer(6);
    console.log("[og] catalogue updated to v6");
  }
  if ((await ver()) < 7) {
    const w = SEED.find((p) => p.id === "og-whey");
    await c.query("UPDATE products SET flavors = $1, subtitle = $2 WHERE id = $3", [JSON.stringify(w.flavors), w.subtitle, w.id]);
    await setVer(7);
    console.log("[og] catalogue updated to v7");
  }
  if ((await ver()) < 8) {
    const y = SEED.find((p) => p.id === "og-yeast");
    await c.query("UPDATE products SET flavors = $1 WHERE id = $2", [JSON.stringify(y.flavors), y.id]);
    await setVer(8);
    console.log("[og] catalogue updated to v8");
  }
}

const ready = init();
const now = () => new Date().toISOString();

// ---- Products ----
const rowToProduct = (r) => ({
  id: r.id,
  name: r.name,
  shortName: r.short_name,
  subtitle: r.subtitle,
  description: r.description,
  flavors: JSON.parse(r.flavors),
  image: r.image,
  accent: r.accent,
  price: r.price,
  mrp: r.mrp,
  stock: r.stock,
  inStock: !!r.in_stock && (r.stock === null || r.stock > 0),
  inStockFlag: !!r.in_stock,
  active: !!r.active,
  supplyDays: r.supply_days,
});

async function listProducts({ includeInactive = false } = {}) {
  const rows = await all(`SELECT * FROM products ${includeInactive ? "" : "WHERE active = 1"} ORDER BY sort`);
  return rows.map(rowToProduct);
}
async function getProduct(id) {
  const r = await one("SELECT * FROM products WHERE id = $1", [id]);
  return r ? rowToProduct(r) : null;
}
async function updateProduct(id, { price, mrp, stock, inStock, active, supplyDays }) {
  await q("UPDATE products SET price = $1, mrp = $2, stock = $3, in_stock = $4, active = $5, supply_days = $6 WHERE id = $7",
    [price, mrp, stock, inStock ? 1 : 0, active ? 1 : 0, supplyDays, id]);
  return getProduct(id);
}

// ---- Settings ----
async function getSetting(key, fallback) {
  const r = await one("SELECT value FROM settings WHERE key = $1", [key]);
  return r ? r.value : fallback;
}
async function setSetting(key, value) {
  await q("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [key, String(value)]);
}

// ---- Orders ----
const rowToOrder = (r) =>
  r && {
    id: r.id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    status: r.status,
    customer: { name: r.name, phone: r.phone, email: r.email, address1: r.address1, address2: r.address2, city: r.city, state: r.state, pincode: r.pincode },
    items: JSON.parse(r.items),
    subtotal: r.subtotal,
    discount: r.discount || 0,
    deals: JSON.parse(r.deals || "[]"),
    coupon: r.coupon_code ? { code: r.coupon_code, percent: r.coupon_percent, discount: r.coupon_discount || 0 } : null,
    shipping: r.shipping,
    total: r.total,
    paymentProvider: r.payment_provider,
    gatewayOrderId: r.gateway_order_id,
    paymentId: r.payment_id,
    paidAt: r.paid_at,
    tracking: r.tracking,
    adminNote: r.admin_note,
    history: JSON.parse(r.history || "[]"),
  };

async function createOrder(o) {
  const ts = now();
  await tx(async (c) => {
    if (o.coupon) {
      // One order at a time per code, so the use limits hold even when two customers check out together.
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["coupon:" + o.coupon.code]);
      const err = await couponLimitError(o.coupon, o.customer.phone, c);
      if (err) throw Object.assign(new Error(err), { status: 409, fields: { coupon: err } });
    }
    await c.query(`
      INSERT INTO orders (id, created_at, updated_at, status, name, phone, email, address1, address2, city, state, pincode,
                          items, subtotal, shipping, total, payment_provider, history, discount, deals, coupon_code, coupon_percent, coupon_discount)
      VALUES ($1, $2, $3, 'pending_payment', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`, [
      o.id, ts, ts, o.customer.name, o.customer.phone, o.customer.email, o.customer.address1, o.customer.address2 || null,
      o.customer.city, o.customer.state, o.customer.pincode, JSON.stringify(o.items), o.subtotal, o.shipping, o.total,
      o.paymentProvider, JSON.stringify([{ at: ts, status: "pending_payment", by: "customer" }]), o.discount || 0, JSON.stringify(o.deals || []),
      o.coupon ? o.coupon.code : null, o.coupon ? o.coupon.percent : null, o.coupon ? o.coupon.discount : 0,
    ]);
  });
  return getOrder(o.id);
}

// ---- Coupons ----
const rowToCoupon = (r) => r && {
  code: r.code, influencer: r.influencer, percent: r.percent, expiresOn: r.expires_on, maxUses: r.max_uses,
  oncePerCustomer: !!r.once_per_customer, active: !!r.active, createdAt: r.created_at,
};
const LIVE = "('pending_payment','verifying','paid','packed','shipped','delivered')"; // an order that still holds its use
async function getCoupon(code, client = pool) {
  return rowToCoupon((await client.query("SELECT * FROM coupons WHERE code = $1", [code])).rows[0]);
}
/** Why this coupon can't be used right now (null if it can). Checks state, expiry and both use limits. */
async function couponLimitError(cp, phone, client = pool) {
  const c = await getCoupon(cp.code, client);
  if (!c || !c.active) return "This coupon isn't active";
  if (c.expiresOn && istDay() > c.expiresOn) return "This coupon has expired";
  if (c.maxUses) {
    const n = Number((await client.query(`SELECT COUNT(*) AS n FROM orders WHERE coupon_code = $1 AND status IN ${LIVE}`, [c.code])).rows[0].n);
    if (n >= c.maxUses) return "This coupon has reached its limit";
  }
  if (c.oncePerCustomer && phone) {
    const n = Number((await client.query(`SELECT COUNT(*) AS n FROM orders WHERE coupon_code = $1 AND phone = $2 AND status IN ${LIVE}`, [c.code, phone])).rows[0].n);
    if (n > 0) return "You've already used this coupon";
  }
  return null;
}
async function createCoupon({ code, influencer, percent, expiresOn, maxUses, oncePerCustomer }, ip) {
  return tx(async (c) => {
    const exists = (await c.query("SELECT 1 FROM coupons WHERE code = $1", [code])).rows[0];
    if (exists) throw Object.assign(new Error("That code already exists. Choose another."), { status: 409 });
    const ts = now();
    await c.query(`INSERT INTO coupons (code, influencer, percent, expires_on, max_uses, once_per_customer, active, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, 1, $7)`, [code, influencer, percent, expiresOn, maxUses, oncePerCustomer ? 1 : 0, ts]);
    await c.query("INSERT INTO coupon_events (code, action, at, ip) VALUES ($1, 'created', $2, $3)", [code, ts, ip]);
    return getCoupon(code, c);
  });
}
async function setCouponActive(code, active, ip) {
  return tx(async (c) => {
    const r = await c.query("UPDATE coupons SET active = $1 WHERE code = $2 RETURNING code", [active ? 1 : 0, code]);
    if (!r.rowCount) return null;
    await c.query("INSERT INTO coupon_events (code, action, at, ip) VALUES ($1, $2, $3, $4)", [code, active ? "resumed" : "paused", now(), ip]);
    return getCoupon(code, c);
  });
}
/** Every coupon with its results. Paid = paid, packed, shipped or delivered. */
async function listCoupons() {
  const rows = await all(`
    SELECT c.*,
      COUNT(o.id) FILTER (WHERE o.status IN ${PAID})::int AS paid_orders,
      COALESCE(SUM(o.total) FILTER (WHERE o.status IN ${PAID}), 0)::int AS paid_sales,
      COALESCE(SUM(o.coupon_discount) FILTER (WHERE o.status IN ${PAID}), 0)::int AS paid_discount,
      COUNT(o.id) FILTER (WHERE o.status IN ('pending_payment','verifying'))::int AS awaiting,
      COUNT(o.id) FILTER (WHERE o.status IN ('cancelled','refunded'))::int AS cancelled,
      COUNT(o.id) FILTER (WHERE o.status IN ${LIVE})::int AS uses,
      COUNT(DISTINCT o.phone) FILTER (WHERE o.status IN ${PAID})::int AS customers
    FROM coupons c LEFT JOIN orders o ON o.coupon_code = c.code
    GROUP BY c.code ORDER BY c.created_at DESC`);
  return rows.map((r) => ({ ...rowToCoupon(r), paidOrders: r.paid_orders, paidSales: r.paid_sales, paidDiscount: r.paid_discount,
    awaiting: r.awaiting, cancelled: r.cancelled, uses: r.uses, customers: r.customers }));
}
async function couponOrders(code) {
  return (await all("SELECT * FROM orders WHERE coupon_code = $1 ORDER BY created_at DESC", [code])).map(rowToOrder);
}
async function couponEvents(code) {
  return all("SELECT action, at, ip FROM coupon_events WHERE code = $1 ORDER BY id", [code]);
}
async function getOrder(id, client = pool) {
  return rowToOrder((await client.query("SELECT * FROM orders WHERE id = $1", [id])).rows[0]);
}
async function getOrderByGatewayId(gid) {
  return rowToOrder(await one("SELECT * FROM orders WHERE gateway_order_id = $1", [gid]));
}
async function setGatewayOrderId(id, gid) {
  await q("UPDATE orders SET gateway_order_id = $1, updated_at = $2 WHERE id = $3", [gid, now(), id]);
}

function pushHistory(order, status, by, extra) {
  const h = order.history.concat([{ at: now(), status, by, ...(extra || {}) }]);
  return JSON.stringify(h.slice(-50));
}

/** Idempotently mark an order paid and decrement tracked stock. Returns the order. */
async function markPaid(id, paymentId, by = "payment") {
  await tx(async (c) => {
    const r = (await c.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [id])).rows[0];
    const order = rowToOrder(r);
    if (!order || (order.status !== "pending_payment" && order.status !== "verifying")) return;
    const ts = now();
    await c.query("UPDATE orders SET status = 'paid', payment_id = $1, paid_at = $2, updated_at = $3, history = $4 WHERE id = $5",
      [paymentId, ts, ts, pushHistory(order, "paid", by), id]);
    for (const it of order.items) {
      await c.query("UPDATE products SET stock = GREATEST(stock - $1, 0) WHERE id = $2 AND stock IS NOT NULL", [it.qty, it.productId]);
    }
  });
  return getOrder(id);
}

async function updateOrderAdmin(id, { status, tracking, adminNote }) {
  const found = await tx(async (c) => {
    const order = rowToOrder((await c.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [id])).rows[0]);
    if (!order) return false;
    // A UPI reference the admin could not find is released (kept in history) so the customer can submit the right one.
    const rejectingUpi = order.status === "verifying" && status === "pending_payment";
    const history = status && status !== order.status
      ? pushHistory(order, status, "admin", rejectingUpi && order.paymentId ? { note: "UPI payment not found", ref: order.paymentId } : undefined)
      : JSON.stringify(order.history);
    await c.query("UPDATE orders SET status = $1, tracking = $2, admin_note = $3, updated_at = $4, history = $5, payment_id = $6 WHERE id = $7", [
      status || order.status,
      tracking !== undefined ? tracking : order.tracking,
      adminNote !== undefined ? adminNote : order.adminNote,
      now(),
      history,
      rejectingUpi ? null : order.paymentId,
      id,
    ]);
    return true;
  });
  return found ? getOrder(id) : null;
}

/**
 * Customer submits the UPI reference (UTR) after paying by QR / UPI ID. Moves the order to 'verifying'
 * until the admin confirms the money arrived. Returns { order } or { error: "state" | "duplicate" }.
 */
async function submitUpiPayment(id, utr) {
  const out = await tx(async (c) => {
    const order = rowToOrder((await c.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [id])).rows[0]);
    if (!order) return { error: "missing" };
    if (order.status !== "pending_payment" && order.status !== "verifying") return { error: "state", status: order.status };
    const dup = (await c.query(
      "SELECT id FROM orders WHERE payment_id = $1 AND id <> $2 AND status NOT IN ('pending_payment','cancelled') LIMIT 1", [utr, id])).rows[0];
    if (dup) return { error: "duplicate" };
    const history = order.status === "verifying" && order.paymentId === utr
      ? JSON.stringify(order.history)
      : pushHistory(order, "verifying", "customer", { ref: utr });
    await c.query("UPDATE orders SET status = 'verifying', payment_id = $1, updated_at = $2, history = $3 WHERE id = $4", [utr, now(), history, id]);
    return { ok: true };
  });
  return out.ok ? { order: await getOrder(id) } : out;
}

/** Unpaid orders placed with this phone number in the last `hours` hours. */
async function countRecentUnpaid(phone, hours) {
  const since = new Date(Date.now() - hours * 3600e3).toISOString();
  return Number((await one("SELECT COUNT(*) AS n FROM orders WHERE phone = $1 AND status = 'pending_payment' AND created_at >= $2", [phone, since])).n);
}

async function listOrders({ status, q: search, limit = 200, offset = 0 } = {}) {
  const where = [];
  const args = [];
  const arg = (v) => (args.push(v), "$" + args.length);
  if (status && status !== "all") {
    if (status === "open") where.push("status IN ('verifying','paid','packed','shipped')");
    else where.push(`status = ${arg(status)}`);
  }
  if (search) {
    const like = arg(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
    where.push(`(id ILIKE ${like} OR name ILIKE ${like} OR phone ILIKE ${like} OR email ILIKE ${like} OR pincode ILIKE ${like} OR city ILIKE ${like} OR payment_id ILIKE ${like})`);
  }
  const sql = `SELECT * FROM orders ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ${arg(limit)} OFFSET ${arg(offset)}`;
  return (await all(sql, args)).map(rowToOrder);
}

// ---- Reorder reminders ----
// A box lasts (qty × product supply_days) days from delivery (or payment, if not yet marked delivered).
// A reminder is due from `leadDays` before it runs out (day 25 of 28) until it is sent or skipped,
// and drops off if the customer has since placed another order for a reminder product.
const DAY = 864e5;
const REMINDER_LEAD_DAYS = 3;
const REMINDER_UPCOMING_DAYS = 7;
const REMINDER_MAX_OVERDUE_DAYS = 30;
const PAID = "('paid','packed','shipped','delivered')";

async function reorderReminders(at = Date.now()) {
  const supply = Object.fromEntries((await all("SELECT id, supply_days FROM products")).map((r) => [r.id, r.supply_days]));
  const rows = await all(`
    SELECT o.*, r.status AS r_status, r.at AS r_at, r.message AS r_message
    FROM orders o LEFT JOIN reminders r ON r.order_id = o.id
    WHERE o.status IN ${PAID} ORDER BY o.created_at`);

  const cards = [];
  const latestByPhone = {};
  for (const r of rows) {
    const o = rowToOrder(r);
    const lines = o.items.filter((i) => supply[i.productId] > 0);
    if (!lines.length) continue;
    const totalDays = lines.reduce((s, i) => s + i.qty * supply[i.productId], 0);
    const delivered = o.history.find((h) => h.status === "delivered");
    const start = (delivered && delivered.at) || o.paidAt || o.createdAt;
    const runOut = Date.parse(start) + totalDays * DAY;
    const card = {
      orderId: o.id,
      name: o.customer.name,
      phone: o.customer.phone,
      city: o.customer.city,
      items: lines.map((i) => ({ name: i.name, flavor: i.flavor, qty: i.qty })),
      startedAt: start,
      startedFrom: delivered ? "delivery" : "payment",
      totalDays,
      daysUsed: Math.max(0, Math.floor((at - Date.parse(start)) / DAY)),
      daysLeft: Math.ceil((runOut - at) / DAY),
      runOutAt: new Date(runOut).toISOString(),
      dueAt: new Date(runOut - REMINDER_LEAD_DAYS * DAY).toISOString(),
      reminder: r.r_status ? { status: r.r_status, at: r.r_at, message: r.r_message } : null,
      createdAt: o.createdAt,
    };
    cards.push(card);
    latestByPhone[o.customer.phone] = card.orderId; // rows are oldest → newest
  }

  const due = [], upcoming = [], done = [];
  for (const c of cards) {
    if (c.reminder) {
      if (at - Date.parse(c.reminder.at) < 30 * DAY) done.push(c);
      continue;
    }
    if (latestByPhone[c.phone] !== c.orderId) continue; // already reordered
    const dueIn = Date.parse(c.dueAt) - at;
    if (dueIn <= 0 && c.daysLeft >= -REMINDER_MAX_OVERDUE_DAYS) due.push(c);
    else if (dueIn > 0 && dueIn <= REMINDER_UPCOMING_DAYS * DAY) upcoming.push(c);
  }
  due.sort((a, b) => a.daysLeft - b.daysLeft);
  upcoming.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  done.sort((a, b) => Date.parse(b.reminder.at) - Date.parse(a.reminder.at));
  return { leadDays: REMINDER_LEAD_DAYS, due, upcoming, done };
}

async function setReminder(orderId, status, message) {
  if (status === "reset") await q("DELETE FROM reminders WHERE order_id = $1", [orderId]);
  else await q(`INSERT INTO reminders (order_id, status, at, message) VALUES ($1, $2, $3, $4)
    ON CONFLICT (order_id) DO UPDATE SET status = EXCLUDED.status, at = EXCLUDED.at, message = EXCLUDED.message`,
    [orderId, status, now(), message || null]);
}

// ---- Demo orders (ids contain "-DEMO") ----
async function countDemoOrders() {
  return Number((await one("SELECT COUNT(*) AS n FROM orders WHERE id LIKE '%-DEMO%'")).n);
}
async function insertDemoOrders(orders) {
  return tx(async (c) => {
    await clearDemoOrders(c);
    for (const o of orders) {
      const cu = o.customer;
      await c.query(`
        INSERT INTO orders (id, created_at, updated_at, status, name, phone, email, address1, address2, city, state, pincode,
          items, subtotal, shipping, total, payment_provider, payment_id, paid_at, tracking, admin_note, history)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`, [
        o.id, o.createdAt, o.updatedAt, o.status, cu.name, cu.phone, cu.email, cu.address1, cu.address2, cu.city, cu.state, cu.pincode,
        JSON.stringify(o.items), o.subtotal, o.shipping, o.total, o.paymentProvider, o.paymentId, o.paidAt, o.tracking, o.adminNote, JSON.stringify(o.history),
      ]);
      if (o.reminder) await c.query("INSERT INTO reminders (order_id, status, at, message) VALUES ($1, $2, $3, $4)", [o.id, o.reminder.status, o.reminder.at, o.reminder.message]);
    }
    return orders.length;
  });
}
async function clearDemoOrders(client = pool) {
  await client.query("DELETE FROM reminders WHERE order_id LIKE '%-DEMO%'");
  return (await client.query("DELETE FROM orders WHERE id LIKE '%-DEMO%'")).rowCount;
}

// ---- Analytics ----
function istDay(d = new Date()) {
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

async function trackEvent(sid, type) {
  await q("INSERT INTO events (day, sid, type) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [istDay(), sid, type]);
}

// IST calendar day of an order, as 'YYYY-MM-DD'.
const DAY_EXPR = "to_char((created_at::timestamptz AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD')";

async function stats(days) {
  const since = days ? istDay(new Date(Date.now() - (days - 1) * 86400000)) : "0000-00-00";
  const [k, funnelRows, daily, visitsDaily, byState, paidOrders, queue] = await Promise.all([
    one(`
      SELECT
        COALESCE(SUM(CASE WHEN status IN ${PAID} THEN total END), 0)::int  AS revenue,
        COUNT(*) FILTER (WHERE status IN ${PAID})::int                     AS paid,
        COUNT(*) FILTER (WHERE status = 'pending_payment')::int            AS pending,
        COUNT(*) FILTER (WHERE status = 'verifying')::int                  AS verifying,
        COUNT(*) FILTER (WHERE status IN ('cancelled','refunded'))::int    AS cancelled,
        COUNT(*)::int AS created
      FROM orders WHERE ${DAY_EXPR} >= $1`, [since]),
    all("SELECT type, COUNT(DISTINCT sid)::int AS n FROM events WHERE day >= $1 GROUP BY type", [since]),
    all(`
      SELECT ${DAY_EXPR} AS day,
        COALESCE(SUM(CASE WHEN status IN ${PAID} THEN total END), 0)::int AS revenue,
        COUNT(*) FILTER (WHERE status IN ${PAID})::int AS orders
      FROM orders WHERE ${DAY_EXPR} >= $1 GROUP BY 1 ORDER BY 1`, [since]),
    all("SELECT day, COUNT(DISTINCT sid)::int AS n FROM events WHERE type = 'visit' AND day >= $1 GROUP BY day ORDER BY day", [since]),
    all(`
      SELECT state, COUNT(*)::int AS orders, SUM(total)::int AS revenue FROM orders
      WHERE status IN ${PAID} AND ${DAY_EXPR} >= $1 GROUP BY state ORDER BY revenue DESC, state`, [since]),
    all(`SELECT items, subtotal, discount, coupon_discount FROM orders WHERE status IN ${PAID} AND ${DAY_EXPR} >= $1 ORDER BY created_at`, [since]),
    all("SELECT status, COUNT(*)::int AS n FROM orders WHERE status IN ('verifying','paid','packed','shipped') GROUP BY status"),
  ]);
  const f = Object.fromEntries(funnelRows.map((r) => [r.type, r.n]));

  const mix = {};
  for (const r of paidOrders) {
    // Spread any sale discount across the order's items, so product revenue matches what was actually paid.
    const share = r.subtotal > 0 ? 1 - ((r.discount || 0) + (r.coupon_discount || 0)) / r.subtotal : 1;
    for (const it of JSON.parse(r.items)) {
      const key = `${it.name} · ${it.flavor}`;
      mix[key] = mix[key] || { label: key, productId: it.productId, units: 0, revenue: 0 };
      mix[key].units += it.qty;
      mix[key].revenue += Math.round(it.qty * it.price * share);
    }
  }

  return {
    since,
    revenue: k.revenue,
    paidOrders: k.paid,
    pendingPayments: k.pending,
    verifyingPayments: k.verifying,
    cancelled: k.cancelled,
    ordersCreated: k.created,
    aov: k.paid ? Math.round(k.revenue / k.paid) : 0,
    funnel: {
      visitors: f.visit || 0,
      addedToCart: f.add_to_cart || 0,
      checkoutStarted: f.checkout_start || 0,
      paid: k.paid,
    },
    daily,
    visitsDaily,
    byState,
    productMix: Object.values(mix).sort((a, b) => b.revenue - a.revenue),
    queue: Object.fromEntries(queue.map((r) => [r.status, r.n])),
  };
}

/** Cheap connectivity check for /health. */
async function ping() {
  await q("SELECT 1");
}

module.exports = {
  DB_LABEL, ready, ping, pool,
  listProducts, getProduct, updateProduct,
  getSetting, setSetting,
  createOrder, countRecentUnpaid, getOrder, getOrderByGatewayId, setGatewayOrderId, markPaid, submitUpiPayment, updateOrderAdmin, listOrders,
  trackEvent, stats, istDay,
  reorderReminders, setReminder,
  countDemoOrders, insertDemoOrders, clearDemoOrders,
  getCoupon, couponLimitError, createCoupon, setCouponActive, listCoupons, couponOrders, couponEvents,
};
