"use client";
import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { usePathname } from "next/navigation";
import { formatEther } from "viem";
import { useAccount, useBalance, useChains, useReadContract, useSwitchChain } from "wagmi";
import { abis, getDeployment, useDeployment } from "@/lib/contracts";
import { fmtUsdc, toUsdc } from "@/lib/format";
import { useTx, type TxStatus } from "@/lib/useTx";
import { FAUCET_URL } from "@/lib/preflight";
import type { ReactNode } from "react";

export function Nav() {
  const path = usePathname() || "/";
  const { address } = useAccount();
  const links = [
    { href: "/jobs", label: "Work", match: (p: string) => p === "/jobs" || (p.startsWith("/jobs/") && p !== "/jobs/new") },
    { href: "/jobs/new", label: "Post a job", match: (p: string) => p === "/jobs/new" },
    { href: "/disputes", label: "Jury", match: (p: string) => p.startsWith("/disputes") },
    { href: "/credentials", label: "Credentials", match: (p: string) => p.startsWith("/credentials") },
    { href: address ? `/profile/${address}` : "/profile/edit", label: "Profile", match: (p: string) => p.startsWith("/profile") },
  ];
  return (
    <header className="nav">
      <Link href="/" className="brand" aria-label="SkillChain home">
        <span className="brand-mark" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        SkillChain
      </Link>
      <nav>
        {links.map((l) => (
          <Link key={l.label} href={l.href} className={l.match(path) ? "active" : ""}>
            {l.label}
          </Link>
        ))}
      </nav>
      <WalletPill />
      <ConnectButton chainStatus="icon" showBalance={false} accountStatus="address" />
    </header>
  );
}

const MIN_GAS = 5_000_000_000_000_000n;

/** Gas and USDC balances for the connected wallet. Shared by the header and the dashboard. */
export function useBalances() {
  const { address, isConnected } = useAccount();
  const { deployment } = useDeployment();
  const usdc = useReadContract({
    address: deployment?.USDC,
    abi: abis.usdc,
    functionName: "balanceOf",
    args: [address!],
    query: { enabled: !!deployment && !!address },
  });
  const gas = useBalance({ address, query: { enabled: !!address } });
  return {
    isConnected,
    deployment,
    address,
    usdc: usdc.data,
    gas: gas.data?.value,
    gasSymbol: gas.data?.symbol || "POL",
    noGas: gas.data !== undefined && gas.data.value < MIN_GAS,
  };
}

const fmtGas = (v?: bigint) => (v === undefined ? "–" : Number(formatEther(v)).toLocaleString(undefined, { maximumFractionDigits: 3 }));

/** The test-USDC faucet as a button, used in the header and the getting-started checklist. */
export function FaucetButton({ label = "+1,000 test USDC", className = "secondary small" }: { label?: string; className?: string }) {
  const { address, deployment, noGas } = useBalances();
  const { run, busy } = useTx();
  if (!deployment?.usdcIsMock) return null;
  return (
    <button
      className={className}
      disabled={busy || noGas || !address}
      title={noGas ? "You need a little POL for gas first" : "Mint 1,000 free test USDC to your wallet"}
      onClick={() => run([{ label: "Get test USDC", args: { address: deployment.USDC, abi: abis.usdc, functionName: "faucet", args: [address!, toUsdc("1000")] } }], "Added 1,000 test USDC")}
    >
      {busy ? "Minting…" : label}
    </button>
  );
}

function WalletPill() {
  const { isConnected, deployment, usdc, gas, gasSymbol, noGas } = useBalances();
  if (!isConnected || !deployment) return null;
  return (
    <div className="wallet-pill">
      {noGas ? (
        <a className="badge err" href={FAUCET_URL} target="_blank" rel="noreferrer" title="Every transaction needs a little POL for gas">
          No {gasSymbol} for gas
        </a>
      ) : (
        <span className="num hide-sm" title="Gas balance">
          {fmtGas(gas)} {gasSymbol}
        </span>
      )}
      <span className="sep hide-sm" />
      <span className="num">{fmtUsdc(usdc)} USDC</span>
      <FaucetButton label="+1,000" />
    </div>
  );
}

export { fmtGas };

/** Offers to switch the wallet to a chain where SkillChain is deployed (MetaMask adds Amoy if it's missing). */
function SwitchChain({ chainId }: { chainId: number }) {
  const chains = useChains();
  const { switchChain, isPending, error } = useSwitchChain();
  const target = chains.find((c) => getDeployment(c.id));
  return (
    <div className="panel">
      <h3>Wrong network</h3>
      <p className="muted" style={{ marginTop: 6 }}>
        Your wallet is on chain {chainId}, where SkillChain isn&apos;t deployed.
      </p>
      {target && (
        <button disabled={isPending} onClick={() => switchChain({ chainId: target.id })}>
          {isPending ? "Confirm in your wallet…" : `Switch to ${target.name}`}
        </button>
      )}
      {error && <Notice kind="error">{error.message.split("\n")[0]}</Notice>}
    </div>
  );
}

/**
 * Renders children only when SkillChain is deployed on the current chain. Unless `readOnly` is set,
 * a connected wallet is required too (read-only pages use the default chain when disconnected).
 */
export function RequireDeployment({ children, readOnly = false }: { children: ReactNode; readOnly?: boolean }) {
  const { isConnected } = useAccount();
  const { chainId, deployment } = useDeployment();
  if (!isConnected && !readOnly)
    return (
      <div className="panel">
        <h3>Connect your wallet</h3>
        <p className="muted" style={{ marginTop: 6 }}>
          SkillChain runs on your wallet. Connect MetaMask or another browser wallet to continue.
        </p>
        <ConnectButton />
      </div>
    );
  if (!deployment) return <SwitchChain chainId={chainId} />;
  return <>{children}</>;
}

export function Notice({ children, kind = "info" }: { children: ReactNode; kind?: "info" | "ok" | "error" }) {
  return <div className={`notice ${kind}`}>{children}</div>;
}

export function Status({ status }: { status: TxStatus }) {
  if (!status || status.kind !== "error") return null;
  return <Notice kind="error">{status.text}</Notice>;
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

export function PageHead({ title, lead, actions }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="row">
        <div>
          <h1>{title}</h1>
          {lead && <p className="lead">{lead}</p>}
        </div>
        {actions}
      </div>
    </div>
  );
}
