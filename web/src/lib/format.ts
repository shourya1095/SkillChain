import { formatUnits, parseUnits, type Address } from "viem";
import { USDC_DECIMALS } from "./contracts";

export const fmtUsdc = (v: bigint | undefined) =>
  v === undefined ? "–" : Number(formatUnits(v, USDC_DECIMALS)).toLocaleString(undefined, { maximumFractionDigits: 2 });
export const toUsdc = (s: string) => parseUnits(s || "0", USDC_DECIMALS);
export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const fmtTime = (t: bigint | number | undefined) =>
  !t ? "–" : new Date(Number(t) * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const fmtDate = (t: bigint | number | undefined) => (!t ? "–" : new Date(Number(t) * 1000).toLocaleDateString(undefined, { dateStyle: "medium" }));
/** A length of time in its largest whole unit, such as "2 days" or "15 minutes". */
export const fmtSpan = (s: bigint | number | undefined) => {
  if (s === undefined) return "–";
  const n = Number(s);
  const [size, unit] = n % 86400 === 0 ? [86400, "day"] : n % 3600 === 0 ? [3600, "hour"] : [60, "minute"];
  const v = Math.round(n / (size as number));
  return `${v} ${unit}${v === 1 ? "" : "s"}`;
};
export const sameAddr = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export type { Address };

/** Turns a contract revert into a short readable message. */
export function errMsg(e: unknown): string {
  const any = e as { shortMessage?: string; message?: string };
  return any?.shortMessage || any?.message?.split("\n")[0] || String(e);
}

export const LINK_LABELS: Record<string, string> = { website: "Website", github: "GitHub", linkedin: "LinkedIn" };
