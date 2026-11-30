// Time-based one-time passwords (RFC 6238) for the admin's two-step sign-in — the 6-digit codes shown by
// Google Authenticator, Microsoft Authenticator, Authy, 1Password and similar apps.
const crypto = require("crypto");

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buf) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = String(str || "").toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) return null;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** A fresh 160-bit secret, base32-encoded, for ADMIN_TOTP_SECRET. */
const newSecret = () => base32Encode(crypto.randomBytes(20));

/** True if the string is a usable secret (base32, at least 128 bits). */
function isValidSecret(secret) {
  const key = base32Decode(secret);
  return !!key && key.length >= 16;
}

function codeAt(key, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", key).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

/**
 * Check a 6-digit code against the secret, allowing one 30-second step of clock drift either way.
 * Returns the matching time step (so the caller can refuse a code that was already used), or null.
 */
function verify(secret, code, now = Date.now()) {
  const key = base32Decode(secret);
  const c = String(code || "").replace(/\s/g, "");
  if (!key || !/^\d{6}$/.test(c)) return null;
  const step = Math.floor(now / 30000);
  for (const s of [step, step - 1, step + 1]) {
    if (crypto.timingSafeEqual(Buffer.from(codeAt(key, s)), Buffer.from(c))) return s;
  }
  return null;
}

/** otpauth:// link that authenticator apps read from a QR code. */
const otpauthUri = (secret, account = "admin") =>
  `otpauth://totp/${encodeURIComponent("OG Admin:" + account)}?secret=${secret}&issuer=${encodeURIComponent("OG Admin")}&algorithm=SHA1&digits=6&period=30`;

module.exports = { newSecret, isValidSecret, verify, otpauthUri, base32Encode, base32Decode, codeAt };
