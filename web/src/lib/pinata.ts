import "server-only";
import { createHash } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";

const PINATA_UPLOAD_URL = "https://uploads.pinata.cloud/v3/files";

export const maxUploadBytes = Number(process.env.MAX_UPLOAD_MB || 10) * 1024 * 1024;

/**
 * Without a Pinata key, development builds keep uploads in web/.local-ipfs/ and serve them from
 * /api/ipfs/local/<hash>, so the app works end to end on a laptop. Production always needs Pinata.
 */
export const localStoreEnabled = !process.env.PINATA_JWT && (process.env.NODE_ENV !== "production" || process.env.ALLOW_LOCAL_IPFS === "1");
export const LOCAL_DIR = path.join(process.cwd(), ".local-ipfs");

export function uploadsConfigured() {
  return !!process.env.PINATA_JWT || localStoreEnabled;
}

/** Stores one file on IPFS through Pinata (public network) and returns its URI (ipfs://CID). */
export async function pinFile(file: Blob, name: string, keyvalues: Record<string, string> = {}): Promise<string> {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) {
    if (!localStoreEnabled) throw new Error("PINATA_JWT is not set on the server");
    const buf = Buffer.from(await file.arrayBuffer());
    const hash = createHash("sha256").update(buf).digest("hex");
    await mkdir(LOCAL_DIR, { recursive: true });
    await writeFile(path.join(LOCAL_DIR, hash), buf);
    await writeFile(path.join(LOCAL_DIR, `${hash}.type`), file.type || "application/octet-stream");
    return `local:${hash}`;
  }
  const form = new FormData();
  form.append("file", file, name);
  form.append("network", "public");
  form.append("name", name);
  if (Object.keys(keyvalues).length) form.append("keyvalues", JSON.stringify(keyvalues));
  const res = await fetch(PINATA_UPLOAD_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Pinata upload failed (${res.status}): ${await res.text()}`);
  const json = (await res.json()) as { data?: { cid?: string } };
  if (!json.data?.cid) throw new Error("Pinata response had no CID");
  return `ipfs://${json.data.cid}`;
}
