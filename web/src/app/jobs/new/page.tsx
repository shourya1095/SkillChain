"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { isAddress, parseEventLogs, type Address } from "viem";
import { useAccount, useConfig, useReadContract } from "wagmi";
import { readContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { abis, useDeployment } from "@/lib/contracts";
import { errMsg, fmtDate, fmtUsdc, sameAddr, short, toUsdc } from "@/lib/format";
import { fetchJson, ipfsUrl, uploadJson, type Portfolio } from "@/lib/ipfs";
import { preflight, WALLET_HINT, withSlowHint } from "@/lib/preflight";
import { Notice, RequireDeployment, WalletButton } from "@/components/ui";
import { EscrowRail } from "@/components/EscrowRail";

type Row = { title: string; amount: string; due: string };
type Draft = { title: string; skills: string[]; description: string; freelancer: string; reviewDays: string; rows: Row[] };

const DRAFT_KEY = "skillchain:job-draft";
const MAX_SKILLS = 10;
const inDays = (d: number) => {
  const t = new Date(Date.now() + d * 86400000);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};
// Deadline = end of the chosen day, local time.
const endOfDay = (due: string) => Math.floor(new Date(`${due}T23:59:59`).getTime() / 1000);
const blank = (): Draft => ({ title: "", skills: [], description: "", freelancer: "", reviewDays: "3", rows: [{ title: "", amount: "", due: inDays(7) }] });

const SKILLS = ["Web design", "React", "Solidity", "Mobile apps", "Branding", "Illustration", "Copywriting", "Translation", "Video editing", "SEO", "Data analysis", "Smart contract audit"];

// Totals stay under the 1,000 test USDC the faucet gives out.
const EXAMPLES: { title: string; description: string; skills: string[]; rows: [string, string][] }[] = [
  {
    title: "Website for a coffee shop",
    description: "A five-page website with a menu the owner can edit.\n\nDone when: every page works on phones, the menu can be changed without a developer, and the site is live on our domain.",
    skills: ["Web design", "React"],
    rows: [["Page designs", "150"], ["Working website", "400"], ["Launch on our domain", "150"]],
  },
  {
    title: "Logo for a cycling club",
    description: "A logo that works on jerseys, stickers and social media.\n\nDone when: we have the final logo as SVG and PNG, in colour and in one colour.",
    skills: ["Branding", "Illustration"],
    rows: [["Three first ideas", "80"], ["Final logo files", "170"]],
  },
  {
    title: "Four articles for a finance blog",
    description: "Four articles of about 1,000 words each, on topics we agree together.\n\nDone when: each article is original, fact-checked with sources, and edited once after our notes.",
    skills: ["Copywriting", "SEO"],
    rows: [["Outlines for all four", "60"], ["Articles one and two", "170"], ["Articles three and four", "170"]],
  },
];

const STEPS = ["Title and skills", "Description", "Freelancer", "Milestones", "Review"];

/** What's missing on a step, in the words shown next to the Next button. */
function problem(step: number, d: Draft, me?: string): string | null {
  if (step === 0) return d.title.trim() ? null : "Give the job a title.";
  if (step === 1) return d.description.trim() ? null : "Describe the work. Jurors rely on this if there's a dispute.";
  if (step === 2) {
    if (!isAddress(d.freelancer)) return "Enter the freelancer's wallet address. It starts with 0x and has 42 characters.";
    return sameAddr(d.freelancer, me) ? "The freelancer must be a different wallet from yours." : null;
  }
  if (step === 3) {
    if (d.rows.some((r) => !(Number(r.amount) > 0) || !r.due)) return "Every milestone needs an amount and a due date.";
    if (d.rows.some((r) => r.due < inDays(0))) return "A due date is in the past.";
    const days = Number(d.reviewDays);
    return days >= 1 && days <= 30 ? null : "The review window must be between 1 and 30 days.";
  }
  return null;
}

function SkillPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState("");
  const has = (s: string) => value.some((v) => v.toLowerCase() === s.toLowerCase());
  const add = (raw: string) => {
    const s = raw.trim();
    if (s && !has(s) && value.length < MAX_SKILLS) onChange([...value, s]);
    setText("");
  };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label>
        Skills
        <span className="hint">Type one and press Enter, or pick below. Three to five is plenty.</span>
        <input
          value={text}
          onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text.trim()) {
              e.preventDefault();
              add(text);
            }
          }}
          onBlur={() => add(text)}
          placeholder="Add a skill"
          disabled={value.length >= MAX_SKILLS}
        />
      </label>
      {value.length > 0 && (
        <div className="chips">
          {value.map((s) => (
            <button key={s} type="button" className="tag on" onClick={() => onChange(value.filter((v) => v !== s))} aria-label={`Remove ${s}`}>
              {s} <span aria-hidden>×</span>
            </button>
          ))}
        </div>
      )}
      <div className="chips">
        {SKILLS.filter((s) => !has(s)).map((s) => (
          <button key={s} type="button" className="tag" onClick={() => add(s)} disabled={value.length >= MAX_SKILLS}>
            {s} <span aria-hidden>+</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Shows who an address belongs to, so a wrong paste is caught before money moves. */
function WhoIs({ address }: { address: Address }) {
  const { deployment } = useDeployment();
  const cid = useReadContract({ address: deployment!.ProfileRegistry, abi: abis.profiles, functionName: "portfolioOf", args: [address] });
  const p = useQuery({ queryKey: ["ipfs", cid.data], queryFn: () => fetchJson<Portfolio>(cid.data), enabled: !!cid.data, staleTime: Infinity });
  const pf = p.data;
  return (
    <div className="person">
      {pf?.avatar ? <img className="avatar" src={ipfsUrl(pf.avatar)} alt="" /> : <span className="avatar" aria-hidden>{(pf?.name || "?")[0].toUpperCase()}</span>}
      <div>
        <strong>{pf?.name || short(address)}</strong>
        <div className="muted">{pf?.headline || (cid.isLoading || p.isLoading ? "Looking up their profile…" : cid.data ? "This wallet has a profile." : "This wallet has no profile yet. Check the address with them.")}</div>
      </div>
      <Link href={`/profile/${address}`} target="_blank">
        View profile
      </Link>
    </div>
  );
}

function Screen({ title, help, children }: { title: string; help: ReactNode; children: ReactNode }) {
  return (
    <div className="wizard-screen">
      <div className="wizard-help">
        <h1>{title}</h1>
        {help}
      </div>
      <div className="wizard-form">{children}</div>
    </div>
  );
}

function ReviewRow({ label, onEdit, children }: { label: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="review-row">
      <div>
        <div className="faint">{label}</div>
        {children}
      </div>
      <button type="button" className="ghost small" onClick={onEdit} aria-label={`Edit ${label.toLowerCase()}`}>
        Edit
      </button>
    </div>
  );
}

function NewJob() {
  const router = useRouter();
  const config = useConfig();
  const qc = useQueryClient();
  const { address, isConnected } = useAccount();
  const { deployment } = useDeployment();
  const d = deployment!;

  const [draft, setDraft] = useState<Draft>(blank);
  const [loaded, setLoaded] = useState(false);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<{ kind: "info" | "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Progress through the three things "Fund and post job" does: 0 not started, 1..3 working on that step, 4 done.
  const [phase, setPhase] = useState(0);
  const [failedAt, setFailedAt] = useState(0);

  // The draft lives in this browser, so a reload or a wallet redirect doesn't lose it.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) setDraft({ ...blank(), ...(JSON.parse(raw) as Partial<Draft>) });
    } catch {
      // Unreadable or blocked storage: start with a blank job.
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Not saved, but the form still works.
    }
  }, [draft, loaded]);

  const set = (patch: Partial<Draft>) => {
    setError("");
    setDraft((x) => ({ ...x, ...patch }));
  };
  const setRow = (i: number, patch: Partial<Row>) => set({ rows: draft.rows.map((r, j) => (i === j ? { ...r, ...patch } : r)) });
  const go = (n: number) => {
    setError("");
    setStep(n);
    setReached((r) => Math.max(r, n));
    window.scrollTo({ top: 0 });
  };

  const balance = useReadContract({ address: d.USDC, abi: abis.usdc, functionName: "balanceOf", args: [address!], query: { enabled: !!address } });
  const fee = useReadContract({ address: d.SkillEscrow, abi: abis.escrow, functionName: "feeBps" });
  const amountOf = (r: Row) => {
    try {
      return toUsdc(r.amount || "0");
    } catch {
      return 0n; // Half-typed numbers such as "1e"
    }
  };
  const total = draft.rows.reduce((s, r) => s + amountOf(r), 0n);
  const feeAmount = fee.data === undefined ? undefined : (total * BigInt(fee.data)) / 10_000n;
  const short_ = isConnected && balance.data !== undefined && balance.data < total;
  const name = (r: Row, i: number) => r.title.trim() || `Milestone ${i + 1}`;
  const rail = draft.rows.map((r) => ({ amount: amountOf(r) || 1n, status: 0 }));
  const phaseState = (n: number) => (failedAt === n ? "failed" : phase > n ? "done" : phase === n ? "active" : "");
  const pristine = !draft.title && !draft.description;

  function next(e: React.FormEvent) {
    e.preventDefault();
    if (step < STEPS.length - 1) {
      const p = problem(step, draft, address);
      return p ? setError(p) : go(step + 1);
    }
    // A draft can come back with a date that has passed, so check every step again.
    const bad = STEPS.findIndex((_, i) => problem(i, draft, address));
    if (bad >= 0) {
      go(bad);
      return setError(problem(bad, draft, address)!);
    }
    fund();
  }

  async function fund() {
    setBusy(true);
    setFailedAt(0);
    let at = 1;
    try {
      await preflight(config, address!);
      setPhase(1);
      setStatus({ kind: "info", text: "Saving the job description to IPFS…" });
      const metadataURI = await uploadJson(`job-${draft.title}`, {
        title: draft.title.trim(),
        description: draft.description.trim(),
        skills: draft.skills,
        milestones: draft.rows.map((r, i) => ({ title: name(r, i), amount: r.amount, due: r.due })),
      });

      at = 2;
      setPhase(2);
      const allowance = await readContract(config, { address: d.USDC, abi: abis.usdc, functionName: "allowance", args: [address!, d.SkillEscrow] });
      if (allowance < total) {
        setStatus({ kind: "info", text: "Approve USDC: confirm in your wallet…" });
        const h = await withSlowHint(writeContract(config, { address: d.USDC, abi: abis.usdc, functionName: "approve", args: [d.SkillEscrow, total] }), () =>
          setStatus({ kind: "info", text: `Approve USDC: still waiting for your wallet. ${WALLET_HINT}` })
        );
        await waitForTransactionReceipt(config, { hash: h });
      }
      at = 3;
      setPhase(3);
      setStatus({ kind: "info", text: "Fund the job: confirm in your wallet…" });
      const hash = await withSlowHint(
        writeContract(config, {
          address: d.SkillEscrow,
          abi: abis.escrow,
          functionName: "createJob",
          args: [
            draft.freelancer as Address,
            d.USDC,
            draft.rows.map(amountOf),
            draft.rows.map((r) => BigInt(endOfDay(r.due))),
            BigInt(Math.round(Number(draft.reviewDays) * 86400)),
            metadataURI,
          ],
        }),
        () => setStatus({ kind: "info", text: `Fund the job: still waiting for your wallet. ${WALLET_HINT}` })
      );
      const receipt = await waitForTransactionReceipt(config, { hash });
      const [ev] = parseEventLogs({ abi: abis.escrow, eventName: "JobCreated", logs: receipt.logs });
      setPhase(4);
      setLoaded(false); // Stop saving, then drop the draft now that the job exists.
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // Nothing to clean up if storage is blocked.
      }
      await qc.invalidateQueries();
      router.push(`/jobs/${ev.args.jobId}`);
    } catch (err) {
      setFailedAt(at);
      setStatus({ kind: "error", text: errMsg(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={next} className="wizard" noValidate>
      <ol className="wizard-steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "active" : i < reached ? "done" : ""}>
            <button type="button" disabled={i > reached || busy} aria-current={i === step ? "step" : undefined} onClick={() => go(i)}>
              <span className="bar" aria-hidden />
              {s}
            </button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <Screen
          title="What do you need done?"
          help={
            <>
              <p>A clear title tells your freelancer exactly what they&apos;re agreeing to.</p>
              <p className="faint">Posting is for work you&apos;ve already agreed with someone. You&apos;ll add their wallet address in step 3.</p>
            </>
          }
        >
          <label>
            Job title
            <input value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={90} placeholder="Website for a coffee shop" autoFocus />
          </label>
          {pristine && (
            <div>
              <div className="faint">Or start from an example and change what you like</div>
              <div className="example-list">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex.title}
                    type="button"
                    onClick={() => set({ title: ex.title, description: ex.description, skills: ex.skills, rows: ex.rows.map(([title, amount], i) => ({ title, amount, due: inDays(7 * (i + 1)) })) })}
                  >
                    <strong>{ex.title}</strong>
                    <span className="num faint">
                      {ex.rows.reduce((s, r) => s + Number(r[1]), 0)} USDC in {ex.rows.length} milestones
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <SkillPicker value={draft.skills} onChange={(skills) => set({ skills })} />
        </Screen>
      )}

      {step === 1 && (
        <Screen
          title="Describe the work"
          help={
            <>
              <p>Good descriptions cover:</p>
              <ul>
                <li>What will be delivered, and in what format</li>
                <li>What counts as finished</li>
                <li>What isn&apos;t included</li>
              </ul>
              <p className="faint">If you and the freelancer ever disagree, jurors decide from this text, so write down anything that matters to you.</p>
            </>
          }
        >
          <label>
            Description
            <textarea value={draft.description} onChange={(e) => set({ description: e.target.value })} rows={12} placeholder={"What you need…\n\nDone when: …"} autoFocus />
          </label>
        </Screen>
      )}

      {step === 2 && (
        <Screen
          title="Who's doing the work?"
          help={
            <>
              <p>Ask your freelancer for the wallet address they want to be paid to.</p>
              <p className="faint">Payments go straight to this address and can&apos;t be redirected later, so check it with them.</p>
            </>
          }
        >
          <label>
            Freelancer&apos;s wallet address
            <input value={draft.freelancer} onChange={(e) => set({ freelancer: e.target.value.trim() })} placeholder="0x…" className="mono" autoFocus spellCheck={false} />
          </label>
          {isAddress(draft.freelancer) && <WhoIs address={draft.freelancer} />}
        </Screen>
      )}

      {step === 3 && (
        <Screen
          title="Set the milestones"
          help={
            <>
              <p>Split the job into parts you can check and pay for one at a time.</p>
              <div className="contract" style={{ padding: 20, marginTop: 20 }}>
                <div className="faint">Total to lock</div>
                <strong className="total num">{fmtUsdc(total)} USDC</strong>
                <EscrowRail milestones={rail} size="lg" />
                {feeAmount !== undefined && total > 0n && (
                  <p className="faint" style={{ margin: "12px 0 0" }}>
                    Your freelancer receives {fmtUsdc(total - feeAmount)} USDC after the {Number(fee.data) / 100}% platform fee.
                  </p>
                )}
              </div>
            </>
          }
        >
          <div className="ms-edit">
            {draft.rows.map((r, i) => (
              <fieldset key={i}>
                <legend>Milestone {i + 1}</legend>
                <label className="wide">
                  What&apos;s delivered
                  <input value={r.title} onChange={(e) => setRow(i, { title: e.target.value })} placeholder={i ? "Final files" : "First draft"} />
                </label>
                <label>
                  Amount in USDC
                  <input type="number" inputMode="decimal" min="0" step="0.01" value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} />
                </label>
                <label>
                  Due
                  <input type="date" value={r.due} min={inDays(0)} onChange={(e) => setRow(i, { due: e.target.value })} />
                </label>
                {draft.rows.length > 1 && (
                  <button type="button" className="ghost small" onClick={() => set({ rows: draft.rows.filter((_, j) => j !== i) })} aria-label={`Remove milestone ${i + 1}`}>
                    Remove
                  </button>
                )}
              </fieldset>
            ))}
            <button type="button" className="secondary" disabled={draft.rows.length >= 20} onClick={() => set({ rows: [...draft.rows, { title: "", amount: "", due: inDays(7 * (draft.rows.length + 1)) }] })}>
              Add a milestone
            </button>
          </div>
          <label>
            Days to review each delivery
            <span className="hint">You can approve or dispute during this window. After that, the payment can be released without you.</span>
            <input type="number" min="1" max="30" step="1" value={draft.reviewDays} onChange={(e) => set({ reviewDays: e.target.value })} style={{ maxWidth: 120 }} />
          </label>
        </Screen>
      )}

      {step === 4 && (
        <div className="split">
          <div>
            <h1 style={{ marginBottom: 20 }}>Review and fund</h1>
            <div className="panel review">
              <ReviewRow label="Title and skills" onEdit={() => go(0)}>
                <h2>{draft.title}</h2>
                {draft.skills.length > 0 && (
                  <div className="chips" style={{ marginTop: 10 }}>
                    {draft.skills.map((s) => (
                      <span key={s} className="chip">{s}</span>
                    ))}
                  </div>
                )}
              </ReviewRow>
              <ReviewRow label="Description" onEdit={() => go(1)}>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{draft.description}</p>
              </ReviewRow>
              <ReviewRow label="Freelancer" onEdit={() => go(2)}>
                <span className="mono">{draft.freelancer}</span>
              </ReviewRow>
              <ReviewRow label="Milestones" onEdit={() => go(3)}>
                {draft.rows.map((r, i) => (
                  <div key={i} className="contract-row">
                    <span>{name(r, i)}</span>
                    <span className="muted">Due {fmtDate(endOfDay(r.due))}</span>
                    <strong className="num">{fmtUsdc(amountOf(r))} USDC</strong>
                  </div>
                ))}
                <div className="faint">You get {draft.reviewDays} days to review each delivery.</div>
              </ReviewRow>
            </div>
          </div>
          <aside className="sticky">
            <div className="contract">
              <div className="faint">You lock today</div>
              <strong className="total num">{fmtUsdc(total)} USDC</strong>
              <EscrowRail milestones={rail} size="lg" />
              {isConnected && (
                <p className="faint" style={{ margin: "14px 0 0" }}>
                  Your balance is {fmtUsdc(balance.data)} USDC.
                </p>
              )}
              <ol className="steps" style={{ margin: "20px 0 8px" }}>
                <li className={phaseState(1)}>
                  Save the job description
                  <span className="faint">Stored on IPFS so anyone can check it later.</span>
                </li>
                <li className={phaseState(2)}>
                  Approve USDC
                  <span className="faint">Lets the escrow contract take exactly this amount.</span>
                </li>
                <li className={phaseState(3)}>
                  Lock the funds
                  <span className="faint">The freelancer can see the money is there.</span>
                </li>
              </ol>
              {isConnected ? (
                <button type="submit" className="solid" disabled={busy || short_}>
                  {busy ? "Working…" : short_ ? "Not enough USDC" : "Fund and post job"}
                </button>
              ) : (
                <>
                  <WalletButton className="solid" label="Connect wallet to post" />
                  <p className="faint" style={{ margin: "10px 0 0" }}>Your draft is saved in this browser.</p>
                </>
              )}
              {short_ && d.usdcIsMock && <p className="faint" style={{ margin: "10px 0 0" }}>Use the +1,000 button at the top to mint test USDC.</p>}
              {status && <Notice kind={status.kind}>{status.text}</Notice>}
            </div>
          </aside>
        </div>
      )}

      <div className={`wizard-foot ${step === STEPS.length - 1 ? "last" : ""}`}>
        <button type="button" className="secondary" disabled={step === 0 || busy} onClick={() => go(step - 1)}>
          Back
        </button>
        {error && <span className="field-error" role="alert">{error}</span>}
        {step < STEPS.length - 1 && (
          <button type="submit" className="solid">
            Next: {STEPS[step + 1].toLowerCase()}
          </button>
        )}
      </div>
    </form>
  );
}

export default function NewJobPage() {
  return (
    <RequireDeployment readOnly>
      <NewJob />
    </RequireDeployment>
  );
}
