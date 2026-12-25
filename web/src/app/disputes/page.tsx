"use client";
import { useState } from "react";
import Link from "next/link";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { abis, DisputeStatus, useDeployment } from "@/lib/contracts";
import { fmtTime, fmtUsdc, toUsdc } from "@/lib/format";
import { useTx } from "@/lib/useTx";
import { JuryGuide } from "@/components/guides";
import { Badge, Card, PageHead, RequireDeployment, Status } from "@/components/ui";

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

  const free = stake - locked;
  const eligible = free >= (minStake.data ?? 1n);

  return (
    <section className="split" style={{ marginTop: 0 }}>
      <div>
        <div className="stats">
          <div className="stat">
            <div className="faint">Your stake</div>
            <strong>{fmtUsdc(stake)}</strong> <span className="faint">USDC</span>
          </div>
          <div className="stat">
            <div className="faint">Locked in disputes</div>
            <strong>{fmtUsdc(locked)}</strong> <span className="faint">USDC</span>
          </div>
          <div className="stat">
            <div className="faint">Jurors in the pool</div>
            <strong>{String(pool.data ?? "–")}</strong>
          </div>
        </div>
        <div className="panel" style={{ marginTop: 20 }}>
          <h3>How juror pay works</h3>
          <ol className="steps" style={{ marginTop: 16 }}>
            <li>
              Each dispute you&apos;re drawn for locks {fmtUsdc(minStake.data)} USDC of your stake.
            </li>
            <li>
              Read the job and the delivered work, then commit a hidden vote.
            </li>
            <li>
              Reveal your vote once commits close.
            </li>
            <li>
              Vote with the majority and share the {fmtUsdc(fee.data)} USDC fee plus penalties. Vote against it, or don&apos;t reveal, and lose{" "}
              {slash.data !== undefined ? Number(slash.data) / 100 : "–"}% of the locked amount.
            </li>
          </ol>
        </div>
      </div>

      <aside className="panel">
        <div className="panel-head">
          <h3>Stake USDC</h3>
          <Badge tone={eligible ? "paid" : "plain"}>{eligible ? "Eligible for selection" : "Not eligible yet"}</Badge>
        </div>
        <label>
          Amount
          <span className="hint">Wallet balance {fmtUsdc(balance.data)} USDC</span>
          <input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <div className="row" style={{ marginTop: 14 }}>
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
          <button className="secondary" disabled={busy || value === 0n || value > free} onClick={() => run([{ label: "Unstake", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "unstake", args: [value] } }], "Unstaked.")}>
            Unstake
          </button>
        </div>
        <Status status={status} />
      </aside>
    </section>
  );
}

function DisputeList({ ids, empty }: { ids: bigint[]; empty: string }) {
  const { deployment } = useDeployment();
  const { data } = useReadContracts({
    contracts: ids.map((id) => ({ address: deployment!.DisputeResolver, abi: abis.resolver, functionName: "getDispute", args: [id] }) as const),
  });
  if (!ids.length) return <p className="muted" style={{ marginBottom: 0 }}>{empty}</p>;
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
              <td>{x && <Badge tone={x.status === 3 ? "paid" : "disputed"}>{DisputeStatus[x.status]}</Badge>}</td>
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
      <div style={{ height: 40 }} />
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
      <PageHead title="Jury" lead="Stake USDC to join the jury pool. When a job is disputed, Chainlink VRF draws its jurors at random from the pool." />
      <JuryGuide />
      <RequireDeployment>
        <Disputes />
      </RequireDeployment>
    </>
  );
}
