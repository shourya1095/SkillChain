"use client";
import { useState } from "react";
import { useConfig } from "wagmi";
import { getAccount, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useQueryClient } from "@tanstack/react-query";
import { errMsg } from "./format";
import { preflight, WALLET_HINT, withSlowHint } from "./preflight";
import { useToast } from "./toast";

type WriteArgs = Parameters<typeof writeContract>[1];
export type TxStatus = { kind: "info" | "ok" | "error"; text: string } | null;

/** Block explorer link for a transaction on the wallet's current chain, if the chain has one. */
export function txUrl(config: ReturnType<typeof useConfig>, hash: string) {
  const base = getAccount(config).chain?.blockExplorers?.default.url;
  return base ? `${base}/tx/${hash}` : undefined;
}

/**
 * Sends one or more transactions in order, waits for each to be mined, then refreshes all
 * on-chain reads. Progress shows both inline (`status`) and as a toast with an explorer link.
 */
export function useTx() {
  const config = useConfig();
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<TxStatus>(null);

  async function run(steps: { label: string; args: WriteArgs | (() => Promise<WriteArgs>) }[], done = "Done") {
    setBusy(true);
    const tid = toast.show({ kind: "info", title: steps[0]?.label || "Transaction", body: "Checking your wallet…" });
    const say = (kind: "info" | "ok" | "error", title: string, body?: string, href?: string) => {
      setStatus({ kind, text: body ? `${title}: ${body}` : title });
      toast.show({ kind, title, body, href, hrefLabel: "View on explorer" }, tid);
    };
    try {
      const { address } = getAccount(config);
      if (!address) throw new Error("Connect your wallet first.");
      await preflight(config, address);
      for (const [i, step] of steps.entries()) {
        const label = steps.length > 1 ? `${step.label} (${i + 1}/${steps.length})` : step.label;
        say("info", label, "Confirm in your wallet…");
        const args = typeof step.args === "function" ? await step.args() : step.args;
        const hash = await withSlowHint(writeContract(config, args), () => say("info", label, `Still waiting for your wallet. ${WALLET_HINT}`));
        say("info", label, "Waiting for the transaction to be confirmed…", txUrl(config, hash));
        const receipt = await waitForTransactionReceipt(config, { hash });
        if (receipt.status !== "success") throw new Error(`${step.label} failed on-chain`);
      }
      say("ok", done);
      await qc.invalidateQueries();
      return true;
    } catch (e) {
      const msg = errMsg(e);
      say("error", /reject|denied/i.test(msg) ? "Cancelled in your wallet" : "Transaction failed", /reject|denied/i.test(msg) ? undefined : msg);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { run, busy, status, setStatus };
}
