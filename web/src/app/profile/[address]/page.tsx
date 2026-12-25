"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { isAddress, type Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { abis, useDeployment } from "@/lib/contracts";
import { ROLES } from "@/lib/account";
import { LINK_LABELS, fmtDate, fmtTime, fmtUsdc, sameAddr, short } from "@/lib/format";
import { fetchJson, ipfsUrl, type Portfolio } from "@/lib/ipfs";
import { isOpen, useJobs, type JobRow } from "@/lib/useJobs";
import { Badge, CopyButton, Notice } from "@/components/ui";
import { CredentialList, useCredentials } from "@/components/Credentials";
import { JobTitle } from "@/components/JobTitle";

/** Finished and running jobs, so a client can see a track record nobody can edit. */
function WorkHistory({ jobs }: { jobs: JobRow[] }) {
  return (
    <section>
      <h2 style={{ marginBottom: 8 }}>Work history</h2>
      {jobs.length === 0 && <p className="muted">No jobs yet. Every job paid through SkillChain is listed here automatically.</p>}
      {jobs.map(({ id, job, milestones }) => {
        const open = milestones.some(isOpen);
        return (
          <div key={String(id)} className="history-row">
            <div>
              <Link href={`/jobs/${id}`} className="title">
                <JobTitle uri={job?.metadataURI} fallback={`Job #${id}`} />
              </Link>
              <div className="faint">
                {fmtDate(job?.createdAt)}, for <span className="mono">{short(job?.client)}</span>
              </div>
            </div>
            <Badge tone={open ? "locked" : "paid"}>{open ? "In progress" : "Closed"}</Badge>
            <strong className="num">{fmtUsdc(job?.releasedAmount)} USDC paid</strong>
          </div>
        );
      })}
    </section>
  );
}

function ProfileView({ who }: { who: Address }) {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const d = deployment!;
  const cid = useReadContract({ address: d.ProfileRegistry, abi: abis.profiles, functionName: "portfolioOf", args: [who] });
  const updated = useReadContract({ address: d.ProfileRegistry, abi: abis.profiles, functionName: "updatedAt", args: [who] });
  const p = useQuery({ queryKey: ["ipfs", cid.data], queryFn: () => fetchJson<Portfolio>(cid.data), enabled: !!cid.data, staleTime: Infinity });
  const ids = useReadContract({ address: d.SkillEscrow, abi: abis.escrow, functionName: "jobsOfFreelancer", args: [who] });
  const jobs = useJobs(ids.data || []);
  const earned = jobs.reduce((s, j) => s + (j.job?.releasedAmount ?? 0n), 0n);
  const done = jobs.filter((j) => j.milestones.length > 0 && !j.milestones.some(isOpen) && (j.job?.releasedAmount ?? 0n) > 0n).length;
  const verified = useCredentials(who).rows.filter((c) => c.valid).length;
  const mine = sameAddr(address, who);
  const pf = p.data;

  const name = pf?.name || short(who);
  const links = Object.entries(pf?.links || {}).filter(([, v]) => v);

  return (
    <>
      <div className="page-head">
        <div className="profile-head">
          {pf?.avatar ? <img className="avatar" src={ipfsUrl(pf.avatar)} alt="" /> : <div className="avatar" aria-hidden>{(pf?.name || "?").slice(0, 1).toUpperCase()}</div>}
          <div style={{ flex: 1, minWidth: 220 }}>
            <h1>{name}</h1>
            {pf?.headline && <p className="lead" style={{ margin: "4px 0 6px" }}>{pf.headline}</p>}
            <div className="row" style={{ gap: 4 }}>
              <span className="mono faint">{short(who)}</span>
              <CopyButton text={who} label="Copy address" className="ghost small" />
              {pf?.role && pf.role in ROLES && <Badge tone="plain">{ROLES[pf.role].label}</Badge>}
            </div>
          </div>
          {mine && (
            <Link className="btn secondary" href="/profile/edit">
              Edit portfolio
            </Link>
          )}
        </div>
        <dl className="terms">
          <div><dt>Paid through escrow</dt><dd>{fmtUsdc(earned)} USDC</dd></div>
          <div><dt>Jobs taken</dt><dd>{ids.data?.length ?? "–"}</dd></div>
          <div><dt>Jobs completed</dt><dd>{done}</dd></div>
          <div><dt>Verified credentials</dt><dd>{verified}</dd></div>
        </dl>
      </div>

      <div className="split">
        <div>
          {!cid.data && (
            <div className="empty" style={{ marginBottom: 32 }}>
              <h3>{mine ? "Your portfolio is empty" : "No portfolio yet"}</h3>
              <p className="muted" style={{ marginBottom: mine ? undefined : 0 }}>
                {mine ? "Add a bio, skills and past projects. Clients see it before they hire you." : "This wallet hasn't published a portfolio."}
              </p>
              {mine && <Link className="btn" href="/profile/edit">Build your portfolio</Link>}
            </div>
          )}
          {cid.data && p.isFetched && !pf && <Notice kind="error">Couldn&apos;t load the portfolio from IPFS. The gateway may be slow; try again shortly.</Notice>}
          {pf?.bio && (
            <section>
              <h2 style={{ marginBottom: 12 }}>About</h2>
              <p style={{ whiteSpace: "pre-wrap" }}>{pf.bio}</p>
            </section>
          )}

          {pf?.projects?.length ? (
            <section>
              <h2 style={{ marginBottom: 16 }}>Projects</h2>
              <div className="grid">
                {pf.projects.map((pr, i) => (
                  <div key={i} className="panel" style={{ margin: 0 }}>
                    {pr.image && <img src={ipfsUrl(pr.image)} alt="" style={{ width: "100%", borderRadius: 6, marginBottom: 12 }} />}
                    <h3>{pr.url ? <a href={pr.url} target="_blank" rel="noreferrer noopener">{pr.title}</a> : pr.title}</h3>
                    {pr.description && <p className="muted" style={{ margin: "6px 0 0" }}>{pr.description}</p>}
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          <WorkHistory jobs={jobs} />
        </div>

        <aside>
          {pf?.skills?.length ? (
            <div className="panel">
              <h3 style={{ marginBottom: 14 }}>Skills</h3>
              <div className="chips">
                {pf.skills.map((s) => (
                  <span key={s} className="chip">{s}</span>
                ))}
              </div>
            </div>
          ) : null}
          <div className="panel">
            <h3 style={{ marginBottom: 14 }}>Verified credentials</h3>
            <CredentialList holder={who} />
          </div>
          {links.length > 0 && (
            <div className="panel">
              <h3 style={{ marginBottom: 10 }}>Links</h3>
              {links.map(([k, v]) => (
                <div key={k}>
                  <a href={v} target="_blank" rel="noreferrer noopener">
                    {LINK_LABELS[k] || k}
                  </a>
                </div>
              ))}
            </div>
          )}
          {cid.data && (
            <p className="faint" style={{ marginTop: 14 }}>
              {cid.data.startsWith("data:") ? "Stored inline on-chain." : cid.data.startsWith("local:") ? "Stored in the local dev store." : "Stored on IPFS."} Updated {fmtTime(updated.data)}.{" "}
              {!cid.data.startsWith("data:") && <a href={ipfsUrl(cid.data)} target="_blank" rel="noreferrer">View the raw file</a>}
            </p>
          )}
        </aside>
      </div>
    </>
  );
}

export default function ProfilePage() {
  const { address } = useParams<{ address: string }>();
  if (!isAddress(address)) return <Notice kind="error">That isn&apos;t a valid address.</Notice>;
  return <ProfileView who={address} />;
}
