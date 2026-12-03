import "server-only";

// Small in-memory limiter (per server instance). Enough to slow down password
// guessing and form spam on a single Voroa instance.
const buckets = new Map<string, number[]>();

export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 10_000) buckets.clear();
  return recent.length > max;
}

/** Has `key` already used up `max` hits in the window? (Does not count this call.) */
export function overLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  return (buckets.get(key) ?? []).filter((t) => now - t < windowMs).length >= max;
}

/** Count one hit against `key` (for example a failed password). */
export function recordHit(key: string) {
  const list = buckets.get(key) ?? [];
  list.push(Date.now());
  buckets.set(key, list);
}
