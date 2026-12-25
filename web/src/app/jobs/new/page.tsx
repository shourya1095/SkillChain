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
import { Card, Notice, PageHead, RequireDeployment } from "@/components/ui";
import { FormProgress, useIsVisitor } from "@/components/Guide";
import { PostJobGuide } from "@/components/guides";
import { EscrowRail } from "@/components/EscrowRail";

type Row = { title: string; amount: string; due: string };

const inDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

// Totals stay under the 1,000 test USDC the faucet gives out.
const EXAMPLES: { label: string; title: string; description: string; skills: string; rows: [string, string][] }[] = [
  {
    label: "Website",
    title: "Website for a coffee shop",
    description: "A five-page website with a menu the owner can edit.\n\nDone when: every page works on phones, the menu can be changed without a developer, and the site is live on our domain.",
    skills: "Web design, React",
    rows: [["Page designs", "150"], ["Working website", "400"], ["Launch on our domain", "150"]],
  },
  {
    label: "Logo",
    title: "Logo for a cycling club",
    description: "A logo that works on jerseys, stickers and social media.\n\nDone when: we have the final logo as SVG and PNG, in colour and in one colour.",
    skills: "Branding, Illustration",
    rows: [["Three first ideas", "80"], ["Final logo files", "170"]],
  },
  {
    label: "Articles",
    title: "Four articles for a finance blog",
    description: "Four articles of about 1,000 words each, on topics we agree together.\n\nDone when: each article is original, fact-checked with sources, and edited once after our notes.",
    skills: "Writing, Research",
    rows: [["Outlines for all four", "60"], ["Articles one and two", "170"], ["Articles three and four", "170"]],
  },
];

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
  // Examples are offered until something is typed, so they never overwrite real work.
  const [touched, setTouched] = useState(false);
  // Progress through the three things "Fund and post job" does: 0 not started, 1..3 working on that step, 4 done.
  const [step, setStep] = useState(0);
  const [failedAt, setFailedAt] = useState(0);

  const balance = useReadContract({ address: d.USDC, abi: abis.usdc, functionName: "balanceOf", args: [address!] });
  const fee = useReadContract({ address: d.SkillEscrow, abi: abis.escrow, functionName: "feeBps" });
  const total = rows.reduce((s, r) => s + toUsdc(r.amount || "0"), 0n);

  const setRow = (i: number, patch: Partial<Row>) => {
    setTouched(true);
    setRows(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  };
  const applyExample = (ex: (typeof EXAMPLES)[number]) => {
    setTitle(ex.title);
    setDescription(ex.description);
    setSkills(ex.skills);
    setRows(ex.rows.map(([title, amount], i) => ({ title, amount, due: inDays(7 * (i + 1)) })));
  };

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
    setFailedAt(0);
    let at = 1;
    try {
      await preflight(config, address!);
      setStep(1);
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

      at = 2;
      setStep(2);
      const allowance = await readContract(config, { address: d.USDC, abi: abis.usdc, functionName: "allowance", args: [address!, d.SkillEscrow] });
      if (allowance < total) {
        setStatus({ kind: "info", text: "Approve USDC: confirm in your wallet…" });
        const h = await withSlowHint(writeContract(config, { address: d.USDC, abi: abis.usdc, functionName: "approve", args: [d.SkillEscrow, total] }), () =>
          setStatus({ kind: "info", text: `Approve USDC: still waiting for your wallet. ${WALLET_HINT}` })
        );
        await waitForTransactionReceipt(config, { hash: h });
      }
      at = 3;
      setStep(3);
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
      setStep(4);
      await qc.invalidateQueries();
      router.push(`/jobs/${ev.args.jobId}`);
    } catch (err) {
      setFailedAt(at);
      setStatus({ kind: "error", text: errMsg(err) });
    } finally {
      setBusy(false);
    }
  }

  const short = balance.data !== undefined && balance.data < total;
  const preview = rows.map((r) => ({ amount: toUsdc(r.amount || "0") || 1n, status: 0 }));
  const stepState = (n: number) => (failedAt === n ? "failed" : step > n ? "done" : step === n ? "active" : "");

  return (
    <form onSubmit={submit} className="split">
      <FormProgress
        steps={[
          { label: "Describe the work", hint: "Title and what counts as done", done: !!title.trim() && !!description.trim(), target: "step-job" },
          { label: "Add your freelancer", hint: "Their wallet address", done: isAddress(freelancer) && freelancer.toLowerCase() !== address?.toLowerCase(), target: "step-freelancer" },
          { label: "Set the milestones", hint: "What, how much and by when", done: !!title.trim() && rows.every((r) => r.title.trim() && Number(r.amount) > 0 && r.due), target: "step-milestones" },
          { label: "Lock the budget", hint: "Confirm in your wallet", done: step === 4, target: "step-fund" },
        ]}
      />
      {!touched && (
        <div className="examples">
          <span>Start from an example:</span>
          {EXAMPLES.map((ex) => (
            <button key={ex.label} type="button" className="secondary small" onClick={() => applyExample(ex)}>
              {ex.label}
            </button>
          ))}
        </div>
      )}
      <div>
        <Card title="The job" id="step-job">
          <div className="stack">
            <label>
              Title
              <input value={title} onChange={(e) => { setTouched(true); setTitle(e.target.value); }} placeholder="Landing page for a coffee shop" />
            </label>
            <label>
              Description
              <span className="hint">What needs doing, and what counts as done. Jurors read this if there&apos;s a dispute.</span>
              <textarea value={description} onChange={(e) => { setTouched(true); setDescription(e.target.value); }} />
            </label>
            <label>
              Skills
              <span className="hint">Comma separated</span>
              <input value={skills} onChange={(e) => { setTouched(true); setSkills(e.target.value); }} placeholder="React, Figma" />
            </label>
            <label id="step-freelancer">
              Freelancer wallet address
              <span className="hint">Ask them for it. Payments go straight to this address.</span>
              <input value={freelancer} onChange={(e) => setFreelancer(e.target.value.trim())} placeholder="0x…" className="mono" />
            </label>
            <label>
              Review window in days
              <span className="hint">How long you get to approve or dispute each delivery. After that it pays out automatically.</span>
              <input type="number" min="1" max="30" step="1" value={reviewDays} onChange={(e) => setReviewDays(e.target.value)} style={{ maxWidth: 140 }} />
            </label>
          </div>
        </Card>
        <Card
          id="step-milestones"
          title="Milestones"
          actions={
            <button type="button" className="secondary small" onClick={() => { setTouched(true); setRows([...rows, { title: "", amount: "", due: inDays(7 * (rows.length + 1)) }]); }} disabled={rows.length >= 20}>
              Add milestone
            </button>
          }
        >
          <table className="ms-table">
            <thead>
              <tr>
                <th>What&apos;s delivered</th>
                <th style={{ width: 130 }}>USDC</th>
                <th style={{ width: 160 }}>Due</th>
                <th style={{ width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    <input value={r.title} onChange={(e) => setRow(i, { title: e.target.value })} placeholder={`Milestone ${i + 1}`} aria-label={`Milestone ${i + 1} title`} />
                  </td>
                  <td>
                    <input type="number" min="0" step="0.01" value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} aria-label={`Milestone ${i + 1} amount`} />
                  </td>
                  <td>
                    <input type="date" value={r.due} min={inDays(0)} onChange={(e) => setRow(i, { due: e.target.value })} aria-label={`Milestone ${i + 1} due date`} />
                  </td>
                  <td>
                    {rows.length > 1 && (
                      <button type="button" className="ghost small" onClick={() => { setTouched(true); setRows(rows.filter((_, j) => j !== i)); }} aria-label={`Remove milestone ${i + 1}`}>
                        ×
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <aside className="sticky" id="step-fund">
        <div className="contract">
          <div className="contract-total">
            <div>
              <div className="faint">Total to lock</div>
              <strong className="num">{fmtUsdc(total)} USDC</strong>
            </div>
            <span className="faint">
              {rows.length} milestone{rows.length === 1 ? "" : "s"}
            </span>
          </div>
          <EscrowRail milestones={preview} size="lg" />
          <p className="faint" style={{ marginTop: 14 }}>
            Your balance is {fmtUsdc(balance.data)} USDC.
            {fee.data !== undefined && ` The freelancer pays a ${Number(fee.data) / 100}% platform fee on each payout.`}
          </p>
          <ol className="steps" style={{ margin: "20px 0 8px" }}>
            <li className={stepState(1)}>
              Save the job description
              <span className="faint">Stored on IPFS so anyone can check it later.</span>
            </li>
            <li className={stepState(2)}>
              Approve USDC
              <span className="faint">Lets the escrow contract take exactly this amount.</span>
            </li>
            <li className={stepState(3)}>
              Lock the funds
              <span className="faint">The freelancer can see the money is there.</span>
            </li>
          </ol>
          <button type="submit" disabled={busy || short}>
            {busy ? "Working…" : short ? "Not enough USDC" : "Fund and post job"}
          </button>
          {short && d.usdcIsMock && <p className="faint" style={{ marginTop: 10, marginBottom: 0 }}>Use the +1,000 button at the top to mint test USDC.</p>}
          {status && <Notice kind={status.kind}>{status.text}</Notice>}
        </div>
      </aside>
    </form>
  );
}

export default function NewJobPage() {
  const visitor = useIsVisitor();
  return (
    <>
      <PageHead title="Post a job" lead="Agree the scope with your freelancer first, then lock the payment for each milestone here." />
      {visitor && <PostJobGuide />}
      <RequireDeployment>
        <NewJobForm />
      </RequireDeployment>
    </>
  );
}
