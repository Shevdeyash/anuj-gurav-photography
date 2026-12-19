/**
 * POST /api/booking-submit
 * Public booking enquiry endpoint (Option B).
 * Validates inputs server-side, enforces honeypot + rate limiting,
 * and persists enquiries into Supabase PostgreSQL.
 */
const {
  getClientIpHash,
  isAllowedOrigin,
  jsonResponse,
  parseJsonBody,
  sanitizeText,
} = require("./_lib/auth");
const { isSupabaseConfigured, supabaseRequest } = require("./_lib/supabase");
const { checkMemoryRateLimit } = require("./_lib/rateLimit");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validatePayload(body) {
  const errors = {};
  const name = sanitizeText(body.name, 120);
  const email = sanitizeText(body.email, 180).toLowerCase();
  const phone = sanitizeText(body.phone, 40);
  const service = sanitizeText(body.service || body.shootType, 120);
  const eventDate = sanitizeText(body.eventDate || body.preferredDate, 20);
  const location = sanitizeText(body.location, 180);
  const message = sanitizeText(body.message, 2500);

  if (name.length < 2) {
    errors.name = "Please enter your full name (at least 2 characters).";
  }
  if (!EMAIL_RE.test(email)) {
    errors.email = "Please enter a valid email address.";
  }
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) {
    errors.phone = "Please enter a valid phone or WhatsApp number (7-15 digits).";
  }
  if (service.length < 2) {
    errors.service = "Please select a photography or videography service.";
  }
  if (!DATE_RE.test(eventDate)) {
    errors.eventDate = "Please select a valid event or project date.";
  } else {
    const parsed = new Date(`${eventDate}T00:00:00Z`);
    const todayUtc = new Date().toISOString().slice(0, 10);
    if (Number.isNaN(parsed.getTime())) {
      errors.eventDate = "Please select a valid date.";
    } else if (eventDate < todayUtc) {
      errors.eventDate = "Event date cannot be in the past.";
    }
  }
  if (location.length < 2) {
    errors.location = "Please enter the event or shoot location.";
  }
  if (message.length < 10) {
    errors.message = "Please share a brief note (at least 10 characters).";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { name, email, phone, service, eventDate, location, message },
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "POST" });
  }

  if (!isAllowedOrigin(event)) {
    return jsonResponse(403, { error: "Forbidden origin." });
  }

  const body = parseJsonBody(event);
  if (body === null) {
    return jsonResponse(400, { error: "Invalid request payload." });
  }

  // Honeypot spam trap: bots often fill hidden fields like "website"
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return jsonResponse(400, { error: "Submission rejected." });
  }

  const ipHash = getClientIpHash(event);
  const memLimit = checkMemoryRateLimit(`booking:${ipHash}`, 5, 60 * 60 * 1000);
  if (!memLimit.allowed) {
    return jsonResponse(
      429,
      { error: "Too many booking requests from this network. Please try again later." },
      { "Retry-After": String(memLimit.retryAfterSec) }
    );
  }

  const validation = validatePayload(body);
  if (!validation.valid) {
    return jsonResponse(400, {
      error: "Please check the highlighted fields.",
      fields: validation.errors,
    });
  }

  if (!isSupabaseConfigured()) {
    return jsonResponse(503, {
      error:
        "Booking database is not configured yet. Please reach out directly via WhatsApp or email while the studio completes setup.",
      notConfigured: true,
    });
  }

  try {
    // Persistent rate-limit check across serverless cold starts (max 5/hour/IP)
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recent = await supabaseRequest(
      `enquiries?select=id&client_ip_hash=eq.${encodeURIComponent(ipHash)}&created_at=gte.${encodeURIComponent(oneHourAgo)}`,
      { method: "GET" }
    );
    if (Array.isArray(recent) && recent.length >= 5) {
      return jsonResponse(
        429,
        { error: "Hourly submission limit reached. Please contact us via WhatsApp or email." },
        { "Retry-After": "1800" }
      );
    }

    const { name, email, phone, service, eventDate, location, message } = validation.data;
    const inserted = await supabaseRequest("enquiries", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        name,
        email,
        phone,
        service,
        event_date: eventDate,
        location,
        message,
        status: "new",
        client_ip_hash: ipHash,
      },
    });

    const record = Array.isArray(inserted) ? inserted[0] : inserted;
    if (!record || !record.id) {
      throw new Error("Database did not confirm enquiry storage.");
    }

    return jsonResponse(201, {
      success: true,
      enquiryId: record.id,
      createdAt: record.created_at,
      message: "Your booking enquiry has been received. Anuj will respond within 24 hours.",
    });
  } catch (err) {
    console.error("Booking submission error:", err.message);
    return jsonResponse(500, {
      error: "Unable to save your booking enquiry right now. Please try again or contact us directly.",
    });
  }
};
