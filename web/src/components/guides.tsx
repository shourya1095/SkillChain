"use client";
import { useState } from "react";
import { EscrowRail, statusLabel, statusTone } from "./EscrowRail";
import { Choices, Guide } from "./Guide";
import { Badge } from "./ui";
import { MilestoneStatus } from "@/lib/contracts";

const usdc = (n: number) => BigInt(n) * 1_000_000n;

/** Work page: one job from funding to the last payout, with a choice at the review step. */
export function WorkGuide() {
  const [step, setStep] = useState(0);
  const [outcome, setOutcome] = useState<"approve" | "quiet" | "dispute">("approve");
  const first = [0, 1, outcome === "dispute" ? 4 : 2, outcome === "dispute" ? 5 : 2][step];
  const rest = step === 3 ? 2 : 0;
  const milestones = [
    { name: "Design", amount: usdc(300), status: first },
    { name: "Build", amount: usdc(500), status: rest },
    { name: "Launch", amount: usdc(200), status: rest },
  ];
  const review = {
    approve: "The client is happy and approves. The design money goes straight to the freelancer.",
    quiet: "The client never answers. Once the review window ends, the payment can be released without them.",
    dispute: "The client disagrees. Only the design money is frozen while a jury decides. The other milestones are untouched.",
  };
  const story = [
    "The client locks all 1,000 USDC before any work starts. They only get it back if a deadline is missed, the freelancer returns it, or a jury says so.",
    "The freelancer finishes the design and sends a link or a file. The review window starts.",
    review[outcome],
    outcome === "dispute" ? "The jury settled the design milestone, and the rest was delivered and paid as normal." : "Every milestone goes the same way until the whole bar is green.",
  ];
  return (
    <Guide
      id="work"
      title="What happens in a job"
      intro="A job is a piece of work with its payment already set aside. It's split into milestones, and each one is delivered, checked and paid on its own."
      steps={[
        { title: "Money is locked", text: "The client funds every milestone up front." },
        { title: "Work is delivered", text: "The freelancer submits a milestone." },
        { title: "Client reviews", text: "Approve it, ignore it or dispute it." },
        { title: "Everyone is settled", text: "Repeat until every milestone is closed." },
      ]}
      step={step}
      onStep={setStep}
    >
      <div className="spread">
        <strong>Coffee shop website</strong>
        <span className="num muted">1,000 USDC</span>
      </div>
      <EscrowRail milestones={milestones} size="lg" />
      <div>
        {milestones.map((m) => (
          <div key={m.name} className="contract-row">
            <span>{m.name}</span>
            <span className="num muted">{Number(m.amount / 1_000000n)} USDC</span>
            <Badge tone={statusTone[MilestoneStatus[m.status]]}>{statusLabel[MilestoneStatus[m.status]]}</Badge>
          </div>
        ))}
      </div>
      {step === 2 && (
        <Choices
          label="What the client does"
          value={outcome}
          onChange={setOutcome}
          options={[
            { value: "approve", label: "Client approves" },
            { value: "quiet", label: "Client goes quiet" },
            { value: "dispute", label: "Client disputes" },
          ]}
        />
      )}
      <p className="guide-story">{story[step]}</p>
    </Guide>
  );
}

/** Post a job, before a wallet is connected: the job card fills in as the steps go by. */
export function PostJobGuide() {
  const [step, setStep] = useState(0);
  const [parts, setParts] = useState(3);
  const amounts = parts === 1 ? [900] : parts === 2 ? [400, 500] : [200, 300, 400];
  const story = [
    "Say what needs doing and what counts as finished. If there's ever a dispute, jurors read this first.",
    "You already know who you're hiring. Ask them for their wallet address, since that's where the money goes.",
    parts === 1 ? "One milestone means one big payment at the end. Splitting the job is safer for both of you." : "Smaller milestones mean less money at risk at any moment. Try a different split.",
    "Your wallet asks you twice: once to allow the amount, once to lock it. Then the job is live.",
  ];
  return (
    <Guide
      id="post"
      title="Four steps to a funded job"
      intro="Posting a job creates an agreement that holds the budget for you. The freelancer can see the money is there, and it only moves one milestone at a time."
      steps={[
        { title: "Describe the work", text: "A title, what's included and the skills needed." },
        { title: "Add your freelancer", text: "Paste their wallet address." },
        { title: "Split it into milestones", text: "Give each part an amount and a due date." },
        { title: "Lock the budget", text: "Confirm in your wallet." },
      ]}
      step={step}
      onStep={setStep}
    >
      <div>
        <strong className="draft-title">Coffee shop website</strong>
        <p className="muted" style={{ margin: "4px 0 0" }}>Five pages, mobile friendly, with an online menu the owner can edit.</p>
      </div>
      <div className={`draft-line ${step >= 1 ? "in" : ""}`}>
        <span className="faint">Freelancer</span>
        <span className="mono">{step >= 1 ? "0x7099…79C8" : "Not added yet"}</span>
      </div>
      <div className={`draft-line ${step >= 2 ? "in" : ""}`}>
        <span className="faint">Budget</span>
        <span className="num">{step >= 2 ? `900 USDC in ${parts} ${parts === 1 ? "milestone" : "milestones"}` : "Not split yet"}</span>
      </div>
      <div className={step === 3 ? "" : "rail-draft"}>
        <EscrowRail milestones={(step >= 2 ? amounts : [900]).map((a) => ({ amount: usdc(a), status: 0 }))} size="lg" />
      </div>
      {step === 2 && (
        <Choices
          label="Number of milestones"
          value={parts}
          onChange={setParts}
          options={[
            { value: 1, label: "1 milestone" },
            { value: 2, label: "2 milestones" },
            { value: 3, label: "3 milestones" },
          ]}
        />
      )}
      <p className="guide-story">{story[step]}</p>
    </Guide>
  );
}

type Side = "client" | "freelancer";
const CASES: { title: string; agreed: string; delivered: string; complaint: string; others: [Side, Side]; why: string }[] = [
  {
    title: "The logo that wasn't blue",
    agreed: "A logo in two colours, delivered as SVG and PNG.",
    delivered: "A green and black logo, in both formats, two days early.",
    complaint: "“I wanted blue.” The job never mentioned blue.",
    others: ["freelancer", "freelancer"],
    why: "The work matches what was agreed, so the other jurors sided with the freelancer.",
  },
  {
    title: "The missing checkout",
    agreed: "An online shop with a cart and a working checkout.",
    delivered: "A shop with a cart. The checkout button does nothing.",
    complaint: "“Customers can't pay.” The freelancer says checkout was extra.",
    others: ["client", "client"],
    why: "Checkout was written into the job, so the other jurors sided with the client.",
  },
];
const POOL = 15;
const YOU = 7;

/** Jury page: draw a jury, then vote on a practice case using the platform's default stake, fee and penalty. */
export function JuryGuide() {
  const [step, setStep] = useState(0);
  const [drawn, setDrawn] = useState<number[]>([]);
  const [which, setWhich] = useState(0);
  const [vote, setVote] = useState<Side | null>(null);
  const c = CASES[which];
  const won = vote === c.others[0];

  const draw = () => {
    const pool = Array.from({ length: POOL }, (_, i) => i);
    setDrawn(Array.from({ length: 3 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]));
  };
  const nextCase = () => {
    setWhich((which + 1) % CASES.length);
    setVote(null);
    setStep(2);
  };
  const name = (s: Side) => (s === "client" ? "Client" : "Freelancer");

  return (
    <Guide
      id="jury"
      title="Try being a juror"
      intro="When a client and freelancer can't agree on a milestone, three or five strangers decide who gets the money. Jurors put down a deposit, vote in secret, and get paid for siding with the majority."
      steps={[
        { title: "Stake USDC", text: "Your deposit puts you in the jury pool." },
        { title: "Get drawn", text: "Jurors are picked at random for each dispute." },
        { title: "Vote in secret", text: "Read the case and lock in a hidden vote." },
        { title: "Reveal and get paid", text: "Votes open, and the majority decides." },
      ]}
      step={step}
      onStep={setStep}
    >
      {step < 2 && (
        <>
          <div className="pool" role="img" aria-label={drawn.length && step === 1 ? `Three of ${POOL} jurors drawn${drawn.includes(YOU) ? ", including you" : ""}` : `A pool of ${POOL} jurors, including you`}>
            {Array.from({ length: POOL }, (_, i) => (
              <span key={i} className={`${i === YOU ? "you" : ""} ${step === 1 && drawn.includes(i) ? "drawn" : ""}`}>
                {i === YOU ? "You" : ""}
              </span>
            ))}
          </div>
          {step === 1 && (
            <div>
              <button type="button" className="small" onClick={draw}>
                {drawn.length ? "Draw again" : "Draw three jurors"}
              </button>
            </div>
          )}
          <p className="guide-story">
            {step === 0
              ? "Say you stake 100 USDC. It's still yours, and you can take it out whenever it isn't tied up in a dispute."
              : !drawn.length
                ? "Neither side gets to pick the jury. Try a draw."
                : drawn.includes(YOU)
                  ? "You're on the jury. 100 USDC of your stake is held until the case is settled."
                  : "Not you this time. Your stake stays free until you're picked."}
          </p>
        </>
      )}
      {step >= 2 && (
        <>
          <div>
            <strong>{c.title}</strong>
            <dl className="case">
              <dt>Agreed</dt>
              <dd>{c.agreed}</dd>
              <dt>Delivered</dt>
              <dd>{c.delivered}</dd>
              <dt>Dispute</dt>
              <dd>{c.complaint}</dd>
            </dl>
          </div>
          {step === 2 && (
            <Choices
              label="Who should get the money?"
              value={vote}
              onChange={setVote}
              options={[
                { value: "freelancer", label: "Pay the freelancer" },
                { value: "client", label: "Refund the client" },
              ]}
            />
          )}
          {vote && (
            <div className="ballots">
              {[vote, ...c.others].map((v, i) => (
                <div key={i} className={`ballot ${step === 3 ? v : ""}`}>
                  <span className="faint">{i === 0 ? "You" : `Juror ${i + 1}`}</span>
                  <strong>{step === 3 ? name(v) : "Sealed"}</strong>
                </div>
              ))}
            </div>
          )}
          {step === 2 && <p className="guide-story">{vote ? "Your vote is sealed, so nobody can copy it. You can still change your mind here." : "Who should get the money for this milestone?"}</p>}
          {step === 3 && !vote && (
            <div>
              <p className="guide-story">There&apos;s nothing to reveal yet.</p>
              <button type="button" className="small" onClick={() => setStep(2)}>
                Vote on the case
              </button>
            </div>
          )}
          {step === 3 && vote && (
            <div>
              <p className="guide-story">
                {c.why}{" "}
                {won
                  ? "You voted with them, so the three of you share the 20 USDC fee: about 6.67 USDC each."
                  : "You voted against them, so you lose 20 USDC of your stake. It's added to the 20 USDC fee and shared by the other two."}
              </p>
              <button type="button" className="secondary small" onClick={nextCase} style={{ marginTop: 12 }}>
                Try another case
              </button>
            </div>
          )}
        </>
      )}
    </Guide>
  );
}

/** Credentials page: a credential the reader names, followed from proof to verification. */
export function CredentialGuide() {
  const [step, setStep] = useState(0);
  const [skill, setSkill] = useState("");
  const [state, setState] = useState<"valid" | "revoked">("valid");
  const shown = skill.trim() || "Web design";
  const bad = step === 3 && state === "revoked";
  const story = [
    "Show an approved issuer, such as a school or a training company, that you have the skill. Give them your wallet address.",
    "The issuer signs the credential and sends it to your wallet. You can't write one for yourself, which is why clients can trust it.",
    "It shows up on your profile by itself. There's nothing to upload.",
    bad ? "The issuer took it back, so every check now says so." : "A client types in the credential's ID and sees who issued it, when, and whether it still counts.",
  ];
  return (
    <Guide
      id="credentials"
      title="How you earn a credential"
      intro="A credential is a certificate for one skill, issued to your wallet by someone SkillChain has approved. It helps a client trust you before they've worked with you."
      steps={[
        { title: "Prove your skill", text: "Share your work and wallet address with an issuer." },
        { title: "The issuer signs it", text: "They record the credential on the blockchain." },
        { title: "It joins your profile", text: "Clients see it before they hire you." },
        { title: "Anyone can check it", text: "Look it up by ID, any time." },
      ]}
      step={step}
      onStep={setStep}
    >
      <label>
        Type a skill you have
        <input value={skill} maxLength={28} onChange={(e) => setSkill(e.target.value)} placeholder="Web design" />
      </label>
      <div className={`cert ${step >= 1 ? "signed" : ""} ${bad ? "revoked" : ""}`}>
        <div>
          <span className="faint">{step >= 1 ? "Credential #12" : "Draft"}</span>
          <strong>{shown}</strong>
          <span className="muted">{step >= 1 ? "Issued by Pixel Academy" : "Waiting for an issuer"}</span>
          {step >= 2 && <span className="muted">On your profile</span>}
        </div>
        <span className="seal" aria-hidden>
          {step === 0 ? "" : bad ? "×" : "✓"}
        </span>
      </div>
      {step === 3 && (
        <Choices
          label="Credential state"
          value={state}
          onChange={setState}
          options={[
            { value: "valid", label: "Still valid" },
            { value: "revoked", label: "Taken back by issuer" },
          ]}
        />
      )}
      <p className="guide-story">{story[step]}</p>
    </Guide>
  );
}

/** Portfolio page, before a wallet is connected. */
export function ProfileGuide() {
  const [step, setStep] = useState(0);
  const [tab, setTab] = useState<"web" | "design" | "writing">("web");
  const who = {
    web: { name: "Asha", line: "Web developer for small shops", skills: ["React", "Shopify", "SEO"], project: "Bakery shop with online orders" },
    design: { name: "Leo", line: "Logos and brand kits", skills: ["Branding", "Figma", "Print"], project: "Rebrand for a cycling club" },
    writing: { name: "Mina", line: "Clear writing for technical products", skills: ["Docs", "Editing", "UX copy"], project: "Help centre for a payments app" },
  }[tab];
  const story = [
    "Start with your name and one line that says what you do and who for.",
    "List the skills a client would search for. Credentials you've earned appear beside them.",
    "Add a project or two, each with a picture and a link. One good example beats a long list.",
    "Publishing takes one transaction. Only your wallet can change the page after that.",
  ];
  return (
    <Guide
      id="profile"
      title="Build a page that wins work"
      intro="Your portfolio is what clients see before they send you a job. It's tied to your wallet, so your finished jobs and credentials show up on it too."
      steps={[
        { title: "Introduce yourself", text: "Name, headline and a photo." },
        { title: "List your skills", text: "What you want to be hired for." },
        { title: "Show past work", text: "Projects with pictures and links." },
        { title: "Publish", text: "Confirm once in your wallet." },
      ]}
      step={step}
      onStep={setStep}
    >
      <Choices
        label="Example freelancer"
        value={tab}
        onChange={setTab}
        options={[
          { value: "web", label: "Developer" },
          { value: "design", label: "Designer" },
          { value: "writing", label: "Writer" },
        ]}
      />
      <div className="mini-profile">
        <div className="row">
          <span className="avatar" aria-hidden>{who.name[0]}</span>
          <div>
            <strong>{who.name}</strong>
            <div className="muted">{who.line}</div>
          </div>
        </div>
        <div className={`chips reveal ${step >= 1 ? "in" : ""}`}>
          {who.skills.map((s) => (
            <span key={s} className="chip">{s}</span>
          ))}
        </div>
        <div className={`draft-line reveal ${step >= 2 ? "in" : ""}`}>
          <span>{who.project}</span>
          <span className="faint">View project</span>
        </div>
        <div className={`reveal ${step >= 3 ? "in" : ""}`}>
          <Badge tone="paid">Published</Badge>
        </div>
      </div>
      <p className="guide-story">{story[step]}</p>
    </Guide>
  );
}
