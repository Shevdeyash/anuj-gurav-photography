/**
 * POST /api/image-delete
 * Admin-only endpoint that deletes an actual file from ImageKit by fileId
 * (or resolves fileId from ikPath if missing).
 */
const {
  authorizeAdmin,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
  getImageKitConfig,
  getImageKitBasicAuthHeader,
  resolveImageKitFileId,
  sanitizeText,
} = require("./_lib/auth");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "POST" });
  }

  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }

  const auth = await authorizeAdmin(event);
  if (!auth.authorized) {
    return jsonResponse(401, { error: "Unauthorized. Admin authentication required." });
  }

  const { privateKey } = getImageKitConfig();
  if (!privateKey) {
    return jsonResponse(503, { error: "IMAGEKIT_PRIVATE_KEY is not configured." });
  }

  const body = parseJsonBody(event);
  if (body === null) {
    return jsonResponse(400, { error: "Invalid JSON payload." });
  }

  const resolvedFileId = await resolveImageKitFileId(
    privateKey,
    body.fileId,
    body.ikPath
  );

  if (!resolvedFileId) {
    return jsonResponse(400, {
      error: "A valid ImageKit fileId (or resolvable ikPath) is required to delete.",
    });
  }

  try {
    const res = await fetch(
      `https://api.imagekit.io/v1/files/${encodeURIComponent(resolvedFileId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: getImageKitBasicAuthHeader(privateKey),
          Accept: "application/json",
        },
      }
    );

    if (res.status === 204 || res.ok) {
      return jsonResponse(200, {
        deleted: true,
        fileId: sanitizeText(resolvedFileId, 120),
      });
    }

    const errData = await res.json().catch(() => ({}));
    return jsonResponse(res.status, {
      error: errData.message || `ImageKit delete failed (HTTP ${res.status}).`,
    });
  } catch (err) {
    console.error("ImageKit delete error:", err.message);
    return jsonResponse(500, { error: "Failed to reach ImageKit delete API." });
  }
};
