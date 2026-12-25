import { useReadContracts } from "wagmi";
import type { Address } from "viem";
import { abis, MilestoneStatus, useDeployment } from "./contracts";

export type Ms = { amount: bigint; status: number; deadline: bigint };
export type JobData = { client: Address; freelancer: Address; totalAmount: bigint; releasedAmount: bigint; refundedAmount: bigint; metadataURI: string; createdAt: bigint };
export type JobRow = { id: bigint; job?: JobData; milestones: readonly Ms[] };
export type Role = "client" | "freelancer";

/** Loads a set of jobs with their milestones, newest first. */
export function useJobs(ids: readonly bigint[]): JobRow[] {
  const { deployment } = useDeployment();
  const jobs = useReadContracts({
    contracts: ids.map((id) => ({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "getJob", args: [id] }) as const),
  });
  const ms = useReadContracts({
    contracts: ids.map((id) => ({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "getMilestones", args: [id] }) as const),
  });
  return ids
    .map((id, i) => ({
      id,
      job: jobs.data?.[i]?.result as JobData | undefined,
      milestones: (ms.data?.[i]?.result as readonly Ms[] | undefined) || [],
    }))
    .reverse();
}

export const isOpen = (m: Ms) => ["Funded", "Submitted", "Disputed"].includes(MilestoneStatus[m.status]);

/** Where a job stands for this person, and whether the next move is theirs. */
export function nextUp(role: Role, milestones: readonly Ms[]) {
  const st = milestones.map((m) => MilestoneStatus[m.status]);
  if (!milestones.length) return null;
  if (role === "client" && st.includes("Submitted")) return { tone: "locked", text: "Review delivery", yours: true };
  if (role === "freelancer" && st.includes("Funded")) return { tone: "locked", text: "Deliver next milestone", yours: true };
  if (st.includes("Disputed")) return { tone: "disputed", text: "In dispute", yours: false };
  if (role === "freelancer" && st.includes("Submitted")) return { tone: "plain", text: "Waiting for client", yours: false };
  if (role === "client" && st.includes("Funded")) return { tone: "plain", text: "Work in progress", yours: false };
  return { tone: "paid", text: "Complete", yours: false };
}
