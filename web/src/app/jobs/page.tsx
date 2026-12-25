"use client";
import { useState } from "react";
import Link from "next/link";
import { useAccount, useReadContract } from "wagmi";
import { abis, MilestoneStatus, useDeployment } from "@/lib/contracts";
import { fmtDate, fmtUsdc, short } from "@/lib/format";
import { isOpen, nextUp, useJobs, type JobRow, type Ms, type Role } from "@/lib/useJobs";
import { PageHead, RequireDeployment, Tabs, useBalances } from "@/components/ui";
import { EscrowRail } from "@/components/EscrowRail";
import { GettingStarted } from "@/components/GettingStarted";
import { useIsVisitor } from "@/components/Guide";
import { WorkGuide } from "@/components/guides";
import { JobTitle } from "@/components/JobTitle";

type Filter = "all" | "yours" | "active" | "done";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All jobs" },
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

function Dashboard() {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const { usdc } = useBalances();
  const asClient = useReadContract({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "jobsOfClient", args: [address!] });
  const asFreelancer = useReadContract({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "jobsOfFreelancer", args: [address!] });
  const hired = useJobs(asClient.data || []);
  const working = useJobs(asFreelancer.data || []);
  const [picked, setPicked] = useState<Role | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  const sum = (rows: JobRow[], pick: (m: Ms) => boolean) => rows.reduce((s, r) => s + r.milestones.filter(pick).reduce((a, m) => a + m.amount, 0n), 0n);
  const earned = working.reduce((s, r) => s + (r.job?.releasedAmount || 0n), 0n);
  const loading = asClient.isLoading || asFreelancer.isLoading;
  // Open on the side that has jobs, until the person picks one.
  const role: Role = picked ?? (!hired.length && working.length ? "freelancer" : "client");
  const all = role === "client" ? hired : working;
  const rows = all.filter((r) => matches(filter, role, r));

  return (
    <>
      <div className="stats">
        <div className="stat">
          <div className="faint">Wallet balance</div>
          <strong>{fmtUsdc(usdc)}</strong> <span className="faint">USDC</span>
        </div>
        <div className="stat">
          <div className="faint">You&apos;ve locked in escrow</div>
          <strong>{fmtUsdc(sum(hired, isOpen))}</strong> <span className="faint">USDC</span>
        </div>
        <div className="stat">
          <div className="faint">Locked for you</div>
          <strong>{fmtUsdc(sum(working, isOpen))}</strong> <span className="faint">USDC</span>
        </div>
        <div className="stat">
          <div className="faint">Earned so far</div>
          <strong>{fmtUsdc(earned)}</strong> <span className="faint">USDC</span>
        </div>
      </div>

      <div className="toolbar">
        <Tabs
          label="Which jobs to show"
          value={role}
          onChange={(r) => {
            setPicked(r);
            setFilter("all");
          }}
          tabs={[
            { value: "client", label: "Hiring", count: hired.length },
            { value: "freelancer", label: "Freelancing", count: working.length },
          ]}
        />
        {all.length > 0 && (
          <select aria-label="Filter jobs" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            {FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label} ({all.filter((r) => matches(f.value, role, r)).length})
              </option>
            ))}
          </select>
        )}
      </div>
      {loading ? (
        <p className="faint">Loading your jobs…</p>
      ) : !all.length ? (
        <Empty role={role} />
      ) : rows.length ? (
        <JobTable rows={rows} role={role} />
      ) : (
        <p className="muted">No jobs match this filter.</p>
      )}
    </>
  );
}

export default function JobsPage() {
  const { isConnected } = useAccount();
  const visitor = useIsVisitor();
  return (
    <>
      <PageHead
        title="Your work"
        lead="Every job you're part of, and where the money in each one stands."
        actions={
          <Link className="btn" href="/jobs/new">
            Post a job
          </Link>
        }
      />
      {isConnected && <GettingStarted />}
      {visitor && <WorkGuide />}
      <RequireDeployment what="see your jobs, balances and earnings">
        <Dashboard />
        <div style={{ marginTop: 64 }}>
          <WorkGuide />
        </div>
      </RequireDeployment>
    </>
  );
}
