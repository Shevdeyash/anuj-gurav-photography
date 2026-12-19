/**
 * Lightweight sliding-window in-memory rate limiter.
 * Paired with Supabase IP-window query on booking submissions for cross-cold-start protection.
 */

const buckets = new Map();

function checkMemoryRateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const list = (buckets.get(key) || []).filter((ts) => ts > cutoff);

  if (list.length >= maxRequests) {
    buckets.set(key, list);
    const retryAfterSec = Math.ceil((list[0] + windowMs - now) / 1000);
    return { allowed: false, retryAfterSec: Math.max(1, retryAfterSec) };
  }

  list.push(now);
  buckets.set(key, list);

  // Periodic cleanup to keep memory tiny
  if (buckets.size > 2000) {
    for (const [k, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) buckets.delete(k);
      else buckets.set(k, fresh);
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

module.exports = { checkMemoryRateLimit };
