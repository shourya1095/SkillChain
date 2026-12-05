"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { isAddress, parseEventLogs, type Address } from "viem";
import { useAccount, useConfig, useReadContract } from "wagmi";
import { readContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useQueryClient } from "@tanstack/react-query";
import { abis, useDeployment } from "@/lib/contracts";
import { errMsg, fmtUsdc, toUsdc } from "@/lib/format";
import { uploadJson } from "@/lib/ipfs";
import { preflight, WALLET_HINT, withSlowHint } from "@/lib/preflight";
import { Card, Notice, RequireDeployment } from "@/components/ui";

type Row = { title: string; amount: string; due: string };

const inDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

function NewJobForm() {
  const router = useRouter();
  const config = useConfig();
  const qc = useQueryClient();
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const d = deployment!;

  const [freelancer, setFreelancer] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [skills, setSkills] = useState("");
  const [reviewDays, setReviewDays] = useState("3");
  const [rows, setRows] = useState<Row[]>([{ title: "First delivery", amount: "100", due: inDays(7) }]);
  const [status, setStatus] = useState<{ kind: "info" | "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const balance = useReadContract({ address: d.USDC, abi: abis.usdc, functionName: "balanceOf", args: [address!] });
  const fee = useReadContract({ address: d.SkillEscrow, abi: abis.escrow, functionName: "feeBps" });
  const total = rows.reduce((s, r) => s + toUsdc(r.amount || "0"), 0n);

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!isAddress(freelancer)) return setStatus({ kind: "error", text: "Enter the freelancer's wallet address." });
    if (!title.trim()) return setStatus({ kind: "error", text: "Give the job a title." });
    if (rows.some((r) => !(Number(r.amount) > 0) || !r.due)) return setStatus({ kind: "error", text: "Every milestone needs an amount and a due date." });
    if (freelancer.toLowerCase() === address?.toLowerCase()) return setStatus({ kind: "error", text: "The freelancer must be a different wallet from yours." });
    if (balance.data !== undefined && balance.data < total)
      return setStatus({
        kind: "error",
        text: `You have ${fmtUsdc(balance.data)} USDC but the job locks ${fmtUsdc(total)} USDC.${d.usdcIsMock ? " Click “+1,000 test USDC” at the top first." : ""}`,
      });
    setBusy(true);
    try {
      await preflight(config, address!);
      setStatus({ kind: "info", text: "Saving the job description to IPFS…" });
      const metadataURI = await uploadJson(
        `job-${title}`,
        {
          title: title.trim(),
          description: description.trim(),
          skills: skills.split(",").map((s) => s.trim()).filter(Boolean),
          milestones: rows.map((r) => ({ title: r.title, amount: r.amount, due: r.due })),
        }
      );
      const amounts = rows.map((r) => toUsdc(r.amount));
      // Deadline = end of the chosen day, local time.
      const deadlines = rows.map((r) => BigInt(Math.floor(new Date(`${r.due}T23:59:59`).getTime() / 1000)));

      const allowance = await readContract(config, { address: d.USDC, abi: abis.usdc, functionName: "allowance", args: [address!, d.SkillEscrow] });
      if (allowance < total) {
        setStatus({ kind: "info", text: "Approve USDC: confirm in your wallet…" });
        const h = await withSlowHint(writeContract(config, { address: d.USDC, abi: abis.usdc, functionName: "approve", args: [d.SkillEscrow, total] }), () =>
          setStatus({ kind: "info", text: `Approve USDC: still waiting for your wallet. ${WALLET_HINT}` })
        );
        await waitForTransactionReceipt(config, { hash: h });
      }
      setStatus({ kind: "info", text: "Fund the job: confirm in your wallet…" });
      const hash = await withSlowHint(
        writeContract(config, {
          address: d.SkillEscrow,
          abi: abis.escrow,
          functionName: "createJob",
          args: [freelancer as Address, d.USDC, amounts, deadlines, BigInt(Math.round(Number(reviewDays) * 86400)), metadataURI],
        }),
        () => setStatus({ kind: "info", text: `Fund the job: still waiting for your wallet. ${WALLET_HINT}` })
      );
      const receipt = await waitForTransactionReceipt(config, { hash });
      const [ev] = parseEventLogs({ abi: abis.escrow, eventName: "JobCreated", logs: receipt.logs });
      await qc.invalidateQueries();
      router.push(`/jobs/${ev.args.jobId}`);
    } catch (err) {
      setStatus({ kind: "error", text: errMsg(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <Card title="The job">
        <div className="stack">
          <label>
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Landing page for a coffee shop" />
          </label>
          <label>
            Description
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What needs doing, what counts as done" />
          </label>
          <label>
            Skills (comma separated)
            <input value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="React, Figma" />
          </label>
          <label>
            Freelancer wallet address
            <input value={freelancer} onChange={(e) => setFreelancer(e.target.value.trim())} placeholder="0x…" className="mono" />
          </label>
          <label>
            Review window (days you get to approve or dispute each delivery before it pays out automatically)
            <input type="number" min="1" max="30" step="1" value={reviewDays} onChange={(e) => setReviewDays(e.target.value)} />
          </label>
        </div>
      </Card>
      <Card
        title="Milestones"
        actions={
          <button type="button" className="secondary small" onClick={() => setRows([...rows, { title: "", amount: "", due: inDays(7 * (rows.length + 1)) }])} disabled={rows.length >= 20}>
            Add milestone
          </button>
        }
      >
        <table>
          <thead>
            <tr>
              <th>What&apos;s delivered</th>
              <th style={{ width: 140 }}>USDC</th>
              <th style={{ width: 170 }}>Due</th>
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <input value={r.title} onChange={(e) => setRow(i, { title: e.target.value })} placeholder={`Milestone ${i + 1}`} />
                </td>
                <td>
                  <input type="number" min="0" step="0.01" value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} />
                </td>
                <td>
                  <input type="date" value={r.due} min={inDays(0)} onChange={(e) => setRow(i, { due: e.target.value })} />
                </td>
                <td>
                  {rows.length > 1 && (
                    <button type="button" className="secondary small" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove">
                      ×
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="spread" style={{ marginTop: 14 }}>
          <div className="muted">
            Total to lock: <strong style={{ color: "var(--text)" }}>{fmtUsdc(total)} USDC</strong> · your balance {fmtUsdc(balance.data)} USDC
            {fee.data !== undefined && ` · platform fee ${Number(fee.data) / 100}% of each payout, paid by the freelancer`}
          </div>
          <button type="submit" disabled={busy}>
            {busy ? "Working…" : balance.data !== undefined && balance.data < total ? "Not enough USDC" : "Fund and post job"}
          </button>
        </div>
        {status && <Notice kind={status.kind}>{status.text}</Notice>}
      </Card>
    </form>
  );
}

export default function NewJobPage() {
  return (
    <>
      <h1>Post a job</h1>
      <p className="lead">Agree the scope with your freelancer first, then lock the payment for each milestone here.</p>
      <RequireDeployment>
        <NewJobForm />
      </RequireDeployment>
    </>
  );
}
