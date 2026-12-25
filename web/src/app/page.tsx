"use client";
import Link from "next/link";
import { useMember, type AccountRole } from "@/lib/account";
import { ChainBackground } from "@/components/ChainBackground";
import { EscrowRail, RailLegend, statusLabel } from "@/components/EscrowRail";
import { GettingStarted } from "@/components/GettingStarted";

// A sample job, shown as a contract: four milestones in four different states.
const sample = [
  { name: "Wireframes", amount: 300_000000n, status: 2 },
  { name: "Visual design", amount: 600_000000n, status: 2 },
  { name: "Front-end build", amount: 900_000000n, status: 1 },
  { name: "Launch support", amount: 400_000000n, status: 0 },
];
const MS = ["Funded", "Submitted", "Released"];
const tone: Record<string, string> = { Funded: "locked", Submitted: "locked", Released: "paid" };

const CTA: Record<AccountRole | "visitor", [href: string, label: string][]> = {
  visitor: [["/login?new=1", "Create an account"], ["/login", "Log in"]],
  client: [["/jobs/new", "Post a job"], ["/jobs", "See your work"]],
  freelancer: [["/jobs", "See your work"], ["/profile/edit", "Edit your portfolio"]],
  juror: [["/disputes", "See your cases"], ["/profile/edit", "Edit your profile"]],
};

export default function Home() {
  const { role } = useMember();
  const cta = CTA[role ?? "visitor"];
  const join = (as: AccountRole) =>
    !role && (
      <Link href={`/login?role=${as}`} style={{ display: "inline-block", marginTop: 12 }}>
        Join as a {as}
      </Link>
    );
  const total = sample.reduce((s, m) => s + m.amount, 0n);
  const paid = sample.filter((m) => m.status === 2).reduce((s, m) => s + m.amount, 0n);
  return (
    <>
      <ChainBackground />
      <section className="hero">
        <div className="calm">
          <h1>Get paid for every milestone you deliver.</h1>
          <p className="lead">
            Clients lock USDC in escrow before work starts. You get paid when they approve, or automatically if they go
            quiet. If you disagree, a jury of staked strangers, drawn at random, decides.
          </p>
          <div className="row">
            {cta.map(([href, label], i) => (
              <Link key={href} className={i ? "btn secondary" : "btn"} href={href}>
                {label}
              </Link>
            ))}
          </div>
        </div>

        <div className="contract" aria-label="Example job">
          <div className="contract-total">
            <div>
              <div className="faint">Landing page redesign</div>
              <strong className="num">2,200 USDC</strong>
            </div>
            <span className="faint num">
              {Number(paid / 1_000000n).toLocaleString()} of {Number(total / 1_000000n).toLocaleString()} paid
            </span>
          </div>
          <EscrowRail milestones={sample} size="lg" />
          <div style={{ marginTop: 18 }}>
            {sample.map((m) => (
              <div key={m.name} className="contract-row">
                <span>{m.name}</span>
                <span className="num muted">{Number(m.amount / 1_000000n).toLocaleString()} USDC</span>
                <span className={`badge ${tone[MS[m.status]]}`}>{statusLabel[MS[m.status]]}</span>
              </div>
            ))}
          </div>
          <RailLegend />
        </div>
      </section>

      <GettingStarted />

      <section className="roles calm">
        <div className="role client">
          <h3>Hiring</h3>
          <p>Split the work into milestones and fund them in one transaction.</p>
          <ul>
            <li>Approve each delivery, or dispute it during the review window.</li>
            <li>Missed deadlines can be refunded to you.</li>
          </ul>
          {join("client")}
        </div>
        <div className="role freelancer">
          <h3>Freelancing</h3>
          <p>See the money is locked before you start a single hour.</p>
          <ul>
            <li>Submit work as a link or an IPFS upload.</li>
            <li>If the client doesn&apos;t answer in time, your payment releases anyway.</li>
          </ul>
          {join("freelancer")}
        </div>
        <div className="role juror">
          <h3>Judging</h3>
          <p>Stake USDC to join the jury pool. Chainlink VRF picks three or five jurors per dispute.</p>
          <ul>
            <li>Commit a hidden vote, then reveal it.</li>
            <li>Side with the majority to earn the fee; vote against it and lose part of your stake.</li>
          </ul>
          {join("juror")}
        </div>
      </section>
    </>
  );
}
