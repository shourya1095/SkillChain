"use client";
import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { usePathname } from "next/navigation";
import { formatEther } from "viem";
import { useAccount, useBalance, useChains, useDisconnect, useReadContract, useSwitchChain } from "wagmi";
import { ROLES, rolesFor, useMember } from "@/lib/account";
import { abis, getDeployment, useDeployment } from "@/lib/contracts";
import { fmtUsdc, toUsdc } from "@/lib/format";
import { useTx, type TxStatus } from "@/lib/useTx";
import { FAUCET_URL } from "@/lib/preflight";
import { useState, type ReactNode } from "react";

export function Nav() {
  const path = usePathname() || "/";
  const { address } = useAccount();
  const { status, role } = useMember();
  const links = [
    { href: "/jobs", label: "Work", match: (p: string) => p === "/jobs" || (p.startsWith("/jobs/") && p !== "/jobs/new") },
    { href: "/jobs/new", label: "Post a job", match: (p: string) => p === "/jobs/new" },
    { href: "/disputes", label: "Jury", match: (p: string) => p.startsWith("/disputes") },
    { href: "/credentials", label: "Credentials", match: (p: string) => p.startsWith("/credentials") },
    { href: address ? `/profile/${address}` : "/profile/edit", label: "Profile", match: (p: string) => p.startsWith("/profile") },
  ].filter((l) => role && rolesFor(l.href).includes(role));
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
      {status === "out" ? (
        <div className="nav-auth">
          <Link href="/login">Log in</Link>
          <Link href="/login?new=1">Create account</Link>
        </div>
      ) : (
        address && <Wallet />
      )}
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

/** Connect button in the site's own style. Once connected it shows the address and opens the account menu. */
export function WalletButton({ label = "Connect wallet", className = "wallet-btn" }: { label?: string; className?: string }) {
  const chains = useChains();
  return (
    <ConnectButton.Custom>
      {({ account, chain, mounted, openAccountModal, openChainModal, openConnectModal }) => {
        if (!mounted || !account || !chain)
          return (
            <button type="button" className={className} disabled={!mounted} onClick={openConnectModal}>
              {className === "wallet-btn" && <i aria-hidden />}
              {label}
            </button>
          );
        if (chain.unsupported)
          return (
            <button type="button" className="wallet-btn wrong" onClick={openChainModal}>
              <i aria-hidden />
              Wrong network
            </button>
          );
        return (
          <>
            {chains.length > 1 && (
              <button type="button" className="wallet-btn" onClick={openChainModal} aria-label={`Network: ${chain.name}. Switch network`} title={chain.name}>
                {chain.iconUrl ? <img src={chain.iconUrl} alt="" /> : chain.name}
              </button>
            )}
            <button type="button" className="wallet-btn on" onClick={openAccountModal} title="Wallet details">
              <i aria-hidden />
              {account.displayName}
            </button>
          </>
        );
      }}
    </ConnectButton.Custom>
  );
}

function Wallet() {
  const { disconnect } = useDisconnect();
  const { isConnected, deployment, usdc, gas, gasSymbol, noGas } = useBalances();
  return (
    <div className="wallet">
      {isConnected && deployment && (
        <>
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
          <FaucetButton label="+1,000" className="ghost small" />
          <span className="sep hide-sm" />
        </>
      )}
      <WalletButton />
      <button type="button" className="ghost small hide-sm" onClick={() => disconnect()}>
        Log out
      </button>
    </div>
  );
}

export { fmtGas };

/** Offers to switch the wallet to a chain where SkillChain is deployed (MetaMask adds Amoy if it's missing). */
export function SwitchChain() {
  const { chainId } = useDeployment();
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

/** Back to where this account starts. Jobs and cases are opened by every account type. */
export function BackLink() {
  const { role } = useMember();
  if (!role) return null;
  return (
    <Link href={ROLES[role].home} className="faint">
      {role === "juror" ? "Jury" : "Your work"}
    </Link>
  );
}

export function AccountError({ retry }: { retry: () => void }) {
  return (
    <div>
      <h3>Couldn&apos;t load your account</h3>
      <p className="muted" style={{ margin: "6px 0 16px" }}>The network may be slow. Nothing has changed on your account.</p>
      <button type="button" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function Tabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.value} type="button" aria-pressed={t.value === value} onClick={() => onChange(t.value)}>
          {t.label}
          {t.count !== undefined && <span className="num">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ text, label = "Copy", className = "small" }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be refused. The text is on screen to copy by hand.
    }
  };
  return (
    <button type="button" className={className} onClick={copy}>
      {copied ? "Copied" : label}
    </button>
  );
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

export function Card({ children, title, actions, id }: { children: ReactNode; title?: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <section className="card" id={id}>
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

export function PageHead({ title, lead, actions, children }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="row">
        <div>
          <h1>{title}</h1>
          {lead && <p className="lead">{lead}</p>}
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}
