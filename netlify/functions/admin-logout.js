/**
 * POST /api/admin-logout
 * Clears the HttpOnly session cookie.
 */
const { buildSessionCookie, isAllowedOrigin, jsonResponse } = require("./_lib/auth");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "POST" });
  }
  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }
  return jsonResponse(
    200,
    { authenticated: false },
    { "Set-Cookie": buildSessionCookie("", event, true) }
  );
};
