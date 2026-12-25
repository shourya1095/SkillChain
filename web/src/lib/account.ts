"use client";
import { useEffect, useState } from "react";
import { useAccount, useReadContract } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { abis, useDeployment } from "./contracts";
import { fetchJson, type AccountRole, type Portfolio } from "./ipfs";

export type { AccountRole };

export const ROLES: Record<AccountRole, { label: string; plural: string; pitch: string; home: string; opens: [string, string][] }> = {
  client: {
    label: "Client",
    plural: "clients",
    pitch: "I want to hire someone",
    home: "/jobs",
    opens: [
      ["Post a job", "Set milestones and lock the budget"],
      ["Work", "Review deliveries and pay for them"],
    ],
  },
  freelancer: {
    label: "Freelancer",
    plural: "freelancers",
    pitch: "I want to get paid for my work",
    home: "/jobs",
    opens: [["Work", "Deliver milestones and track what you've earned"]],
  },
  juror: {
    label: "Juror",
    plural: "jurors",
    pitch: "I want to settle disputes for a fee",
    home: "/disputes",
    opens: [["Jury", "Stake USDC, vote on cases and collect fees"]],
  },
};
export const ROLE_KEYS = Object.keys(ROLES) as AccountRole[];

const EVERYONE = ["/", "/login"];
const ONLY: { path: string; roles: AccountRole[] }[] = [
  { path: "/jobs", roles: ["client", "freelancer"] },
  { path: "/jobs/new", roles: ["client"] },
  { path: "/disputes", roles: ["juror"] },
];

export const isPublic = (path: string) => EVERYONE.includes(path);

/**
 * The account types a page is for. Pages not listed need an account of any type, so a new page is
 * private until someone decides otherwise. A single job or case stays open to every type, because the
 * client, the freelancer and the jurors all follow links to it.
 */
export const rolesFor = (path: string): AccountRole[] => ONLY.find((r) => r.path === path)?.roles ?? ROLE_KEYS;

/** Where to go after logging in: the page that was asked for, if this account may open it. */
export function landing(role: AccountRole, next: string | null) {
  const own = next && /^\/(?![/\\])/.test(next) ? next : null;
  const path = own?.split(/[?#]/)[0];
  return own && path && !isPublic(path) && rolesFor(path).includes(role) ? own : ROLES[role].home;
}

export type Member = {
  /** out: no wallet. new: a wallet without an account. network: a chain SkillChain isn't on. */
  status: "loading" | "out" | "network" | "new" | "error" | "in";
  role?: AccountRole;
  portfolio?: Portfolio | null;
  retry: () => void;
};

/** The wallet is the login. The account (its type and name) is the portfolio that wallet published on-chain. */
export function useMember(): Member {
  const { address, status } = useAccount();
  const { deployment } = useDeployment();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const uri = useReadContract({
    address: deployment?.ProfileRegistry,
    abi: abis.profiles,
    functionName: "portfolioOf",
    args: [address!],
    query: { enabled: !!deployment && !!address },
  });
  const doc = useQuery({
    queryKey: ["account", address, uri.data],
    queryFn: async () => {
      const found = await fetchJson<Portfolio>(uri.data);
      // Never treat an unreachable profile as a missing one: signing up again would overwrite it.
      if (!found) throw new Error("Couldn't load your account");
      return found;
    },
    enabled: !!address && !!uri.data,
    staleTime: Infinity,
    retry: 2,
    // While a new version loads, keep showing this wallet's last one, but never another wallet's.
    placeholderData: (last, query) => (query?.queryKey[1] === address ? last : undefined),
  });

  const retry = () => void (uri.isError ? uri.refetch() : doc.refetch());
  const is = (s: Member["status"], more?: Partial<Member>): Member => ({ status: s, retry, ...more });

  // On every page load the wallet reconnects first, which wagmi reports as "connecting" or "reconnecting".
  if (!mounted || (!address && status !== "disconnected")) return is("loading");
  if (!address) return is("out");
  if (!deployment) return is("network");
  if (uri.isError || (uri.data && doc.isError)) return is("error");
  if (uri.data === undefined || (uri.data && !doc.data)) return is("loading");
  const portfolio = uri.data ? doc.data : null;
  const role = portfolio?.role;
  return role && role in ROLES ? is("in", { role, portfolio }) : is("new", { portfolio });
}
