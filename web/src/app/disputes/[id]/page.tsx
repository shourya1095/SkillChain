"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { encodePacked, keccak256, toHex } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { abis, DisputeStatus, Vote, useDeployment } from "@/lib/contracts";
import { fmtTime, fmtUsdc, sameAddr, short } from "@/lib/format";
import { ipfsUrl } from "@/lib/ipfs";
import { useTx } from "@/lib/useTx";
import { Badge, Card, Notice, RequireDeployment, Status } from "@/components/ui";
import { useJobMeta } from "@/components/JobTitle";

type Saved = { vote: number; salt: `0x${string}` };
const voteLabel = ["–", "Client", "Freelancer"];

function storageKey(chainId: number, id: bigint, juror: string) {
  return `skillchain:vote:${chainId}:${id}:${juror.toLowerCase()}`;
}

function DisputeView({ id }: { id: bigint }) {
  const { address } = useAccount();
  const { chainId, deployment } = useDeployment();
  const d = deployment!;
  const { run, busy, status } = useTx();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 15000);
    return () => clearInterval(t);
  }, []);

  const dq = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "getDispute", args: [id] });
  const jurors = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "getJurors", args: [id] });
  const me = useReadContract({ address: d.DisputeResolver, abi: abis.resolver, functionName: "jurorStates", args: [id, address!] });
  const x = dq.data;
  const ms = useReadContract({ address: d.SkillEscrow, abi: abis.escrow, functionName: "getMilestones", args: [x?.jobId ?? 0n], query: { enabled: !!x } });

  useEffect(() => {
    if (!address) return;
    const raw = localStorage.getItem(storageKey(chainId, id, address));
    setSaved(raw ? (JSON.parse(raw) as Saved) : null);
  }, [address, chainId, id]);

  if (!x || x.status === 0) return <p className="muted">{dq.isLoading ? "Loading…" : `Dispute #${id} doesn't exist on this chain.`}</p>;

  const [commitment, myVote, drawn] = me.data || [undefined, 0, false];
  const committed = !!commitment && commitment !== "0x0000000000000000000000000000000000000000000000000000000000000000";
  const voting = x.status === 2;
  const commitOpen = voting && now <= Number(x.commitDeadline);
  const revealOpen = voting && (now > Number(x.commitDeadline) || x.commits === x.jurorCount) && now <= Number(x.revealDeadline);
  const canFinalize = voting && (now > Number(x.revealDeadline) || x.reveals === x.jurorCount);
  const milestone = ms.data?.[Number(x.milestoneIndex)];
  // Phase of the dispute, for the stepper: 1 draw, 2 commit, 3 reveal, 4 settle, 5 settled.
  const phase = x.status === 1 ? 1 : x.status === 3 ? 5 : canFinalize ? 4 : revealOpen ? 3 : 2;
  const ph = (n: number) => (phase > n ? "done" : phase === n ? "active" : "");

  function commit(vote: number) {
    const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const hash = keccak256(encodePacked(["uint256", "address", "uint8", "bytes32"], [id, address!, vote, salt]));
    // Save before sending: without the salt the vote can't be revealed.
    const s = { vote, salt };
    localStorage.setItem(storageKey(chainId, id, address!), JSON.stringify(s));
    setSaved(s);
    run([{ label: "Commit vote", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "commitVote", args: [id, hash] } }], "Vote committed. Come back to reveal it once the commit window closes.");
  }

  return (
    <>
      <div className="page-head">
        <Link href="/disputes" className="faint">Jury</Link>
        <div className="spread" style={{ marginTop: 6 }}>
          <h1>Dispute #{String(id)}</h1>
          <Badge tone={x.status === 3 ? "paid" : "disputed"}>{DisputeStatus[x.status]}</Badge>
        </div>
        <p className="lead">
          {fmtUsdc(x.amount)} USDC on <Link href={`/jobs/${x.jobId}`}><CaseTitle jobId={x.jobId} index={Number(x.milestoneIndex)} /></Link>, opened by{" "}
          {sameAddr(x.opener, x.client) ? "the client" : "the freelancer"}.
        </p>
      </div>

      <div className="panel" style={{ marginBottom: 20 }}>
        <ol className="steps phases">
          <li className={ph(1)}>Draw {x.jurorCount} jurors</li>
          <li className={ph(2)}>
            Commit hidden votes
            {x.status >= 2 && <span className="faint">Until {fmtTime(x.commitDeadline)}</span>}
          </li>
          <li className={ph(3)}>
            Reveal votes
            {x.status >= 2 && <span className="faint">Until {fmtTime(x.revealDeadline)}</span>}
          </li>
          <li className={ph(4)}>Settle and pay out</li>
        </ol>
      </div>

      <Card title="The case">
        <div className="parties">
          <div className="party">
            <div className="faint">Client</div>
            <Link className="mono" href={`/profile/${x.client}`}>{short(x.client)}</Link>
          </div>
          <div className="party">
            <div className="faint">Freelancer</div>
            <Link className="mono" href={`/profile/${x.freelancer}`}>{short(x.freelancer)}</Link>
          </div>
          <div className="party">
            <div className="faint">Delivered work</div>
            {milestone?.deliverableURI ? (
              <a href={ipfsUrl(milestone.deliverableURI)} target="_blank" rel="noreferrer">
                Open the delivery
              </a>
            ) : (
              "Nothing delivered"
            )}
          </div>
        </div>
      </Card>

      <Card title="Voting">
        {x.status === 1 && (
          <>
            <p className="muted">
              Waiting for {d.vrfTestMode ? "randomness" : "Chainlink VRF"} to draw {x.jurorCount} jurors.
            </p>
            {d.vrfTestMode && x.requestId !== 0n && (
              <>
                <Notice>
                  This test deployment uses test-mode randomness instead of Chainlink VRF, so anyone can trigger the draw.
                </Notice>
                <button
                  disabled={busy}
                  onClick={() => run([{ label: "Draw jurors", args: { address: d.VRFCoordinator, abi: abis.testVrf, functionName: "fulfill", args: [x.requestId] } }], "Jurors drawn.")}
                >
                  Draw jurors
                </button>
              </>
            )}
            {x.requestId === 0n && (
              <button disabled={busy} onClick={() => run([{ label: "Redraw", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "redraw", args: [id] } }], "New draw requested.")}>
                Not enough jurors last time: request a new draw
              </button>
            )}
          </>
        )}
        {x.status >= 2 && (
          <>
            <p className="muted">
              {x.commits} of {x.jurorCount} jurors have committed, and {x.reveals} have revealed.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Juror</th>
                  <th>Vote</th>
                </tr>
              </thead>
              <tbody>
                {jurors.data?.map((j) => (
                  <JurorRow key={j} id={id} juror={j} resolver={d.DisputeResolver} you={sameAddr(j, address)} />
                ))}
              </tbody>
            </table>
          </>
        )}
        {x.status === 3 && (
          <Notice kind="ok">
            Ruling: {x.ruling === Vote.Client ? "the client gets the milestone back" : x.ruling === Vote.Freelancer ? "the freelancer is paid" : "split 50/50"} ({x.clientVotes} for the client, {x.freelancerVotes} for the freelancer).
          </Notice>
        )}
      </Card>

      {drawn && voting && (
        <Card title="Your vote">
          {commitOpen && !committed && (
            <>
              <p className="muted">Your vote stays hidden until you reveal it. The secret is saved in this browser, so reveal from the same browser.</p>
              <div className="row">
                <button disabled={busy} onClick={() => commit(Vote.Freelancer)}>
                  Pay the freelancer
                </button>
                <button disabled={busy} onClick={() => commit(Vote.Client)}>
                  Refund the client
                </button>
              </div>
            </>
          )}
          {committed && myVote === 0 && !revealOpen && <p className="muted">Committed{saved ? ` (${voteLabel[saved.vote]})` : ""}. Reveal opens when every juror has committed or at {fmtTime(x.commitDeadline)}.</p>}
          {committed && myVote === 0 && revealOpen && (
            saved ? (
              <button disabled={busy} onClick={() => run([{ label: "Reveal vote", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "revealVote", args: [id, saved.vote, saved.salt] } }], "Vote revealed.")}>
                Reveal my vote ({voteLabel[saved.vote]})
              </button>
            ) : (
              <Notice kind="error">This browser doesn&apos;t have the secret for your vote. Open the dispute in the browser you voted from.</Notice>
            )
          )}
          {myVote !== 0 && <p>You voted for the {voteLabel[myVote].toLowerCase()}.</p>}
          {!committed && !commitOpen && <Notice kind="error">The commit window closed before you voted.</Notice>}
        </Card>
      )}

      {canFinalize && (
        <button disabled={busy} onClick={() => run([{ label: "Finalize", args: { address: d.DisputeResolver, abi: abis.resolver, functionName: "finalize", args: [id] } }], "Dispute settled and funds paid out.")}>
          Settle the dispute
        </button>
      )}
      <Status status={status} />
    </>
  );
}

/** "Job title, milestone N" for the dispute header. */
function CaseTitle({ jobId, index }: { jobId: bigint; index: number }) {
  const { deployment } = useDeployment();
  const job = useReadContract({ address: deployment!.SkillEscrow, abi: abis.escrow, functionName: "getJob", args: [jobId] });
  const meta = useJobMeta(job.data?.metadataURI);
  const title = meta.data?.title || `Job #${jobId}`;
  const msTitle = (meta.data as { milestones?: { title?: string }[] } | undefined)?.milestones?.[index]?.title;
  return <>{title}, {msTitle ? `“${msTitle}”` : `milestone ${index + 1}`}</>;
}

function JurorRow({ id, juror, resolver, you }: { id: bigint; juror: `0x${string}`; resolver: `0x${string}`; you: boolean }) {
  const s = useReadContract({ address: resolver, abi: abis.resolver, functionName: "jurorStates", args: [id, juror] });
  const [commitment, vote] = s.data || [undefined, 0];
  const committed = !!commitment && /[1-9a-f]/.test(commitment.slice(2));
  return (
    <tr>
      <td>
        <Link className="mono" href={`/profile/${juror}`}>{short(juror)}</Link> {you && <Badge tone="locked">You</Badge>}
      </td>
      <td>{vote ? voteLabel[vote] : committed ? "Committed (hidden)" : "Not yet"}</td>
    </tr>
  );
}

export default function DisputePage() {
  const { id } = useParams<{ id: string }>();
  return (
    <RequireDeployment>
      <DisputeView id={BigInt(id)} />
    </RequireDeployment>
  );
}
