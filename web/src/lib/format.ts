import { formatUnits, parseUnits, type Address } from "viem";
import { USDC_DECIMALS } from "./contracts";

export const fmtUsdc = (v: bigint | undefined) =>
  v === undefined ? "–" : Number(formatUnits(v, USDC_DECIMALS)).toLocaleString(undefined, { maximumFractionDigits: 2 });
export const toUsdc = (s: string) => parseUnits(s || "0", USDC_DECIMALS);
export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const fmtTime = (t: bigint | number | undefined) =>
  !t ? "–" : new Date(Number(t) * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const sameAddr = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export type { Address };

/** Turns a contract revert into a short readable message. */
export function errMsg(e: unknown): string {
  const any = e as { shortMessage?: string; message?: string };
  return any?.shortMessage || any?.message?.split("\n")[0] || String(e);
}
