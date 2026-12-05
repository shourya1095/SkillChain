"use client";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, useChains, useSwitchChain } from "wagmi";
import { getDeployment, useDeployment } from "@/lib/contracts";
import { FAUCET_URL } from "@/lib/preflight";
import { FaucetButton, useBalances } from "./ui";

/** Four things a new tester needs before anything works. Hides itself once they're all done. */
export function GettingStarted({ always = false }: { always?: boolean }) {
  const { isConnected } = useAccount();
  const { deployment } = useDeployment();
  const { noGas, usdc, gas, gasSymbol } = useBalances();
  const chains = useChains();
  const { switchChain, isPending } = useSwitchChain();
  const target = chains.find((c) => getDeployment(c.id));

  const steps = [
    { done: isConnected, label: "Connect your wallet", detail: "MetaMask, Coinbase Wallet or any browser wallet.", action: !isConnected && <ConnectButton label="Connect" /> },
    {
      done: isConnected && !!deployment,
      label: `Switch to ${target?.name || "Polygon Amoy"}`,
      detail:
        target?.id === 80002
          ? "MetaMask adds the network if it's missing. If it can't connect, set its RPC URL to https://polygon-amoy-bor-rpc.publicnode.com."
          : "Your wallet will ask to add the network if it's missing.",
      action: isConnected && !deployment && target && (
        <button className="small" disabled={isPending} onClick={() => switchChain({ chainId: target.id })}>
          {isPending ? "Confirm in wallet…" : "Switch network"}
        </button>
      ),
    },
    {
      done: isConnected && !!deployment && gas !== undefined && !noGas,
      label: `Get test ${gasSymbol} for gas`,
      detail: "Free from the Polygon faucet. Every transaction costs a tiny amount.",
      action: isConnected && !!deployment && noGas && (
        <a className="btn small" href={FAUCET_URL} target="_blank" rel="noreferrer">
          Open faucet
        </a>
      ),
    },
    {
      done: isConnected && !!deployment && usdc !== undefined && usdc > 0n,
      label: "Get test USDC",
      detail: "Jobs are paid in USDC. On the testnet you can mint it for free.",
      action: isConnected && !!deployment && !noGas && usdc === 0n && <FaucetButton label="Get 1,000 USDC" className="small" />,
    },
  ];
  const allDone = steps.every((s) => s.done);
  if (allDone && !always) return null;

  return (
    <section className="panel" style={{ marginBottom: 32 }}>
      <div className="panel-head">
        <h2>{allDone ? "You're set up" : "Set up your wallet"}</h2>
        <span className="faint">
          {steps.filter((s) => s.done).length} of {steps.length} done
        </span>
      </div>
      <div className="checklist">
        {steps.map((s) => (
          <div key={s.label} className={`check ${s.done ? "done" : ""}`}>
            <span className="tick">{s.done ? "✓" : ""}</span>
            <div>
              <div className="label" style={{ fontWeight: 600 }}>
                {s.label}
              </div>
              {!s.done && <div className="faint">{s.detail}</div>}
            </div>
            <div>{!s.done && s.action}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
