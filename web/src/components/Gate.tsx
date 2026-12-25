"use client";
import { Fragment, useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAccount } from "wagmi";
import { isPublic, ROLES, rolesFor, useMember, type AccountRole } from "@/lib/account";
import { AccountError, SwitchChain } from "./ui";

const list = (roles: AccountRole[]) => roles.map((r) => ROLES[r].plural).join(" and ");

/** Decides who sees which page. It wraps every page in the layout, so none can forget to ask. */
export function Gate({ children }: { children: ReactNode }) {
  const path = usePathname() || "/";
  const router = useRouter();
  const { address } = useAccount();
  const { status, role, retry } = useMember();
  const open = isPublic(path);
  const leave = !open && (status === "out" || status === "new");

  useEffect(() => {
    if (!leave) return;
    // A wallet can look disconnected for a moment while the page loads.
    const t = setTimeout(() => router.replace(`/login?next=${encodeURIComponent(path)}`), 250);
    return () => clearTimeout(t);
  }, [leave, path, router]);

  if (open) return <>{children}</>;
  if (status === "network") return <SwitchChain />;
  if (status === "error") return <AccountError retry={retry} />;
  if (status !== "in" || !role) return <p className="muted">Loading your account…</p>;

  const allowed = rolesFor(path);
  if (!allowed.includes(role))
    return (
      <div className="panel" style={{ maxWidth: 620 }}>
        <h1>This page is for {list(allowed)}</h1>
        <p className="lead">You have a {ROLES[role].label.toLowerCase()} account.</p>
        <div className="row" style={{ marginTop: 22 }}>
          <Link className="btn" href={ROLES[role].home}>
            {role === "juror" ? "Go to Jury" : "Go to your work"}
          </Link>
          <Link className="btn secondary" href="/profile/edit#account-type">
            Change account type
          </Link>
        </div>
      </div>
    );
  // A different wallet is a different person: start its pages fresh.
  return <Fragment key={address}>{children}</Fragment>;
}
