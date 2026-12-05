"use client";
import { useState } from "react";
import Link from "next/link";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { abis, DisputeStatus, useDeployment } from "@/lib/contracts";
import { fmtTime, fmtUsdc, toUsdc } from "@/lib/format";
import { useTx } from "@/lib/useTx";
import { Badge, Card, RequireDeployment, Status } from "@/components/ui";

function JurorPanel() {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const d = deployment!;
  const { run, busy, status } = useTx();
  const [amount, setAmount] = useState("100");
  const juror = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "jurors", args: [address!] });
  const minStake = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "minStake" });
  const fee = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "arbitrationFee" });
  const slash = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "slashBps" });
  const pool = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "poolSize" });
  const balance = useReadContract({ address: d.USDC, abi: abis.usdc, functionName: "balanceOf", args: [address!] });
  const [stake, locked] = juror.data || [0n, 0n];
  const value = toUsdc(amount || "0");

  return (
    <Card title="Your juror stake" actions={<Badge tone={stake - locked >= (minStake.data ?? 1n) ? "ok" : "warn"}>{stake - locked >= (minStake.data ?? 1n) ? "Eligible for selection" : "Not eligible yet"}</Badge>}>
      <div className="grid">
        <div>
          <div className="muted">Staked</div>
          <strong>{fmtUsdc(stake)} USDC</strong>
        </div>
        <div>
          <div className="muted">Locked in disputes</div>
          <strong>{fmtUsdc(locked)} USDC</strong>
        </div>
        <div>
          <div className="muted">Wallet</div>
          <strong>{fmtUsdc(balance.data)} USDC</strong>
        </div>
        <div>
          <div className="muted">Jurors in pool</div>
          <strong>{String(pool.data ?? "–")}</strong>
        </div>
      </div>
      <p className="muted">
        Each dispute locks {fmtUsdc(minStake.data)} USDC of your stake. Vote with the majority and you share the {fmtUsdc(fee.data)} USDC fee plus
        penalties; vote against it or fail to reveal and you lose {slash.data !== undefined ? Number(slash.data) / 100 : "–"}% of the locked amount.
      </p>
      <div className="row">
        <input type="number" min="0" style={{ width: 160 }} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <button
          disabled={busy || value === 0n}
          onClick={() =>
            run(
              [
                { label: "Approve USDC", args: { address: d.USDC, abi: abis.usdc, functionName: "approve", args: [d.DisputeResolver, value] } },
                { label: "Stake", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "stake", args: [value] } },
              ],
              "Staked."
            )
          }
        >
          Stake
        </button>
        <button className="secondary" disabled={busy || value === 0n || value > stake - locked} onClick={() => run([{ label: "Unstake", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "unstake", args: [value] } }], "Unstaked.")}>
          Unstake
        </button>
        {d.usdcIsMock && (
          <button className="secondary" disabled={busy} onClick={() => run([{ label: "Faucet", args: { address: d.USDC, abi: abis.usdc, functionName: "faucet", args: [address!, toUsdc("1000")] } }], "Got 1,000 test USDC.")}>
            Get 1,000 test USDC
          </button>
        )}
      </div>
      <Status status={status} />
    </Card>
  );
}

function DisputeList({ ids, empty }: { ids: bigint[]; empty: string }) {
  const { deployment } = useDeployment();
  const { data } = useReadContracts({
    contracts: ids.map((id) => ({ address: deployment!.DisputeResolver, abi: abis.resolver, functionName: "getDispute", args: [id] }) as const),
  });
  if (!ids.length) return <p className="muted">{empty}</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Dispute</th>
          <th>Job</th>
          <th>Amount</th>
          <th>Jurors</th>
          <th>Commit until</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {ids.map((id, i) => {
          const x = data?.[i]?.result;
          return (
            <tr key={String(id)}>
              <td>
                <Link href={`/disputes/${id}`}>#{String(id)}</Link>
              </td>
              <td>{x && <Link href={`/jobs/${x.jobId}`}>Job #{String(x.jobId)}, milestone {Number(x.milestoneIndex) + 1}</Link>}</td>
              <td>{fmtUsdc(x?.amount)} USDC</td>
              <td>{x?.jurorCount}</td>
              <td>{x?.commitDeadline ? fmtTime(x.commitDeadline) : "–"}</td>
              <td>{x && <Badge tone={x.status === 3 ? "ok" : x.status === 2 ? "warn" : "accent"}>{DisputeStatus[x.status]}</Badge>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Disputes() {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const mine = useReadContract({ address: deployment!.DisputeResolver, abi: abis.resolver, functionName: "disputesOfJuror", args: [address!] });
  const count = useReadContract({ address: deployment!.DisputeResolver, abi: abis.resolver, functionName: "disputeCount" });
  const n = Number(count.data ?? 0n);
  const recent = Array.from({ length: Math.min(n, 15) }, (_, i) => BigInt(n - i));
  return (
    <>
      <JurorPanel />
      <Card title="Disputes you've been drawn for">
        <DisputeList ids={[...(mine.data || [])].reverse()} empty="You haven't been drawn for a dispute yet." />
      </Card>
      <Card title="Recent disputes">
        <DisputeList ids={recent} empty="No disputes yet." />
      </Card>
    </>
  );
}

export default function DisputesPage() {
  return (
    <>
      <h1>Jury</h1>
      <p className="lead">Stake to join the jury pool. Jurors for each dispute are drawn at random with Chainlink VRF.</p>
      <RequireDeployment>
        <Disputes />
      </RequireDeployment>
    </>
  );
}
