/**
 * GET /api/site-data-get
 * Admin-authenticated helper to enrich gallery items with real ImageKit fileIds
 * from /portfolio when fileIds are missing.
 */
const {
  authorizeAdmin,
  isAllowedOrigin,
  jsonResponse,
  getImageKitConfig,
  getImageKitBasicAuthHeader,
} = require("./_lib/auth");

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "GET" });
  }

  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }

  const auth = await authorizeAdmin(event);
  if (!auth.authorized) {
    return jsonResponse(401, { error: "Unauthorized." });
  }

  const { privateKey } = getImageKitConfig();
  if (!privateKey) {
    return jsonResponse(503, { error: "IMAGEKIT_PRIVATE_KEY is not configured." });
  }

  try {
    const res = await fetch(
      "https://api.imagekit.io/v1/files?path=/portfolio&limit=200",
      {
        method: "GET",
        headers: {
          Authorization: getImageKitBasicAuthHeader(privateKey),
          Accept: "application/json",
        },
      }
    );

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return jsonResponse(res.status, {
        error: errData.message || `ImageKit list failed (HTTP ${res.status}).`,
      });
    }

    const files = await res.json().catch(() => []);
    const map = {};
    if (Array.isArray(files)) {
      files.forEach((f) => {
        if (f && f.filePath && f.fileId) {
          const ikPath = f.filePath.replace(/^\/?portfolio\//, "");
          map[ikPath] = { fileId: f.fileId, url: f.url || "", name: f.name || "" };
        }
      });
    }

    return jsonResponse(200, { filesByIkPath: map, total: Object.keys(map).length });
  } catch (err) {
    console.error("site-data-get error:", err.message);
    return jsonResponse(500, { error: "Failed to query ImageKit files." });
  }
};
