"use client";
import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { usePathname } from "next/navigation";
import { useAccount, useBalance, useChains, useReadContract, useSwitchChain } from "wagmi";
import { abis, getDeployment, useDeployment } from "@/lib/contracts";
import { fmtUsdc, toUsdc } from "@/lib/format";
import { useTx } from "@/lib/useTx";
import { FAUCET_URL } from "@/lib/preflight";
import type { ReactNode } from "react";

export function Nav() {
  const path = usePathname();
  const { address } = useAccount();
  const links = [
    { href: "/jobs", label: "Jobs" },
    { href: "/disputes", label: "Jury" },
    { href: "/credentials", label: "Credentials" },
    { href: address ? `/profile/${address}` : "/profile/edit", label: "Profile" },
  ];
  return (
    <header className="nav">
      <Link href="/" className="brand">
        SkillChain
      </Link>
      <nav>
        {links.map((l) => (
          <Link key={l.label} href={l.href} className={path?.startsWith(l.href.split("/").slice(0, 2).join("/")) ? "active" : ""}>
            {l.label}
          </Link>
        ))}
      </nav>
      <TestUsdc />
      <ConnectButton chainStatus="icon" showBalance={false} accountStatus="address" />
    </header>
  );
}

/** Shows the wallet's USDC balance and, on test deployments, a one-click faucet. */
function TestUsdc() {
  const { address, isConnected } = useAccount();
  const { deployment } = useDeployment();
  const { run, busy, status } = useTx();
  const bal = useReadContract({
    address: deployment?.USDC,
    abi: abis.usdc,
    functionName: "balanceOf",
    args: [address!],
    query: { enabled: !!deployment && !!address },
  });
  const gas = useBalance({ address, query: { enabled: !!address } });
  if (!isConnected || !deployment) return null;
  const noGas = gas.data !== undefined && gas.data.value < 5_000_000_000_000_000n;
  return (
    <div className="row" style={{ gap: 8 }}>
      {noGas && (
        <a className="badge err" href={FAUCET_URL} target="_blank" rel="noreferrer" title="Transactions need a little POL for gas">
          No {gas.data?.symbol} for gas: get some
        </a>
      )}
      <span className="muted" title={status?.text}>
        {fmtUsdc(bal.data)} USDC
      </span>
      {status?.kind === "error" && <span className="badge err" title={status.text}>Faucet failed</span>}
      {deployment.usdcIsMock && (
        <button
          className="secondary small"
          disabled={busy || noGas}
          title="Mint 1,000 free test USDC to your wallet"
          onClick={() => run([{ label: "Get test USDC", args: { address: deployment.USDC, abi: abis.usdc, functionName: "faucet", args: [address!, toUsdc("1000")] } }], "Got 1,000 test USDC.")}
        >
          {busy ? "Minting…" : "+1,000 test USDC"}
        </button>
      )}
    </div>
  );
}

/** Offers to switch the wallet to a chain where SkillChain is deployed (MetaMask adds Amoy if it's missing). */
function SwitchChain({ chainId }: { chainId: number }) {
  const chains = useChains();
  const { switchChain, isPending, error } = useSwitchChain();
  const target = chains.find((c) => getDeployment(c.id));
  return (
    <Notice>
      <div className="stack">
        <span>SkillChain isn&apos;t deployed on the network your wallet is using (chain {chainId}).</span>
        {target && (
          <div>
            <button disabled={isPending} onClick={() => switchChain({ chainId: target.id })}>
              {isPending ? "Check your wallet…" : `Switch to ${target.name}`}
            </button>
          </div>
        )}
        {error && <span className="muted">{error.message.split("\n")[0]}</span>}
      </div>
    </Notice>
  );
}

/**
 * Renders children only when SkillChain is deployed on the current chain. Unless `readOnly` is set,
 * a connected wallet is required too (read-only pages use the default chain when disconnected).
 */
export function RequireDeployment({ children, readOnly = false }: { children: ReactNode; readOnly?: boolean }) {
  const { isConnected } = useAccount();
  const { chainId, deployment } = useDeployment();
  if (!isConnected && !readOnly) return <Notice>Connect a wallet to continue.</Notice>;
  if (!deployment) return <SwitchChain chainId={chainId} />;
  return <>{children}</>;
}

export function Notice({ children, kind = "info" }: { children: ReactNode; kind?: "info" | "ok" | "error" }) {
  return <div className={`notice ${kind}`}>{children}</div>;
}

export function Status({ status }: { status: { kind: "info" | "ok" | "error"; text: string } | null }) {
  if (!status) return null;
  return <Notice kind={status.kind}>{status.text}</Notice>;
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Card({ children, title, actions }: { children: ReactNode; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
