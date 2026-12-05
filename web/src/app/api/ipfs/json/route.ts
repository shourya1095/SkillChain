import { NextResponse } from "next/server";
import { maxUploadBytes, pinFile, uploadsConfigured } from "@/lib/pinata";
import { rateLimited } from "@/lib/rateLimit";

export const runtime = "nodejs";

/** Pins a JSON document (portfolio, job description) to IPFS through Pinata. */
export async function POST(req: Request) {
  if (!uploadsConfigured()) return NextResponse.json({ error: "File uploads to IPFS aren't set up on this site yet (it needs a Pinata key). Paste a link instead.", code: "NO_PINATA" }, { status: 503 });
  if (rateLimited(req)) return NextResponse.json({ error: "Too many uploads, try again in a minute" }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { name?: string; data?: unknown } | null;
  if (!body || body.data === undefined) return NextResponse.json({ error: "Missing data" }, { status: 400 });
  const text = JSON.stringify(body.data);
  if (text.length > Math.min(maxUploadBytes, 512 * 1024)) return NextResponse.json({ error: "JSON too large" }, { status: 413 });
  const name = `${(body.name || "document").replace(/[^\w.-]/g, "_").slice(0, 80)}.json`;
  try {
    const uri = await pinFile(new Blob([text], { type: "application/json" }), name, { app: "skillchain" });
    return NextResponse.json({ uri });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}

export async function GET() {
  return NextResponse.json({ configured: uploadsConfigured() });
}
