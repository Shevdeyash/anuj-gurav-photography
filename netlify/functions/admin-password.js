/**
 * POST /api/admin-password
 * Authenticated admin endpoint to change the studio password persistently.
 * Verifies the current password, enforces minimum strength, and stores a
 * salted scrypt hash in Netlify Blobs so the new password persists across
 * function invocations and redeployments.
 */
const {
  verifySession,
  verifyAdminPassword,
  saveStoredPassword,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
} = require("./_lib/auth");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "POST" });
  }

  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }

  const session = verifySession(event);
  if (!session) {
    return jsonResponse(401, { error: "Unauthorized. Please sign in again." });
  }

  const body = parseJsonBody(event);
  if (body === null) {
    return jsonResponse(400, { error: "Invalid JSON payload." });
  }

  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";

  if (!currentPassword || !newPassword || !confirmPassword) {
    return jsonResponse(400, { error: "All password fields are required." });
  }

  if (newPassword.length < 8 || newPassword.length > 128) {
    return jsonResponse(400, {
      error: "New password must be between 8 and 128 characters.",
    });
  }

  if (newPassword !== confirmPassword) {
    return jsonResponse(400, { error: "New password and confirmation do not match." });
  }

  if (newPassword === currentPassword) {
    return jsonResponse(400, {
      error: "New password must be different from the current password.",
    });
  }

  const currentValid = await verifyAdminPassword(currentPassword);
  if (!currentValid) {
    return jsonResponse(401, { error: "Current password is incorrect." });
  }

  try {
    await saveStoredPassword(newPassword);
    return jsonResponse(200, {
      success: true,
      message: "Admin password updated. Use your new password on future sign-ins.",
    });
  } catch (err) {
    console.error("Password update error:", err.message);
    return jsonResponse(500, {
      error: err.message || "Unable to save the new password right now.",
    });
  }
};
