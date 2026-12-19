/**
 * GET /api/admin-session
 * Checks the HttpOnly signed session cookie and returns boolean configuration status.
 * Never exposes secrets, password hashes, API keys, or tokens.
 */
const {
  verifySession,
  isAuthConfigured,
  getMissingAuthVars,
  jsonResponse,
  getConfigStatus,
} = require("./_lib/auth");

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "GET" });
  }

  const session = verifySession(event);
  if (!session) {
    return jsonResponse(200, {
      authenticated: false,
      authConfigured: isAuthConfigured(),
      missingAuthVars: isAuthConfigured() ? [] : getMissingAuthVars(),
    });
  }

  return jsonResponse(200, {
    authenticated: true,
    email: session.email || "Studio Admin",
    config: getConfigStatus(),
  });
};
