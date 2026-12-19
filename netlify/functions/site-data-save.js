/**
 * POST /api/site-data-save
 * Admin-only endpoint that saves site-data.json to /config/site-data.json on ImageKit
 * using useUniqueFileName: false and overwriteFile: true.
 */
const {
  authorizeAdmin,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
  getImageKitConfig,
  getImageKitBasicAuthHeader,
} = require("./_lib/auth");

const VALID_CATEGORIES = new Set(["motion", "nature", "product", "urban", "instagram"]);

function validateSiteData(data) {
  if (!data || typeof data !== "object") return "siteData object is required.";
  if (!data.hero || typeof data.hero !== "object") return "siteData.hero is required.";
  if (!data.about || typeof data.about !== "object") return "siteData.about is required.";
  if (!data.contact || typeof data.contact !== "object") return "siteData.contact is required.";
  if (!Array.isArray(data.gallery)) return "siteData.gallery must be an array.";

  for (let i = 0; i < data.gallery.length; i++) {
    const item = data.gallery[i];
    if (!item || typeof item !== "object") {
      return `Invalid gallery item at index ${i}.`;
    }
    if (!VALID_CATEGORIES.has(item.category)) {
      return `Invalid category at gallery index ${i}.`;
    }
  }
  return null;
}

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

  const siteData = body.siteData && typeof body.siteData === "object" ? body.siteData : body;
  const validationError = validateSiteData(siteData);
  if (validationError) {
    return jsonResponse(400, { error: validationError });
  }

  const payloadObj = {
    ...siteData,
    version: Number(siteData.version) || 2,
    updatedAt: new Date().toISOString(),
  };

  try {
    const jsonString = JSON.stringify(payloadObj, null, 2);
    const formData = new FormData();
    formData.append("file", Buffer.from(jsonString, "utf8").toString("base64"));
    formData.append("fileName", "site-data.json");
    formData.append("folder", "/config");
    formData.append("useUniqueFileName", "false");
    formData.append("overwriteFile", "true");

    const uploadRes = await fetch("https://upload.imagekit.io/api/v1/files/upload", {
      method: "POST",
      headers: {
        Authorization: getImageKitBasicAuthHeader(privateKey),
      },
      body: formData,
    });

    const uploadData = await uploadRes.json().catch(() => ({}));
    if (!uploadRes.ok) {
      return jsonResponse(uploadRes.status, {
        error: uploadData.message || `ImageKit config save failed (HTTP ${uploadRes.status}).`,
      });
    }

    return jsonResponse(200, {
      saved: true,
      fileId: uploadData.fileId || "",
      url: uploadData.url || "",
      updatedAt: payloadObj.updatedAt,
    });
  } catch (err) {
    console.error("site-data-save error:", err.message);
    return jsonResponse(500, { error: "Failed to save site-data.json to ImageKit." });
  }
};
