"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { abis, Vote, useDeployment } from "@/lib/contracts";
import { fmtSpan, fmtTime, fmtUsdc, toUsdc } from "@/lib/format";
import { useTx } from "@/lib/useTx";
import { Badge, ConnectBar, PageHead, RequireDeployment, Status, Tabs } from "@/components/ui";
import { JobTitle } from "@/components/JobTitle";
import { JuryGuide } from "@/components/guides";

/** The court's terms, shown before anyone is asked to stake. */
function useTerms() {
  const { deployment } = useDeployment();
  const at = { address: deployment!.DisputeResolver, abi: abis.resolver } as const;
  const { data } = useReadContracts({
    contracts: [
      { ...at, functionName: "minStake" },
      { ...at, functionName: "arbitrationFee" },
      { ...at, functionName: "slashBps" },
      { ...at, functionName: "poolSize" },
      { ...at, functionName: "commitDuration" },
      { ...at, functionName: "revealDuration" },
      { ...at, functionName: "disputeCount" },
    ],
  });
  const [minStake, fee, slash, pool, commit, reveal, count] = data?.map((x) => x.result as bigint | number | undefined) ?? [];
  const big = (v?: bigint | number) => (v === undefined ? undefined : BigInt(v));
  return {
    minStake: big(minStake),
    fee: big(fee),
    penalty: minStake !== undefined && slash !== undefined ? (BigInt(minStake) * BigInt(slash)) / 10_000n : undefined,
    pool: big(pool),
    commit: big(commit),
    reveal: big(reveal),
    count: Number(count ?? 0),
  };
}

function StakePanel({ minStake }: { minStake?: bigint }) {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const d = deployment!;
  const { run, busy, status } = useTx();
  const [mode, setMode] = useState<"stake" | "unstake">("stake");
  const [amount, setAmount] = useState("100");
  const juror = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "jurors", args: [address!] });
  const balance = useReadContract({ address: d.USDC, abi: abis.usdc, functionName: "balanceOf", args: [address!] });
  const [stake, locked] = juror.data || [0n, 0n];
  const free = stake - locked;
  const eligible = minStake !== undefined && free >= minStake;
  const limit = mode === "stake" ? balance.data : free;
  let value = 0n;
  try {
    value = toUsdc(amount || "0");
  } catch {
    // Half-typed number; the button stays disabled.
  }
  const over = limit !== undefined && value > limit;

  const submit = () =>
    mode === "stake"
      ? run(
          [
            { label: "Approve USDC", args: { address: d.USDC, abi: abis.usdc, functionName: "approve", args: [d.DisputeResolver, value] } },
            { label: "Stake", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "stake", args: [value] } },
          ],
          "Staked."
        )
      : run([{ label: "Unstake", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "unstake", args: [value] } }], "Unstaked.");

  return (
    <aside className="panel sticky">
      <div className="spread">
        <h3>Your stake</h3>
        <Badge tone={eligible ? "paid" : "plain"}>{eligible ? "In the jury pool" : "Not in the pool"}</Badge>
      </div>
      <strong className="total num">{fmtUsdc(stake)} USDC</strong>
      <div className="contract-row"><span className="muted">Held in open cases</span><span /><span className="num">{fmtUsdc(locked)}</span></div>
      <div className="contract-row" style={{ marginBottom: 14 }}><span className="muted">Free to withdraw</span><span /><span className="num">{fmtUsdc(free)}</span></div>
      <Tabs
        label="Add or withdraw"
        value={mode}
        onChange={setMode}
        tabs={[
          { value: "stake", label: "Add" },
          { value: "unstake", label: "Withdraw" },
        ]}
      />
      <label style={{ marginTop: 16 }}>
        Amount in USDC
        <span className="hint">{mode === "stake" ? `You have ${fmtUsdc(balance.data)} USDC in your wallet` : `Up to ${fmtUsdc(free)} USDC`}</span>
        <input type="number" inputMode="decimal" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <button style={{ marginTop: 14 }} disabled={busy || value === 0n || over} onClick={submit}>
        {over ? "Not enough USDC" : mode === "stake" ? "Stake USDC" : "Withdraw USDC"}
      </button>
      {mode === "stake" && !eligible && minStake !== undefined && <p className="faint" style={{ margin: "12px 0 0" }}>You need at least {fmtUsdc(minStake)} USDC free to be drawn.</p>}
      <Status status={status} />
    </aside>
  );
}

type Dispute = {
  jobId: bigint; milestoneIndex: bigint; amount: bigint; jurorCount: number; status: number; commitDeadline: bigint; revealDeadline: bigint; commits: number; reveals: number; ruling: number;
};

/** The current phase (1 draw, 2 vote, 3 reveal, 4 settle, 5 closed) and what that means in words. */
function phaseOf(x: Dispute, now: number) {
  if (x.status === 1) return { n: 1, tone: "disputed", label: "Drawing jurors", when: `${x.jurorCount} jurors to be drawn` };
  if (x.status === 3) return { n: 5, tone: "paid", label: "Closed", when: x.ruling === Vote.Client ? "Decided for the client" : x.ruling === Vote.Freelancer ? "Decided for the freelancer" : "Split between both" };
  if (now > Number(x.revealDeadline) || x.reveals === x.jurorCount) return { n: 4, tone: "disputed", label: "Ready to settle", when: "Voting is over" };
  if (now > Number(x.commitDeadline) || x.commits === x.jurorCount) return { n: 3, tone: "disputed", label: "Revealing votes", when: `Reveal by ${fmtTime(x.revealDeadline)}` };
  return { n: 2, tone: "disputed", label: "Voting", when: `Vote by ${fmtTime(x.commitDeadline)}` };
}

function CaseList({ ids }: { ids: bigint[] }) {
  const { deployment } = useDeployment();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 15000);
    return () => clearInterval(t);
  }, []);
  const cases = useReadContracts({
    contracts: ids.map((id) => ({ address: deployment!.DisputeResolver, abi: abis.resolver, functionName: "getDispute", args: [id] }) as const),
  });
  const list = ids.map((id, i) => ({ id, x: cases.data?.[i]?.result as Dispute | undefined }));
  const jobs = useReadContracts({
    contracts: list.map(({ x }) => ({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "getJob", args: [x?.jobId ?? 0n] }) as const),
    query: { enabled: !!cases.data },
  });
  return (
    <div className="stack">
      {list.map(({ id, x }, i) => {
        if (!x) return <div key={String(id)} className="case-card faint">Loading case #{String(id)}…</div>;
        const p = phaseOf(x, now);
        const uri = (jobs.data?.[i]?.result as { metadataURI?: string } | undefined)?.metadataURI;
        return (
          <Link key={String(id)} href={`/disputes/${id}`} className="case-card">
            <div className="spread">
              <span className="faint">Case #{String(id)}</span>
              <Badge tone={p.tone}>{p.label}</Badge>
            </div>
            <div className="spread">
              <h3>
                <JobTitle uri={uri} fallback={`Job #${x.jobId}`} />, milestone {Number(x.milestoneIndex) + 1}
              </h3>
              <strong className="num">{fmtUsdc(x.amount)} USDC</strong>
            </div>
            <div className="phase-bar" aria-hidden>
              {[1, 2, 3, 4].map((n) => (
                <i key={n} className={p.n > n ? "done" : p.n === n ? "now" : ""} />
              ))}
            </div>
            <div className="spread muted">
              <span>{p.when}</span>
              <span>{p.n === 3 ? `${x.reveals} of ${x.jurorCount} revealed` : p.n === 2 ? `${x.commits} of ${x.jurorCount} voted` : `${x.jurorCount} jurors`}</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function Jury() {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const t = useTerms();
  const mine = useReadContract({ address: deployment!.DisputeResolver, abi: abis.resolver, functionName: "disputesOfJuror", args: [address!], query: { enabled: !!address } });
  const myIds = [...(mine.data || [])].reverse();
  const recent = Array.from({ length: Math.min(t.count, 15) }, (_, i) => BigInt(t.count - i));
  const [picked, setPicked] = useState<"mine" | "all" | null>(null);
  const tab = picked ?? (myIds.length ? "mine" : "all");
  const ids = tab === "mine" ? myIds : recent;

  return (
    <>
      <PageHead title="Jury" lead="When a client and a freelancer can't agree, jurors read the case and decide who gets the money. Stake USDC to join them.">
        <dl className="terms">
          <div><dt>Stake to join</dt><dd>{fmtUsdc(t.minStake)} USDC</dd></div>
          <div><dt>Fee shared per case</dt><dd>{fmtUsdc(t.fee)} USDC</dd></div>
          <div><dt>Lost if outvoted</dt><dd>{fmtUsdc(t.penalty)} USDC</dd></div>
          <div><dt>Time to vote, then reveal</dt><dd>{t.commit !== undefined && t.commit === t.reveal ? `${fmtSpan(t.commit)} each` : `${fmtSpan(t.commit)}, ${fmtSpan(t.reveal)}`}</dd></div>
          <div><dt>Jurors in the pool</dt><dd>{String(t.pool ?? "–")}</dd></div>
        </dl>
      </PageHead>
      {!address && <JuryGuide />}
      <div className={address ? "split" : ""}>
        <div>
          <div className="toolbar" style={{ marginTop: 0 }}>
            <Tabs
              label="Which cases to show"
              value={tab}
              onChange={setPicked}
              tabs={[
                ...(address ? [{ value: "mine" as const, label: "Your cases", count: myIds.length }] : []),
                { value: "all" as const, label: "Recent cases", count: recent.length },
              ]}
            />
          </div>
          {ids.length ? (
            <CaseList ids={ids} />
          ) : (
            <div className="empty">
              <h3>{tab === "mine" ? "You haven't been drawn yet" : "No disputes so far"}</h3>
              <p className="muted" style={{ marginBottom: 0 }}>
                {tab === "mine" ? "Keep your stake in the pool. When you're picked, the case shows up here with its deadline." : "When a client or freelancer disputes a milestone, the case is listed here."}
              </p>
            </div>
          )}
        </div>
        {address ? <StakePanel minStake={t.minStake} /> : <div style={{ marginTop: 32 }}><ConnectBar what="stake and vote on cases" /></div>}
      </div>
      {address && (
        <div style={{ marginTop: 56 }}>
          <JuryGuide />
        </div>
      )}
    </>
  );
}

export default function DisputesPage() {
  return (
    <RequireDeployment readOnly>
      <Jury />
    </RequireDeployment>
  );
}
