const gateway = process.env.NEXT_PUBLIC_PINATA_GATEWAY;

/** Turns ipfs://CID, a bare CID, a data: URI or an http URL into something a browser can open. */
export function ipfsUrl(uri: string | undefined | null): string {
  if (!uri) return "";
  if (/^(https?:|data:)/.test(uri)) return uri;
  if (uri.startsWith("local:")) return `/api/ipfs/local/${uri.slice(6)}`; // development upload store
  const cid = uri.replace(/^ipfs:\/\//, "");
  return gateway ? `https://${gateway}/ipfs/${cid}` : `https://ipfs.io/ipfs/${cid}`;
}

async function post(path: string, init: RequestInit) {
  const res = await fetch(path, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json.error || `Upload failed (${res.status})`) as Error & { code?: string };
    err.code = json.code;
    throw err;
  }
  return json as { uri: string };
}

/** Uploads a file to IPFS and returns ipfs://CID. */
export async function uploadFile(file: File): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  return (await post("/api/ipfs/file", { method: "POST", body })).uri;
}

/**
 * Pins JSON to IPFS and returns ipfs://CID. If the site has no Pinata key yet, falls back to an inline
 * data: URI so job descriptions and portfolios still work on a test deployment (no images, though).
 */
export async function uploadJson(name: string, data: unknown): Promise<string> {
  try {
    return (
      await post("/api/ipfs/json", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, data }),
      })
    ).uri;
  } catch (e) {
    if ((e as { code?: string }).code === "NO_PINATA") {
      return "data:application/json;base64," + btoa(unescape(encodeURIComponent(JSON.stringify(data))));
    }
    throw e;
  }
}

export async function fetchJson<T>(uri: string | undefined | null): Promise<T | null> {
  if (!uri) return null;
  try {
    const res = await fetch(ipfsUrl(uri));
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export type JobMeta = { title: string; description: string; skills?: string[] };
export type AccountRole = "client" | "freelancer" | "juror";
export type Portfolio = {
  version: 1;
  name: string;
  /** Account type, chosen at sign-up. Portfolios published before accounts existed have none. */
  role?: AccountRole;
  headline?: string;
  bio?: string;
  avatar?: string;
  skills: string[];
  links: { website?: string; github?: string; linkedin?: string };
  projects: { title: string; description?: string; url?: string; image?: string }[];
  updatedAt: string;
};
