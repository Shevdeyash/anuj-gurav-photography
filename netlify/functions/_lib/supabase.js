/**
 * Minimal zero-dependency Supabase PostgREST client (server-side only).
 * Uses SUPABASE_SERVICE_ROLE_KEY strictly inside Netlify Functions.
 */

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return { url, serviceKey };
}

function isSupabaseConfigured() {
  const { url, serviceKey } = getSupabaseConfig();
  return Boolean(url && serviceKey && /^https:\/\//i.test(url));
}

async function supabaseRequest(path, options = {}) {
  const { url, serviceKey } = getSupabaseConfig();
  if (!isSupabaseConfigured()) {
    const err = new Error("Supabase backend is not configured.");
    err.code = "NOT_CONFIGURED";
    throw err;
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  const response = await fetch(`${url}/rest/v1/${path.replace(/^\/+/, "")}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const message =
      (data && typeof data === "object" && (data.message || data.hint || data.details)) ||
      `Supabase HTTP ${response.status}`;
    const err = new Error(message);
    err.status = response.status;
    err.code = data && typeof data === "object" ? data.code : undefined;
    throw err;
  }

  return data;
}

module.exports = {
  isSupabaseConfigured,
  supabaseRequest,
};
