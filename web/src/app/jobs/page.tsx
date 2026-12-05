"use client";
import Link from "next/link";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { abis, useDeployment } from "@/lib/contracts";
import { fmtUsdc, short } from "@/lib/format";
import { Badge, Card, RequireDeployment } from "@/components/ui";
import { JobTitle } from "@/components/JobTitle";

function JobTable({ ids, role }: { ids: readonly bigint[]; role: "client" | "freelancer" }) {
  const { deployment } = useDeployment();
  const { data } = useReadContracts({
    contracts: ids.map((id) => ({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "getJob", args: [id] }) as const),
  });
  if (ids.length === 0) return <p className="muted">No jobs yet.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Job</th>
          <th>{role === "client" ? "Freelancer" : "Client"}</th>
          <th>Total</th>
          <th>Paid out</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {[...ids].reverse().map((id, i) => {
          const job = data?.[ids.length - 1 - i]?.result;
          return (
            <tr key={String(id)}>
              <td>
                <Link href={`/jobs/${id}`}>
                  <JobTitle uri={job?.metadataURI} fallback={`Job #${id}`} />
                </Link>
              </td>
              <td className="mono">{short(role === "client" ? job?.freelancer : job?.client)}</td>
              <td>{fmtUsdc(job?.totalAmount)} USDC</td>
              <td>{fmtUsdc(job?.releasedAmount)} USDC</td>
              <td>{job && (job.openMilestones > 0 ? <Badge tone="accent">{job.openMilestones} open</Badge> : <Badge tone="ok">Closed</Badge>)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MyJobs() {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const asClient = useReadContract({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "jobsOfClient", args: [address!] });
  const asFreelancer = useReadContract({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "jobsOfFreelancer", args: [address!] });
  return (
    <>
      <Card title="Jobs you hired for" actions={<Link className="btn" href="/jobs/new">Post a job</Link>}>
        <JobTable ids={asClient.data || []} role="client" />
      </Card>
      <Card title="Jobs you're working on">
        <JobTable ids={asFreelancer.data || []} role="freelancer" />
      </Card>
    </>
  );
}

export default function JobsPage() {
  return (
    <>
      <h1>Jobs</h1>
      <p className="lead">Every job you&apos;re part of, as a client or a freelancer.</p>
      <RequireDeployment>
        <MyJobs />
      </RequireDeployment>
    </>
  );
}
