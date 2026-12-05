"use client";
import { useState } from "react";
import { useConfig } from "wagmi";
import { getAccount, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useQueryClient } from "@tanstack/react-query";
import { errMsg } from "./format";
import { preflight, WALLET_HINT, withSlowHint } from "./preflight";

type WriteArgs = Parameters<typeof writeContract>[1];

/**
 * Sends one or more transactions in order, waits for each to be mined, then refreshes all
 * on-chain reads. `status` is a human-readable line for the UI.
 */
export function useTx() {
  const config = useConfig();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "info" | "ok" | "error"; text: string } | null>(null);

  async function run(steps: { label: string; args: WriteArgs | (() => Promise<WriteArgs>) }[], done = "Done") {
    setBusy(true);
    try {
      const { address } = getAccount(config);
      if (!address) throw new Error("Connect your wallet first.");
      await preflight(config, address);
      for (const step of steps) {
        setStatus({ kind: "info", text: `${step.label}: confirm in your wallet…` });
        const args = typeof step.args === "function" ? await step.args() : step.args;
        const hash = await withSlowHint(writeContract(config, args), () =>
          setStatus({ kind: "info", text: `${step.label}: still waiting for your wallet. ${WALLET_HINT}` })
        );
        setStatus({ kind: "info", text: `${step.label}: waiting for the transaction…` });
        const receipt = await waitForTransactionReceipt(config, { hash });
        if (receipt.status !== "success") throw new Error(`${step.label} reverted`);
      }
      setStatus({ kind: "ok", text: done });
      await qc.invalidateQueries();
      return true;
    } catch (e) {
      setStatus({ kind: "error", text: errMsg(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { run, busy, status, setStatus };
}
