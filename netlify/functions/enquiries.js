/**
 * Admin-only Booking Enquiries API (/api/enquiries)
 * Supports GET (list + filters), PATCH (status/notes update), DELETE.
 */
const {
  verifySession,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
  sanitizeText,
} = require("./_lib/auth");
const { isSupabaseConfigured, supabaseRequest } = require("./_lib/supabase");

const VALID_STATUSES = ["new", "contacted", "confirmed", "completed", "rejected"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

exports.handler = async (event) => {
  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }

  const session = verifySession(event);
  if (!session) {
    return jsonResponse(401, { error: "Unauthorized. Please sign in to the admin console." });
  }

  if (!isSupabaseConfigured()) {
    return jsonResponse(503, {
      error: "Supabase is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Netlify environment variables.",
      notConfigured: true,
    });
  }

  try {
    if (event.httpMethod === "GET") {
      const qs = event.queryStringParameters || {};
      const filters = ["select=id,name,email,phone,service,event_date,location,message,status,admin_notes,created_at,updated_at", "order=created_at.desc", "limit=250"];

      if (qs.status && VALID_STATUSES.includes(qs.status.toLowerCase())) {
        filters.push(`status=eq.${encodeURIComponent(qs.status.toLowerCase())}`);
      }
      if (qs.dateFrom && DATE_RE.test(qs.dateFrom)) {
        filters.push(`event_date=gte.${encodeURIComponent(qs.dateFrom)}`);
      }
      if (qs.dateTo && DATE_RE.test(qs.dateTo)) {
        filters.push(`event_date=lte.${encodeURIComponent(qs.dateTo)}`);
      }

      const rows = await supabaseRequest(`enquiries?${filters.join("&")}`, { method: "GET" });
      let items = Array.isArray(rows) ? rows : [];

      const search = sanitizeText(qs.search || "", 100).toLowerCase();
      if (search) {
        items = items.filter((row) =>
          [row.name, row.email, row.phone, row.service, row.location, row.message]
            .filter(Boolean)
            .some((val) => String(val).toLowerCase().includes(search))
        );
      }

      return jsonResponse(200, { items });
    }

    if (event.httpMethod === "PATCH") {
      const body = parseJsonBody(event);
      if (body === null) return jsonResponse(400, { error: "Invalid JSON payload." });

      const id = sanitizeText(body.id, 64);
      if (!UUID_RE.test(id)) {
        return jsonResponse(400, { error: "Invalid enquiry ID." });
      }

      const update = {};
      if (body.status !== undefined) {
        const status = String(body.status).toLowerCase().trim();
        if (!VALID_STATUSES.includes(status)) {
          return jsonResponse(400, { error: "Invalid status value." });
        }
        update.status = status;
      }
      if (body.adminNotes !== undefined) {
        update.admin_notes = sanitizeText(body.adminNotes, 1500);
      }

      if (Object.keys(update).length === 0) {
        return jsonResponse(400, { error: "Nothing to update." });
      }

      const updated = await supabaseRequest(`enquiries?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: update,
      });

      const record = Array.isArray(updated) ? updated[0] : updated;
      if (!record) {
        return jsonResponse(404, { error: "Enquiry not found." });
      }
      return jsonResponse(200, { item: record });
    }

    if (event.httpMethod === "DELETE") {
      const qs = event.queryStringParameters || {};
      const body = parseJsonBody(event) || {};
      const id = sanitizeText(qs.id || body.id, 64);
      if (!UUID_RE.test(id)) {
        return jsonResponse(400, { error: "Invalid enquiry ID." });
      }

      await supabaseRequest(`enquiries?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      return jsonResponse(200, { deleted: true, id });
    }

    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "GET, PATCH, DELETE" });
  } catch (err) {
    console.error("Enquiries API error:", err.message);
    return jsonResponse(500, { error: err.message || "Enquiries operation failed." });
  }
};
