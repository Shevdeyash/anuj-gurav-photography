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
const { checkMemoryRateLimit } = require("./_lib/rateLimit");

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
  const limit = checkMemoryRateLimit(`login:${ipHash}`, 6, 15 * 60 * 1000);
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

  if (!verifyAdminPassword(password)) {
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
