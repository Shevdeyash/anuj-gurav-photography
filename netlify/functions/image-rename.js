/**
 * POST /api/image-rename
 * Admin-only endpoint that renames an ImageKit file and purges CDN cache.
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

  const { privateKey, urlEndpoint } = getImageKitConfig();
  if (!privateKey) {
    return jsonResponse(503, { error: "IMAGEKIT_PRIVATE_KEY is not configured." });
  }

  const body = parseJsonBody(event);
  if (body === null) {
    return jsonResponse(400, { error: "Invalid JSON payload." });
  }

  const newFileName = sanitizeText(body.newFileName || body.newName, 160).replace(/[/\\]/g, "");
  if (!newFileName || !/^[a-zA-Z0-9._-]+$/.test(newFileName)) {
    return jsonResponse(400, {
      error: "Please provide a valid filename (letters, numbers, dots, hyphens, underscores).",
    });
  }

  const resolvedFileId = await resolveImageKitFileId(
    privateKey,
    body.fileId,
    body.ikPath
  );

  if (!resolvedFileId) {
    return jsonResponse(400, {
      error: "A valid ImageKit fileId (or resolvable ikPath) is required to rename.",
    });
  }

  const authHeader = getImageKitBasicAuthHeader(privateKey);

  try {
    // 1. Fetch current details to determine full source filePath
    const detailRes = await fetch(
      `https://api.imagekit.io/v1/files/${encodeURIComponent(resolvedFileId)}/details`,
      {
        method: "GET",
        headers: { Authorization: authHeader, Accept: "application/json" },
      }
    );

    if (!detailRes.ok) {
      const detailErr = await detailRes.json().catch(() => ({}));
      return jsonResponse(detailRes.status, {
        error: detailErr.message || "Could not look up ImageKit file details.",
      });
    }

    const details = await detailRes.json();
    const currentFilePath = details.filePath;
    if (!currentFilePath) {
      return jsonResponse(500, { error: "ImageKit did not return filePath." });
    }

    // 2. Rename file with purgeCache: true
    const renameRes = await fetch("https://api.imagekit.io/v1/files/rename", {
      method: "PUT",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        filePath: currentFilePath,
        newFileName,
        purgeCache: true,
      }),
    });

    const renameData = await renameRes.json().catch(() => ({}));
    if (!renameRes.ok) {
      return jsonResponse(renameRes.status, {
        error: renameData.message || `ImageKit rename failed (HTTP ${renameRes.status}).`,
      });
    }

    // 3. Fetch updated details for the new filePath & URL
    const updatedRes = await fetch(
      `https://api.imagekit.io/v1/files/${encodeURIComponent(resolvedFileId)}/details`,
      {
        method: "GET",
        headers: { Authorization: authHeader, Accept: "application/json" },
      }
    );

    let updatedName = newFileName;
    let updatedPath = currentFilePath.replace(/[^/]+$/, newFileName);
    let updatedUrl = urlEndpoint ? `${urlEndpoint}${updatedPath}` : "";

    if (updatedRes.ok) {
      const updated = await updatedRes.json().catch(() => ({}));
      if (updated.name) updatedName = updated.name;
      if (updated.filePath) updatedPath = updated.filePath;
      if (updated.url) updatedUrl = updated.url;
    }

    return jsonResponse(200, {
      renamed: true,
      fileId: resolvedFileId,
      name: updatedName,
      filePath: updatedPath,
      ikPath: updatedPath.replace(/^\/?portfolio\//, ""),
      url: updatedUrl,
      purgeRequestId: renameData.purgeRequestId || null,
    });
  } catch (err) {
    console.error("ImageKit rename error:", err.message);
    return jsonResponse(500, { error: "Failed to reach ImageKit rename API." });
  }
};
