/**
 * Gallery Catalog API (/api/gallery)
 * - GET (public): Reads persistent Supabase gallery_items if populated, otherwise returns null so frontend uses data/gallery.json
 * - POST / PATCH / DELETE (admin-only): Persists gallery additions, caption edits, and removals in Supabase.
 */
const {
  verifySession,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
  sanitizeText,
} = require("./_lib/auth");
const { isSupabaseConfigured, supabaseRequest } = require("./_lib/supabase");

const VALID_CATEGORIES = ["motion", "nature", "product", "urban", "instagram"];

function mapRow(row) {
  return {
    id: row.id,
    category: row.category,
    filename: row.filename,
    localPath: row.local_path || "",
    ikPath: row.ik_path,
    ikFileId: row.ik_file_id || "",
    url: row.url || "",
    caption: row.caption || "",
  };
}

exports.handler = async (event) => {
  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }

  if (event.httpMethod === "GET") {
    if (!isSupabaseConfigured()) {
      return jsonResponse(200, { source: "static", items: null });
    }
    try {
      const rows = await supabaseRequest(
        "gallery_items?select=id,category,filename,local_path,ik_path,ik_file_id,url,caption,sort_order&order=sort_order.asc,created_at.desc",
        { method: "GET" }
      );
      if (Array.isArray(rows) && rows.length > 0) {
        return jsonResponse(200, { source: "supabase", items: rows.map(mapRow) });
      }
      return jsonResponse(200, { source: "static", items: null });
    } catch {
      return jsonResponse(200, { source: "static", items: null });
    }
  }

  const session = verifySession(event);
  if (!session) {
    return jsonResponse(401, { error: "Unauthorized." });
  }

  if (!isSupabaseConfigured()) {
    return jsonResponse(503, {
      error: "Supabase is not configured. Export gallery.json manually or configure Supabase.",
      notConfigured: true,
    });
  }

  try {
    if (event.httpMethod === "POST") {
      const body = parseJsonBody(event);
      if (body === null) return jsonResponse(400, { error: "Invalid JSON payload." });

      // Bulk seed support (when syncing static gallery.json into Supabase)
      if (Array.isArray(body.items)) {
        const rows = body.items
          .filter((item) => item && VALID_CATEGORIES.includes(item.category) && item.id && item.ikPath)
          .map((item, idx) => ({
            id: sanitizeText(item.id, 80),
            category: item.category,
            filename: sanitizeText(item.filename, 160),
            local_path: sanitizeText(item.localPath || "", 260),
            ik_path: sanitizeText(item.ikPath, 260),
            ik_file_id: sanitizeText(item.ikFileId || "", 120),
            url: sanitizeText(item.url || "", 500),
            caption: sanitizeText(item.caption || "", 240),
            sort_order: idx,
          }));
        if (!rows.length) {
          return jsonResponse(400, { error: "No valid gallery items provided." });
        }
        await supabaseRequest("gallery_items?on_conflict=id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: rows,
        });
        return jsonResponse(201, { synced: rows.length });
      }

      const category = sanitizeText(body.category, 32).toLowerCase();
      const id = sanitizeText(body.id || `${category}-${Date.now()}`, 80);
      const filename = sanitizeText(body.filename, 160);
      const ikPath = sanitizeText(body.ikPath, 260);
      const caption = sanitizeText(body.caption, 240);

      if (!VALID_CATEGORIES.includes(category) || !filename || !ikPath) {
        return jsonResponse(400, { error: "Missing required gallery item fields." });
      }

      const inserted = await supabaseRequest("gallery_items", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: {
          id,
          category,
          filename,
          local_path: sanitizeText(body.localPath || "", 260),
          ik_path: ikPath,
          ik_file_id: sanitizeText(body.ikFileId || "", 120),
          url: sanitizeText(body.url || "", 500),
          caption,
          sort_order: 0,
        },
      });
      const record = Array.isArray(inserted) ? inserted[0] : inserted;
      return jsonResponse(201, { item: mapRow(record) });
    }

    if (event.httpMethod === "PATCH") {
      const body = parseJsonBody(event);
      if (body === null) return jsonResponse(400, { error: "Invalid JSON payload." });
      const id = sanitizeText(body.id, 80);
      if (!id) return jsonResponse(400, { error: "Item ID is required." });

      const update = {};
      if (body.caption !== undefined) update.caption = sanitizeText(body.caption, 240);
      if (body.category !== undefined && VALID_CATEGORIES.includes(body.category)) {
        update.category = body.category;
      }

      const updated = await supabaseRequest(`gallery_items?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: update,
      });
      const record = Array.isArray(updated) ? updated[0] : updated;
      return jsonResponse(200, { item: record ? mapRow(record) : null });
    }

    if (event.httpMethod === "DELETE") {
      const qs = event.queryStringParameters || {};
      const body = parseJsonBody(event) || {};
      const id = sanitizeText(qs.id || body.id, 80);
      if (!id) return jsonResponse(400, { error: "Item ID is required." });

      await supabaseRequest(`gallery_items?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      return jsonResponse(200, { deleted: true, id });
    }

    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "GET, POST, PATCH, DELETE" });
  } catch (err) {
    console.error("Gallery API error:", err.message);
    return jsonResponse(500, { error: err.message || "Gallery operation failed." });
  }
};
