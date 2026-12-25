"use client";
import { useState } from "react";
import Link from "next/link";
import { useAccount, useReadContract } from "wagmi";
import { useMember } from "@/lib/account";
import { abis, MilestoneStatus, useDeployment } from "@/lib/contracts";
import { fmtDate, fmtUsdc, short } from "@/lib/format";
import { isOpen, nextUp, useJobs, type JobRow, type Ms, type Role } from "@/lib/useJobs";
import { Notice, PageHead, Tabs, useBalances } from "@/components/ui";
import { EscrowRail } from "@/components/EscrowRail";
import { GettingStarted } from "@/components/GettingStarted";
import { WorkGuide } from "@/components/guides";
import { JobTitle } from "@/components/JobTitle";

type Filter = "all" | "yours" | "active" | "done";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "yours", label: "Waiting on you" },
  { value: "active", label: "Active" },
  { value: "done", label: "Complete" },
];

const matches = (f: Filter, role: Role, r: JobRow) =>
  f === "all" || (f === "yours" ? !!nextUp(role, r.milestones)?.yours : f === "active" ? r.milestones.some(isOpen) : r.milestones.length > 0 && !r.milestones.some(isOpen));

function JobTable({ rows, role }: { rows: JobRow[]; role: Role }) {
  return (
    <div className="listing">
      <div className="listing-head" aria-hidden>
        <span>Job</span>
        <span>Milestones</span>
        <span>Next due</span>
        <span>Value</span>
      </div>
      {rows.map(({ id, job, milestones }) => {
        const next = nextUp(role, milestones);
        const settled = milestones.filter((m) => !isOpen(m)).length;
        const due = milestones.find((m) => MilestoneStatus[m.status] === "Funded")?.deadline;
        return (
          <Link key={String(id)} href={`/jobs/${id}`} className="listing-row">
            <div>
              <div className="title">
                <JobTitle uri={job?.metadataURI} fallback={`Job #${id}`} />
              </div>
              <div className="faint">
                {role === "client" ? "Freelancer" : "Client"} <span className="mono">{short(role === "client" ? job?.freelancer : job?.client)}</span>
              </div>
              {next && <span className={`badge ${next.tone}`}>{next.text}</span>}
            </div>
            <div>
              {milestones.length > 0 && <EscrowRail milestones={milestones} />}
              <div className="faint" style={{ marginTop: 6 }}>
                {settled} of {milestones.length} closed
              </div>
            </div>
            <div className="due">{due ? fmtDate(due) : "–"}</div>
            <div className="amount">
              {fmtUsdc(job?.totalAmount)} USDC
              <div className="faint">{fmtUsdc(job?.releasedAmount)} paid</div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function Empty({ role }: { role: Role }) {
  const { address } = useAccount();
  return role === "client" ? (
    <div className="empty">
      <h3>You haven&apos;t hired anyone yet</h3>
      <p className="muted">Describe the work, split it into milestones and lock the budget. Your freelancer sees the money is there before they start.</p>
      <Link className="btn" href="/jobs/new">
        Post a job
      </Link>
    </div>
  ) : (
    <div className="empty">
      <h3>No jobs to work on yet</h3>
      <p className="muted">Jobs appear here when a client posts one with your wallet address. A complete profile gives them a reason to.</p>
      <div className="row">
        <Link className="btn" href="/profile/edit">
          Complete your profile
        </Link>
        <Link className="btn secondary" href={`/profile/${address}`}>
          See your public profile
        </Link>
      </div>
    </div>
  );
}

function Dashboard({ role }: { role: Role }) {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const { usdc } = useBalances();
  const asClient = useReadContract({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "jobsOfClient", args: [address!] });
  const asFreelancer = useReadContract({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "jobsOfFreelancer", args: [address!] });
  const [mine, others] = role === "client" ? [asClient, asFreelancer] : [asFreelancer, asClient];
  const jobs = useJobs(mine.data || []);
  const [filter, setFilter] = useState<Filter>("all");

  const locked = jobs.reduce((s, r) => s + r.milestones.filter(isOpen).reduce((a, m) => a + m.amount, 0n), 0n);
  const paid = jobs.reduce((s, r) => s + (r.job?.releasedAmount || 0n), 0n);
  const rows = jobs.filter((r) => matches(filter, role, r));
  const hidden = others.data?.length ?? 0;
  const other = role === "client" ? "freelancer" : "client";
  const stats = [
    ["Wallet balance", usdc],
    [role === "client" ? "You've locked in escrow" : "Locked for you", locked],
    [role === "client" ? "Paid to freelancers" : "Earned so far", paid],
  ] as const;

  return (
    <>
      <div className="stats">
        {stats.map(([label, value]) => (
          <div key={label} className="stat">
            <div className="faint">{label}</div>
            <strong>{fmtUsdc(value)}</strong> <span className="faint">USDC</span>
          </div>
        ))}
      </div>

      {hidden > 0 && (
        <Notice>
          This wallet also has {hidden} {hidden === 1 ? "job" : "jobs"} as a {other}. <Link href="/profile/edit#account-type">Change your account type</Link> to see {hidden === 1 ? "it" : "them"}.
        </Notice>
      )}

      {mine.isLoading ? (
        <p className="faint" style={{ marginTop: 32 }}>Loading your jobs…</p>
      ) : !jobs.length ? (
        <div style={{ marginTop: 32 }}>
          <Empty role={role} />
        </div>
      ) : (
        <>
          <div className="toolbar">
            <Tabs label="Which jobs to show" value={filter} onChange={setFilter} tabs={FILTERS.map((f) => ({ ...f, count: jobs.filter((r) => matches(f.value, role, r)).length }))} />
          </div>
          {rows.length ? <JobTable rows={rows} role={role} /> : <p className="muted">No jobs match this filter.</p>}
        </>
      )}
    </>
  );
}

export default function JobsPage() {
  const { role } = useMember();
  if (role !== "client" && role !== "freelancer") return null; // The gate lets only these two in.
  return (
    <>
      <PageHead
        title="Your work"
        lead={role === "client" ? "Every job you've posted, and where the money in each one stands." : "Every job you've been hired for, and where the money in each one stands."}
        actions={
          role === "client" && (
            <Link className="btn" href="/jobs/new">
              Post a job
            </Link>
          )
        }
      />
      <GettingStarted />
      <Dashboard key={role} role={role} />
      <div style={{ marginTop: 64 }}>
        <WorkGuide />
      </div>
    </>
  );
}
