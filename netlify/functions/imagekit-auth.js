/**
 * GET /api/imagekit-auth
 * Admin-only endpoint returning short-lived ImageKit upload signature parameters.
 * Private API key stays strictly on the server.
 */
const crypto = require("node:crypto");
const { verifySession, isAllowedOrigin, jsonResponse } = require("./_lib/auth");

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "GET" });
  }

  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }

  const session = verifySession(event);
  if (!session) {
    return jsonResponse(401, { error: "Unauthorized. Please sign in first." });
  }

  const urlEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || "").trim();
  const publicKey = (process.env.IMAGEKIT_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY || "").trim();

  if (!urlEndpoint || !publicKey || !privateKey) {
    return jsonResponse(503, {
      error: "ImageKit server upload credentials are not configured.",
      notConfigured: true,
      missing: [
        !urlEndpoint ? "IMAGEKIT_URL_ENDPOINT" : null,
        !publicKey ? "IMAGEKIT_PUBLIC_KEY" : null,
        !privateKey ? "IMAGEKIT_PRIVATE_KEY" : null,
      ].filter(Boolean),
    });
  }

  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 1800; // 30 minutes
  const signature = crypto
    .createHmac("sha1", privateKey)
    .update(token + expire)
    .digest("hex");

  return jsonResponse(200, {
    token,
    expire,
    signature,
    publicKey,
    urlEndpoint,
  });
};
