import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { LOCAL_DIR, localStoreEnabled } from "@/lib/pinata";

export const runtime = "nodejs";

/** Serves files saved by the development upload store (see lib/pinata.ts). */
export async function GET(_req: Request, { params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  if (!localStoreEnabled || !/^[0-9a-f]{64}$/.test(hash)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = await readFile(path.join(LOCAL_DIR, hash));
    const type = await readFile(path.join(LOCAL_DIR, `${hash}.type`), "utf8").catch(() => "application/octet-stream");
    return new NextResponse(body, { headers: { "content-type": type, "cache-control": "public, max-age=31536000, immutable" } });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
