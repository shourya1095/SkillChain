import "server-only";

// Simple per-IP limiter for the upload routes. In-memory, so it resets on redeploy and isn't shared
// between serverless instances; put a real limiter (e.g. Upstash) in front for production traffic.
const hits = new Map<string, number[]>();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = Number(process.env.UPLOADS_PER_MINUTE || 20);

export function rateLimited(req: Request): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > MAX_PER_WINDOW;
}
