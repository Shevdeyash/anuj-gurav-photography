/**
 * Shared authentication, cookie, origin, and HTTP response helpers.
 * Zero external dependencies — uses built-in node:crypto only.
 * NEVER exposes secrets, password hashes, or tokens to clients.
 */
const crypto = require("node:crypto");

const COOKIE_NAME = "cc_admin_session";
const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours

function getSessionSecret() {
  return (process.env.SESSION_SECRET || "").trim();
}

function isAuthConfigured() {
  const secret = getSessionSecret();
  const hasPasswordHash = Boolean((process.env.ADMIN_PASSWORD_HASH || "").trim());
  const hasPlainPassword = Boolean((process.env.ADMIN_PASSWORD || "").trim());
  return secret.length >= 16 && (hasPasswordHash || hasPlainPassword);
}

function getMissingAuthVars() {
  const missing = [];
  if (getSessionSecret().length < 16) missing.push("SESSION_SECRET (min 16 chars)");
  if (
    !(process.env.ADMIN_PASSWORD_HASH || "").trim() &&
    !(process.env.ADMIN_PASSWORD || "").trim()
  ) {
    missing.push("ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD)");
  }
  return missing;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyAdminPassword(candidate) {
  if (typeof candidate !== "string" || candidate.length === 0 || candidate.length > 256) {
    return false;
  }

  const storedHash = (process.env.ADMIN_PASSWORD_HASH || "").trim();
  if (storedHash) {
    // Expected format: "<salt_hex>:<scrypt_hash_hex>" (64-byte keylen)
    const parts = storedHash.split(":");
    if (parts.length === 2) {
      const [saltHex, hashHex] = parts;
      if (saltHex && hashHex) {
        try {
          const derived = crypto.scryptSync(candidate, saltHex, 64).toString("hex");
          return safeEqual(derived, hashHex);
        } catch {
          return false;
        }
      }
    }
    // Fallback: raw SHA-256 hex digest if configured that way
    if (/^[a-f0-9]{64}$/i.test(storedHash)) {
      const sha = crypto.createHash("sha256").update(candidate, "utf8").digest("hex");
      return safeEqual(sha.toLowerCase(), storedHash.toLowerCase());
    }
    return false;
  }

  const plainPassword = (process.env.ADMIN_PASSWORD || "").trim();
  if (plainPassword) {
    return safeEqual(candidate, plainPassword);
  }

  return false;
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(input) {
  let str = String(input).replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4) str += "=";
  return Buffer.from(str, "base64").toString("utf8");
}

function signPayload(payloadB64, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function createSessionToken() {
  const secret = getSessionSecret();
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    role: "admin",
    email: (process.env.ADMIN_EMAIL || "").trim() || "studio-admin",
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    jti: crypto.randomBytes(12).toString("hex"),
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

function parseCookies(headerValue) {
  const cookies = {};
  if (!headerValue) return cookies;
  for (const part of headerValue.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function verifySession(event) {
  const secret = getSessionSecret();
  if (secret.length < 16) return null;

  const headers = event.headers || {};
  const cookieHeader = headers.cookie || headers.Cookie || "";
  const cookies = parseCookies(cookieHeader);
  const token = cookies[COOKIE_NAME];
  if (!token || !token.includes(".")) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  const expectedSig = signPayload(payloadB64, secret);
  if (!safeEqual(providedSig, expectedSig)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64));
    const now = Math.floor(Date.now() / 1000);
    if (!payload || payload.role !== "admin" || !payload.exp || payload.exp < now) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function isSecureRequest(event) {
  const headers = event.headers || {};
  const proto = headers["x-forwarded-proto"] || headers["X-Forwarded-Proto"] || "";
  if (proto.toLowerCase().includes("https")) return true;
  const host = headers.host || headers.Host || "";
  return !host.startsWith("localhost") && !host.startsWith("127.0.0.1");
}

function buildSessionCookie(token, event, clear = false) {
  const parts = [
    `${COOKIE_NAME}=${clear ? "" : encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    clear ? "Max-Age=0" : `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isSecureRequest(event)) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function getClientIpHash(event) {
  const headers = event.headers || {};
  const rawIp =
    headers["x-nf-client-connection-ip"] ||
    (headers["x-forwarded-for"] || headers["X-Forwarded-For"] || "").split(",")[0].trim() ||
    "unknown";
  const salt = getSessionSecret() || "craft-creator-ip-salt";
  return crypto.createHash("sha256").update(`${salt}:${rawIp}`).digest("hex").slice(0, 32);
}

function isAllowedOrigin(event) {
  const headers = event.headers || {};
  const origin = headers.origin || headers.Origin;
  if (!origin) return true; // same-origin / non-CORS tools
  const host = headers.host || headers.Host || "";
  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host === host) return true;
  } catch {
    return false;
  }
  const allowList = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return allowList.includes(origin);
}

function jsonResponse(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

function parseJsonBody(event) {
  if (!event.body) return {};
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return null;
  }
}

function getConfigStatus() {
  const imagekitEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || "").trim();
  const imagekitPublicKey = (process.env.IMAGEKIT_PUBLIC_KEY || "").trim();
  const imagekitPrivateKey = (process.env.IMAGEKIT_PRIVATE_KEY || "").trim();
  const supabaseUrl = (process.env.SUPABASE_URL || "").trim();
  const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  return {
    authConfigured: isAuthConfigured(),
    missingAuthVars: getMissingAuthVars(),
    supabaseConfigured: Boolean(supabaseUrl && supabaseServiceKey),
    imagekitConfigured: Boolean(imagekitEndpoint && imagekitPublicKey && imagekitPrivateKey),
    imagekitUrlEndpointConfigured: Boolean(imagekitEndpoint),
    imagekitPublicKeyConfigured: Boolean(imagekitPublicKey),
    imagekitPrivateKeyConfigured: Boolean(imagekitPrivateKey),
  };
}

function sanitizeText(value, maxLen = 500) {
  return String(value || "")
    .replace(/\0/g, "")
    .trim()
    .slice(0, maxLen);
}

module.exports = {
  isAuthConfigured,
  getMissingAuthVars,
  verifyAdminPassword,
  createSessionToken,
  verifySession,
  buildSessionCookie,
  getClientIpHash,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
  getConfigStatus,
  sanitizeText,
};
