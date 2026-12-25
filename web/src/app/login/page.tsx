"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAccount } from "wagmi";
import { landing, ROLES, useMember, type AccountRole } from "@/lib/account";
import { abis, useDeployment } from "@/lib/contracts";
import { short } from "@/lib/format";
import { uploadJson, type Portfolio } from "@/lib/ipfs";
import { FAUCET_URL } from "@/lib/preflight";
import { useTx } from "@/lib/useTx";
import { RolePicker } from "@/components/RolePicker";
import { AccountError, Notice, Status, SwitchChain, Tabs, useBalances, WalletButton } from "@/components/ui";

const SHARED: [string, string][] = [
  ["Credentials", "Certificates you hold, and a check for anyone else's"],
  ["Profile", "Your public page, with your track record"],
];

const KINDS: [string, string][] = [
  ["Client", "Post jobs, review deliveries and pay for them"],
  ["Freelancer", "Deliver milestones and get paid from escrow"],
  ["Juror", "Stake USDC and vote on disputes for a fee"],
];

/** The kinds of account, or once one is chosen, the pages it gets. */
function Opens({ role }: { role?: AccountRole }) {
  return (
    <div className="opens" aria-live="polite">
      <h3>{role ? `What a ${ROLES[role].label.toLowerCase()} account opens` : "Three kinds of account"}</h3>
      <ul>
        {(role ? [...ROLES[role].opens, ...SHARED] : KINDS).map(([page, text]) => (
          <li key={page}>
            <strong>{page}</strong>
            <span className="muted">{text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const asked = params.get("role");
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const { noGas, gasSymbol } = useBalances();
  const member = useMember();
  const { run, busy, status } = useTx();
  const [picked, setPicked] = useState<"login" | "join">(asked || params.has("new") ? "join" : "login");
  const [role, setRole] = useState<AccountRole | undefined>(asked && asked in ROLES ? (asked as AccountRole) : undefined);
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState("");

  const old = member.portfolio;
  const name = typed ?? old?.name ?? "";
  // Until there's a wallet, the form stays up, even while the wallet window is open.
  const out = !address && member.status !== "network";
  // A wallet with no account has nothing to log in to.
  const mode = member.status === "new" ? "join" : picked;

  useEffect(() => {
    if (member.status === "in" && member.role) router.replace(landing(member.role, next));
  }, [member.status, member.role, next, router]);

  function create(e: React.FormEvent) {
    e.preventDefault();
    if (!role) return setError("Choose an account type.");
    if (!name.trim()) return setError("Add your name.");
    setError("");
    const doc: Portfolio = { skills: [], links: {}, projects: [], ...old, version: 1, name: name.trim(), role, updatedAt: new Date().toISOString() };
    run(
      [
        {
          label: old ? "Save your account type" : "Create your account",
          args: async () => ({ address: deployment!.ProfileRegistry, abi: abis.profiles, functionName: "setPortfolio", args: [await uploadJson(`portfolio-${address}`, doc)] }) as const,
        },
      ],
      old ? "Account type saved." : "Account created."
    );
  }

  let form;
  if (member.status === "network") form = <SwitchChain />;
  else if (member.status === "error") form = <AccountError retry={member.retry} />;
  else if (!out && (member.status === "loading" || member.status === "in"))
    form = (
      <p className="muted" role="status" style={{ margin: 0 }}>
        {member.status === "in" ? "You're logged in. Opening your pages…" : "Looking up your account…"}
      </p>
    );
  else if (mode === "login")
    form = (
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>Connect the wallet you signed up with. Connecting is free and doesn&apos;t move any money.</p>
        <WalletButton className="solid wide" label="Connect wallet" />
      </div>
    );
  else
    form = (
      <form className="stack login-form" onSubmit={create} noValidate>
        {member.status === "new" && (
          <Notice>{old ? "Accounts now come in three types. Your portfolio stays as it is." : `${short(address)} doesn't have an account yet. Create one here.`}</Notice>
        )}
        <RolePicker
          legend="What brings you here?"
          value={role}
          onChange={(r) => {
            setError("");
            setRole(r);
          }}
        />
        <label>
          Name
          <span className="hint">Shown on your public profile</span>
          <input
            value={name}
            maxLength={80}
            autoComplete="name"
            onChange={(e) => {
              setError("");
              setTyped(e.target.value);
            }}
          />
        </label>
        {error && <p className="field-error" role="alert" style={{ margin: 0 }}>{error}</p>}
        {member.status === "new" ? (
          <>
            {noGas && (
              <Notice kind="error">
                This wallet needs a little {gasSymbol} to pay the network fee. <a href={FAUCET_URL} target="_blank" rel="noreferrer">Get some free</a>, then come back.
              </Notice>
            )}
            <button className="solid wide" disabled={busy || noGas}>{busy ? "Saving your account…" : old ? "Save and continue" : "Create account"}</button>
            <span className="faint">Saved to your wallet&apos;s on-chain profile in one transaction, for a tiny network fee.</span>
          </>
        ) : (
          <>
            <WalletButton className="solid wide" label="Connect wallet to continue" />
            <span className="faint">Your wallet is your login, so there&apos;s no password to remember.</span>
          </>
        )}
        <Status status={status} />
      </form>
    );

  return (
    <div className="login">
      <div>
        <h1>{mode !== "join" ? "Log in to SkillChain" : old ? "Choose your account type" : "Create your account"}</h1>
        <p className="lead">{mode === "join" ? "Choose what you're here to do, and you'll only see the pages you need." : "Your wallet is your login. There's no email or password."}</p>
        <Opens role={mode === "join" ? role : undefined} />
      </div>
      <div className="contract">
        {out && (
          <Tabs
            label="Log in or create an account"
            value={mode}
            onChange={setPicked}
            tabs={[
              { value: "login", label: "Log in" },
              { value: "join", label: "Create account" },
            ]}
          />
        )}
        {form}
      </div>
    </div>
  );
}

/** The header links switch between the two forms, so each address gets its own. */
function FromAddress() {
  return <Login key={useSearchParams().toString()} />;
}

export default function LoginPage() {
  return (
    <Suspense>
      <FromAddress />
    </Suspense>
  );
}
