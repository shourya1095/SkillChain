"use client";
import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { usePathname } from "next/navigation";
import { useAccount } from "wagmi";
import { useDeployment } from "@/lib/contracts";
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
      <ConnectButton chainStatus="icon" showBalance={false} accountStatus="address" />
    </header>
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
  if (!deployment)
    return (
      <Notice>
        SkillChain isn&apos;t deployed on chain {chainId}. Switch to Polygon Amoy or your local Hardhat node, or run the
        deploy script for this chain.
      </Notice>
    );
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
