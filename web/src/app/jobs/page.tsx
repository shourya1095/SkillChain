"use client";
import Link from "next/link";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { abis, MilestoneStatus, useDeployment } from "@/lib/contracts";
import { fmtUsdc, short } from "@/lib/format";
import { PageHead, RequireDeployment, useBalances } from "@/components/ui";
import { EscrowRail } from "@/components/EscrowRail";
import { GettingStarted } from "@/components/GettingStarted";
import { useIsVisitor } from "@/components/Guide";
import { WorkGuide } from "@/components/guides";
import { JobTitle } from "@/components/JobTitle";

type Role = "client" | "freelancer";
type Ms = { amount: bigint; status: number; deadline: bigint };
type JobData = { client: `0x${string}`; freelancer: `0x${string}`; totalAmount: bigint; releasedAmount: bigint; refundedAmount: bigint; metadataURI: string };

function useJobs(ids: readonly bigint[]) {
  const { deployment } = useDeployment();
  const jobs = useReadContracts({
    contracts: ids.map((id) => ({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "getJob", args: [id] }) as const),
  });
  const ms = useReadContracts({
    contracts: ids.map((id) => ({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "getMilestones", args: [id] }) as const),
  });
  return ids.map((id, i) => ({
    id,
    job: jobs.data?.[i]?.result as JobData | undefined,
    milestones: (ms.data?.[i]?.result as readonly Ms[] | undefined) || [],
  }));
}

/** What the viewer should do next on this job, if anything. */
function nextUp(role: Role, milestones: readonly Ms[]) {
  const st = milestones.map((m) => MilestoneStatus[m.status]);
  if (st.includes("Disputed")) return { tone: "disputed", text: "In dispute" };
  if (role === "client" && st.includes("Submitted")) return { tone: "locked", text: "Review delivery" };
  if (role === "freelancer" && st.includes("Funded")) return { tone: "locked", text: "Deliver next milestone" };
  if (role === "freelancer" && st.includes("Submitted")) return { tone: "plain", text: "Waiting for client" };
  if (role === "client" && st.includes("Funded")) return { tone: "plain", text: "Work in progress" };
  if (milestones.length) return { tone: "paid", text: "Complete" };
  return null;
}

function JobRows({ rows, role }: { rows: ReturnType<typeof useJobs>; role: Role }) {
  return (
    <div className="job-list">
      {[...rows].reverse().map(({ id, job, milestones }) => {
        const next = nextUp(role, milestones);
        const other = role === "client" ? job?.freelancer : job?.client;
        return (
          <Link key={String(id)} href={`/jobs/${id}`} className="job-row">
            <div>
              <div className="title">
                <JobTitle uri={job?.metadataURI} fallback={`Job #${id}`} />
              </div>
              <div className="faint">
                {role === "client" ? "Freelancer" : "Client"} <span className="mono">{short(other)}</span>
              </div>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              {milestones.length > 0 && <EscrowRail milestones={milestones} />}
              {next && <span className={`badge ${next.tone}`} style={{ alignSelf: "flex-start" }}>{next.text}</span>}
            </div>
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
  return (
    <div className="empty">
      <EscrowRail milestones={[{ amount: 1n, status: 0 }, { amount: 2n, status: 0 }, { amount: 1n, status: 0 }]} />
      {role === "client" ? (
        <>
          <h3>You haven&apos;t hired anyone yet</h3>
          <p className="muted">Post a job, split it into milestones, and lock the budget in escrow. The freelancer sees it straight away.</p>
          <Link className="btn" href="/jobs/new">
            Post a job
          </Link>
        </>
      ) : (
        <>
          <h3>No jobs to work on yet</h3>
          <p className="muted" style={{ marginBottom: 0 }}>
            When a client posts a job with your wallet address as the freelancer, it shows up here. Share your profile so they can find you.
          </p>
        </>
      )}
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

  const sum = (rows: typeof hired, pick: (m: Ms) => boolean) =>
    rows.reduce((s, r) => s + r.milestones.filter(pick).reduce((a, m) => a + m.amount, 0n), 0n);
  const isLocked = (m: Ms) => ["Funded", "Submitted", "Disputed"].includes(MilestoneStatus[m.status]);
  const lockedByMe = sum(hired, isLocked);
  const lockedForMe = sum(working, isLocked);
  const earned = working.reduce((s, r) => s + (r.job?.releasedAmount || 0n), 0n);
  const loading = asClient.isLoading || asFreelancer.isLoading;

  return (
    <>
      <div className="stats" style={{ marginBottom: 40 }}>
        <div className="stat">
          <div className="faint">Wallet balance</div>
          <strong>{fmtUsdc(usdc)}</strong> <span className="faint">USDC</span>
        </div>
        <div className="stat">
          <div className="faint">You&apos;ve locked in escrow</div>
          <strong>{fmtUsdc(lockedByMe)}</strong> <span className="faint">USDC</span>
        </div>
        <div className="stat">
          <div className="faint">Locked for you</div>
          <strong>{fmtUsdc(lockedForMe)}</strong> <span className="faint">USDC</span>
        </div>
        <div className="stat">
          <div className="faint">Earned so far</div>
          <strong>{fmtUsdc(earned)}</strong> <span className="faint">USDC</span>
        </div>
      </div>

      <section>
        <div className="panel-head">
          <h2>Jobs you hired for</h2>
          {hired.length > 0 && (
            <Link className="btn secondary small" href="/jobs/new">
              Post another job
            </Link>
          )}
        </div>
        {loading ? <p className="faint">Loading…</p> : hired.length ? <div className="panel" style={{ padding: "4px 20px" }}><JobRows rows={hired} role="client" /></div> : <Empty role="client" />}
      </section>

      <section>
        <div className="panel-head">
          <h2>Jobs you&apos;re working on</h2>
        </div>
        {loading ? <p className="faint">Loading…</p> : working.length ? <div className="panel" style={{ padding: "4px 20px" }}><JobRows rows={working} role="freelancer" /></div> : <Empty role="freelancer" />}
      </section>
    </>
  );
}

export default function JobsPage() {
  const { isConnected } = useAccount();
  const visitor = useIsVisitor();
  return (
    <>
      <PageHead title="Your work" lead="Every job you're part of, and where the money in each one stands." />
      {isConnected && <GettingStarted />}
      {visitor && <WorkGuide />}
      <RequireDeployment>
        <Dashboard />
      </RequireDeployment>
      {isConnected && (
        <div style={{ marginTop: 56 }}>
          <WorkGuide />
        </div>
      )}
    </>
  );
}
