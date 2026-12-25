"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useAccount, useConfig, useReadContract } from "wagmi";
import { readContract } from "wagmi/actions";
import { abis, MilestoneStatus, useDeployment, type Deployment } from "@/lib/contracts";
import { fmtTime, fmtUsdc, sameAddr, short } from "@/lib/format";
import { ipfsUrl, uploadFile } from "@/lib/ipfs";
import { useTx } from "@/lib/useTx";
import { Badge, Notice, RequireDeployment, Status } from "@/components/ui";
import { EscrowRail, RailLegend, statusLabel, statusTone } from "@/components/EscrowRail";
import { useJobMeta } from "@/components/JobTitle";

type Job = {
  client: `0x${string}`;
  freelancer: `0x${string}`;
  reviewPeriod: bigint;
  feeBps: number;
  totalAmount: bigint;
  releasedAmount: bigint;
  refundedAmount: bigint;
  metadataURI: string;
  createdAt: bigint;
};
type Milestone = { amount: bigint; deadline: bigint; submittedAt: bigint; status: number; deliverableURI: string; disputeId: bigint };

function SubmitForm({ onSubmit, busy }: { onSubmit: (uri: string) => void; busy: boolean }) {
  const [link, setLink] = useState("");
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");
  async function upload(f: File | undefined) {
    if (!f) return;
    setUploading(true);
    setErr("");
    try {
      setLink(await uploadFile(f));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setUploading(false);
    }
  }
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      <div className="row">
        <input style={{ flex: 1, minWidth: 220 }} placeholder="Link to the work (https://… or ipfs://…)" value={link} onChange={(e) => setLink(e.target.value)} />
        <label className="btn secondary" style={{ flexDirection: "row" }}>
          {uploading ? "Uploading…" : "Upload to IPFS"}
          <input type="file" hidden onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        <button disabled={busy || !link} onClick={() => onSubmit(link)}>
          Submit work
        </button>
      </div>
      {err && <Notice kind="error">{err}</Notice>}
    </div>
  );
}

function MilestoneRow({ jobId, index, m, job, d, title }: { jobId: bigint; index: number; m: Milestone; job: Job; d: Deployment; title?: string }) {
  const config = useConfig();
  const { address } = useAccount();
  const { run, busy, status } = useTx();
  const now = Math.floor(Date.now() / 1000);
  const s = MilestoneStatus[m.status];
  const isClient = sameAddr(address, job.client);
  const isFreelancer = sameAddr(address, job.freelancer);
  const reviewEnds = Number(m.submittedAt) + Number(job.reviewPeriod);
  const pastDeadline = now > Number(m.deadline);
  const call = (functionName: "approveMilestone" | "autoRelease" | "refundMilestone" | "cancelMilestoneByFreelancer") => ({
    address: d.SkillEscrow,
    abi: abis.escrow,
    functionName,
    args: [jobId, BigInt(index)] as const,
  });

  async function dispute() {
    const fee = await readContract(config, { address: d.DisputeResolver, abi: abis.resolver, functionName: "arbitrationFee" });
    const allowance = await readContract(config, { address: d.USDC, abi: abis.usdc, functionName: "allowance", args: [address!, d.DisputeResolver] });
    const steps = [];
    if (allowance < fee) steps.push({ label: `Approve the ${fmtUsdc(fee)} USDC arbitration fee`, args: { address: d.USDC, abi: abis.usdc, functionName: "approve", args: [d.DisputeResolver, fee] } as const });
    steps.push({ label: "Open the dispute", args: { address: d.SkillEscrow, abi: abis.escrow, functionName: "raiseDispute", args: [jobId, BigInt(index)] } as const });
    await run(
      steps,
      d.vrfTestMode ? "Dispute opened. Open it to draw the jurors." : "Dispute opened. Chainlink VRF will draw the jurors in a minute or two."
    );
  }

  return (
    <div className="ms">
      <span className={`ms-dot s-${s}`} aria-hidden />
      <div className="ms-body">
      <div className="ms-head">
        <div>
          <h3>{title || `Milestone ${index + 1}`}</h3>
          <div className="ms-meta">
            <span>Due {fmtTime(m.deadline)}</span>
            {m.submittedAt > 0n && <span>Delivered {fmtTime(m.submittedAt)}</span>}
            <Badge tone={statusTone[s]}>{statusLabel[s]}</Badge>
          </div>
        </div>
        <div className="ms-amount">{fmtUsdc(m.amount)} <span className="faint">USDC</span></div>
      </div>

      {m.deliverableURI && (
        <p style={{ marginTop: 14 }}>
          Delivered work:{" "}
          <a href={ipfsUrl(m.deliverableURI)} target="_blank" rel="noreferrer" className="mono">
            {m.deliverableURI}
          </a>
        </p>
      )}
      {s === "Submitted" && (
        <p className="muted" style={{ marginTop: 10 }}>
          {now <= reviewEnds ? `The client can approve or dispute until ${fmtTime(reviewEnds)}. After that it can be released automatically.` : "The review window is over, so anyone can release the payment now."}
        </p>
      )}
      {(s === "Disputed" || (s === "Resolved" && m.disputeId > 0n)) && (
        <p>
          <Link href={`/disputes/${m.disputeId}`}>View dispute #{String(m.disputeId)}</Link>
        </p>
      )}

      <div className="ms-actions">
        {isClient && (s === "Funded" || s === "Submitted") && (
          <button disabled={busy} onClick={() => run([{ label: "Approve and pay", args: call("approveMilestone") }], "Paid.")}>
            Approve and pay
          </button>
        )}
        {s === "Submitted" && now > reviewEnds && (
          <button disabled={busy} onClick={() => run([{ label: "Release payment", args: call("autoRelease") }], "Released.")}>
            Release payment
          </button>
        )}
        {(isClient || isFreelancer) && s === "Submitted" && now <= reviewEnds && (
          <button className="danger" disabled={busy} onClick={dispute}>
            Open a dispute
          </button>
        )}
        {isClient && s === "Funded" && pastDeadline && (
          <button className="secondary" disabled={busy} onClick={() => run([{ label: "Refund", args: call("refundMilestone") }], "Refunded.")}>
            Refund missed milestone
          </button>
        )}
        {isFreelancer && (s === "Funded" || s === "Submitted") && (
          <button className="secondary" disabled={busy} onClick={() => run([{ label: "Return funds", args: call("cancelMilestoneByFreelancer") }], "Returned to the client.")}>
            Return funds to client
          </button>
        )}
      </div>
      {isFreelancer && s === "Funded" && !pastDeadline && (
        <SubmitForm
          busy={busy}
          onSubmit={(uri) =>
            run([{ label: "Submit work", args: { address: d.SkillEscrow, abi: abis.escrow, functionName: "submitMilestone", args: [jobId, BigInt(index), uri] } }], "Submitted. The client's review window has started.")
          }
        />
      )}
      {isFreelancer && s === "Funded" && pastDeadline && <p className="muted">The deadline passed before work was submitted, so the client can take a refund.</p>}
      <Status status={status} />
      </div>
    </div>
  );
}

function JobView({ id }: { id: bigint }) {
  const { deployment } = useDeployment();
  const d = deployment!;
  const job = useReadContract({ address: d.SkillEscrow, abi: abis.escrow, functionName: "getJob", args: [id] });
  const ms = useReadContract({ address: d.SkillEscrow, abi: abis.escrow, functionName: "getMilestones", args: [id] });
  const j = job.data as Job | undefined;
  const meta = useJobMeta(j?.metadataURI);
  const metaMs = (meta.data as { milestones?: { title?: string }[] } | null | undefined)?.milestones;

  if (job.isError) return <Notice kind="error">Job #{String(id)} doesn&apos;t exist on this chain.</Notice>;
  if (!j) return <p className="muted">Loading…</p>;
  const locked = j.totalAmount - j.releasedAmount - j.refundedAmount;
  const list = (ms.data as Milestone[] | undefined) || [];
  return (
    <>
      <div className="page-head">
        <Link href="/jobs" className="faint">Your work</Link>
        <h1 style={{ marginTop: 6 }}>{meta.data?.title || `Job #${id}`}</h1>
        {meta.data?.skills?.length ? (
          <div className="chips" style={{ marginTop: 12 }}>
            {meta.data.skills.map((s) => (
              <span key={s} className="chip">{s}</span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="split">
        <div>
          {meta.data?.description && (
            <section style={{ marginBottom: 36 }}>
              <h2 style={{ marginBottom: 12 }}>About this job</h2>
              <p style={{ whiteSpace: "pre-wrap" }}>{meta.data.description}</p>
            </section>
          )}
          <div className="panel-head">
            <h2>Milestones</h2>
          </div>
          <div className="timeline">
            {list.map((m, i) => (
              <MilestoneRow key={i} jobId={id} index={i} m={m} job={j} d={d} title={metaMs?.[i]?.title} />
            ))}
          </div>
        </div>

        <aside className="sticky">
          <div className="contract">
            <div className="contract-total">
              <div>
                <div className="faint">Job total</div>
                <strong className="num">{fmtUsdc(j.totalAmount)} USDC</strong>
              </div>
            </div>
            {list.length > 0 && <EscrowRail milestones={list} size="lg" />}
            <RailLegend />
            <div style={{ marginTop: 18 }}>
              <div className="contract-row"><span>Still locked</span><span /><strong className="num">{fmtUsdc(locked)}</strong></div>
              <div className="contract-row"><span>Paid to freelancer</span><span /><strong className="num">{fmtUsdc(j.releasedAmount)}</strong></div>
              <div className="contract-row"><span>Refunded to client</span><span /><strong className="num">{fmtUsdc(j.refundedAmount)}</strong></div>
            </div>
          </div>
          <div className="panel" style={{ marginTop: 20 }}>
            <div className="parties">
              <div className="party">
                <div className="faint">Client</div>
                <Link className="mono" href={`/profile/${j.client}`}>{short(j.client)}</Link>
              </div>
              <div className="party">
                <div className="faint">Freelancer</div>
                <Link className="mono" href={`/profile/${j.freelancer}`}>{short(j.freelancer)}</Link>
              </div>
            </div>
            <p className="faint" style={{ marginTop: 16, marginBottom: 0 }}>
              The client has {Number(j.reviewPeriod) / 86400} days to review each delivery. The platform fee is {j.feeBps / 100}% of each payout.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <RequireDeployment>
      <JobView id={BigInt(id)} />
    </RequireDeployment>
  );
}
