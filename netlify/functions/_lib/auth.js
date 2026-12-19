/**
 * Shared authentication, cookie, origin, and HTTP response helpers.
 * Zero external dependencies — uses built-in node:crypto only.
 * NEVER exposes secrets, password hashes, or tokens to clients.
 */
const crypto = require("node:crypto");

const COOKIE_NAME = "cc_admin_session";
const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours
const BLOB_STORE_NAME = "studio-auth";
const BLOB_PASSWORD_KEY = "admin-password";

function getPasswordStore() {
  try {
    const { getStore } = require("@netlify/blobs");
    return getStore(BLOB_STORE_NAME);
  } catch {
    return null;
  }
}

async function getStoredPasswordRecord() {
  const store = getPasswordStore();
  if (!store) return null;
  try {
    const record = await store.get(BLOB_PASSWORD_KEY, { type: "json" });
    if (record && typeof record.hash === "string" && record.hash.includes(":")) {
      return record;
    }
    return null;
  } catch {
    return null;
  }
}

async function saveStoredPassword(newPassword) {
  const store = getPasswordStore();
  if (!store) {
    throw new Error("Persistent storage (Netlify Blobs) is unavailable in this environment.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(newPassword, salt, 64).toString("hex");
  await store.setJSON(BLOB_PASSWORD_KEY, {
    hash: `${salt}:${derived}`,
    updatedAt: new Date().toISOString(),
  });
}

function getAdminPassword() {
  return (process.env.ADMIN_PASSWORD || "").trim();
}

function getSessionSecret() {
  const explicit = (process.env.SESSION_SECRET || "").trim();
  if (explicit.length >= 16) return explicit;

  const adminPassword = getAdminPassword();
  if (!adminPassword) return "";

  // Deterministically derive a high-entropy server-side signing key from
  // server-only environment state so all serverless function bundles share it
  // without requiring manual SESSION_SECRET generation.
  const siteScope = (process.env.SITE_ID || "").trim();
  return crypto
    .createHmac("sha256", adminPassword)
    .update(`craft-creator-session-v1|${siteScope}`)
    .digest("hex");
}

function isAuthConfigured() {
  return Boolean(getAdminPassword());
}

function getMissingAuthVars() {
  return getAdminPassword() ? [] : ["ADMIN_PASSWORD"];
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

async function verifyAdminPassword(candidate) {
  if (typeof candidate !== "string" || candidate.length === 0 || candidate.length > 256) {
    return false;
  }

  // Prefer persistently updated password hash in Netlify Blobs when present
  const stored = await getStoredPasswordRecord();
  if (stored) {
    const [saltHex, hashHex] = stored.hash.split(":");
    if (!saltHex || !hashHex) return false;
    try {
      const derived = crypto.scryptSync(candidate, saltHex, 64).toString("hex");
      return safeEqual(derived, hashHex);
    } catch {
      return false;
    }
  }

  const configuredPassword = getAdminPassword();
  if (!configuredPassword) return false;

  // Compare fixed-length SHA-256 digests in constant time so password length is never leaked.
  const candidateDigest = crypto.createHash("sha256").update(candidate, "utf8").digest();
  const expectedDigest = crypto.createHash("sha256").update(configuredPassword, "utf8").digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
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

  return {
    authConfigured: isAuthConfigured(),
    missingAuthVars: getMissingAuthVars(),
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

async function authorizeAdmin(event) {
  const session = verifySession(event);
  if (session) {
    return { authorized: true, method: "session", session };
  }
  const headers = event.headers || {};
  const headerPassword = headers["x-admin-password"] || headers["X-Admin-Password"] || "";
  if (typeof headerPassword === "string" && headerPassword.length > 0) {
    const valid = await verifyAdminPassword(headerPassword);
    if (valid) {
      return { authorized: true, method: "header", session: null };
    }
  }
  return { authorized: false, method: null, session: null };
}

function getImageKitConfig() {
  return {
    urlEndpoint: (process.env.IMAGEKIT_URL_ENDPOINT || "").trim().replace(/\/+$/, ""),
    publicKey: (process.env.IMAGEKIT_PUBLIC_KEY || "").trim(),
    privateKey: (process.env.IMAGEKIT_PRIVATE_KEY || "").trim(),
  };
}

function getImageKitBasicAuthHeader(privateKey) {
  return `Basic ${Buffer.from(`${privateKey}:`).toString("base64")}`;
}

async function resolveImageKitFileId(privateKey, fileId, ikPath) {
  const cleanId = sanitizeText(fileId, 120);
  if (cleanId) return cleanId;

  const cleanPath = sanitizeText(ikPath, 260).replace(/^\/+/, "");
  if (!cleanPath) return "";

  const parts = cleanPath.split("/");
  const name = parts.pop();
  const folder = parts.length ? `/portfolio/${parts.join("/")}` : "/portfolio";
  const query = new URLSearchParams({
    path: folder,
    searchQuery: `name = "${name.replace(/"/g, "")}"`,
    limit: "5",
  });

  const res = await fetch(`https://api.imagekit.io/v1/files?${query.toString()}`, {
    method: "GET",
    headers: {
      Authorization: getImageKitBasicAuthHeader(privateKey),
      Accept: "application/json",
    },
  });
  if (!res.ok) return "";
  const list = await res.json().catch(() => []);
  if (Array.isArray(list) && list.length > 0 && list[0].fileId) {
    return list[0].fileId;
  }
  return "";
}

module.exports = {
  isAuthConfigured,
  getMissingAuthVars,
  verifyAdminPassword,
  saveStoredPassword,
  createSessionToken,
  verifySession,
  authorizeAdmin,
  buildSessionCookie,
  getClientIpHash,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
  getConfigStatus,
  getImageKitConfig,
  getImageKitBasicAuthHeader,
  resolveImageKitFileId,
  sanitizeText,
};
