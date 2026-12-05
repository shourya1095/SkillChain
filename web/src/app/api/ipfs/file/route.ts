import { NextResponse } from "next/server";
import { maxUploadBytes, pinFile, uploadsConfigured } from "@/lib/pinata";
import { rateLimited } from "@/lib/rateLimit";

export const runtime = "nodejs";

/** Uploads one file (deliverable, avatar, project image) to IPFS through Pinata. */
export async function POST(req: Request) {
  if (!uploadsConfigured()) return NextResponse.json({ error: "File uploads to IPFS aren't set up on this site yet (it needs a Pinata key). Paste a link instead.", code: "NO_PINATA" }, { status: 503 });
  if (rateLimited(req)) return NextResponse.json({ error: "Too many uploads, try again in a minute" }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "No file" }, { status: 400 });
  if (file.size === 0 || file.size > maxUploadBytes)
    return NextResponse.json({ error: `File must be between 1 byte and ${maxUploadBytes / 1024 / 1024} MB` }, { status: 413 });
  const name = (file as File).name?.slice(0, 120) || "upload";
  try {
    const uri = await pinFile(file, name, { app: "skillchain" });
    return NextResponse.json({ uri });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
