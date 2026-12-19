/**
 * POST /api/admin-login
 * Rate-limited server-side authentication issuing an HttpOnly signed session cookie.
 */
const {
  isAuthConfigured,
  getMissingAuthVars,
  verifyAdminPassword,
  createSessionToken,
  buildSessionCookie,
  getClientIpHash,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
  getConfigStatus,
} = require("./_lib/auth");

const loginAttempts = new Map();
function checkLoginRateLimit(key) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const recent = (loginAttempts.get(key) || []).filter((ts) => ts > now - windowMs);
  if (recent.length >= 6) {
    loginAttempts.set(key, recent);
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)) };
  }
  recent.push(now);
  loginAttempts.set(key, recent);
  return { allowed: true, retryAfterSec: 0 };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "POST" });
  }

  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }

  if (!isAuthConfigured()) {
    return jsonResponse(503, {
      error: "Admin authentication is not configured on the server yet.",
      missingEnv: getMissingAuthVars(),
    });
  }

  const ipHash = getClientIpHash(event);
  const limit = checkLoginRateLimit(`login:${ipHash}`);
  if (!limit.allowed) {
    return jsonResponse(
      429,
      { error: "Too many login attempts. Please wait a few minutes and try again." },
      { "Retry-After": String(limit.retryAfterSec) }
    );
  }

  const body = parseJsonBody(event);
  if (body === null) {
    return jsonResponse(400, { error: "Invalid JSON payload." });
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (!password) {
    return jsonResponse(400, { error: "Please enter the studio password." });
  }

  if (!(await verifyAdminPassword(password))) {
    return jsonResponse(401, { error: "Invalid credentials." });
  }

  const token = createSessionToken();
  return jsonResponse(
    200,
    {
      authenticated: true,
      email: (process.env.ADMIN_EMAIL || "").trim() || "Studio Admin",
      config: getConfigStatus(),
    },
    { "Set-Cookie": buildSessionCookie(token, event, false) }
  );
};
