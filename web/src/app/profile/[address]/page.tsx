"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { isAddress, type Address } from "viem";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { abis, useDeployment } from "@/lib/contracts";
import { fmtTime, fmtUsdc, sameAddr, short } from "@/lib/format";
import { fetchJson, ipfsUrl, type Portfolio } from "@/lib/ipfs";
import { Notice, RequireDeployment } from "@/components/ui";
import { CredentialList } from "@/components/Credentials";

function WorkStats({ who }: { who: Address }) {
  const { deployment } = useDeployment();
  const d = deployment!;
  const ids = useReadContract({ address: d.SkillEscrow, abi: abis.escrow, functionName: "jobsOfFreelancer", args: [who] });
  const jobs = useReadContracts({
    contracts: (ids.data || []).map((id) => ({ address: d.SkillEscrow, abi: abis.escrow, functionName: "getJob", args: [id] }) as const),
  });
  const list = jobs.data?.map((r) => r.result).filter(Boolean) || [];
  const earned = list.reduce((s, j) => s + (j?.releasedAmount ?? 0n), 0n);
  const done = list.filter((j) => j && j.openMilestones === 0 && j.releasedAmount > 0n).length;
  return (
    <div className="stats compact">
      <div className="stat">
        <div className="faint">Jobs taken</div>
        <strong>{ids.data?.length ?? "–"}</strong>
      </div>
      <div className="stat">
        <div className="faint">Completed</div>
        <strong>{done}</strong>
      </div>
      <div className="stat">
        <div className="faint">Paid through escrow</div>
        <strong>{fmtUsdc(earned)}</strong> <span className="faint">USDC</span>
      </div>
    </div>
  );
}

function ProfileView({ who }: { who: Address }) {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const d = deployment!;
  const cid = useReadContract({ address: d.ProfileRegistry, abi: abis.profiles, functionName: "portfolioOf", args: [who] });
  const updated = useReadContract({ address: d.ProfileRegistry, abi: abis.profiles, functionName: "updatedAt", args: [who] });
  const p = useQuery({ queryKey: ["ipfs", cid.data], queryFn: () => fetchJson<Portfolio>(cid.data), enabled: !!cid.data, staleTime: Infinity });
  const mine = sameAddr(address, who);
  const pf = p.data;

  const name = pf?.name || short(who);
  const links = Object.entries(pf?.links || {}).filter(([, v]) => v);

  return (
    <>
      <div className="page-head profile-head">
        {pf?.avatar ? <img className="avatar" src={ipfsUrl(pf.avatar)} alt="" /> : <div className="avatar" aria-hidden>{(pf?.name || "?").slice(0, 1).toUpperCase()}</div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{name}</h1>
          {pf?.headline && <p className="lead" style={{ marginTop: 4, marginBottom: 6 }}>{pf.headline}</p>}
          <div className="mono faint">{who}</div>
        </div>
        {mine && (
          <Link className="btn secondary" href="/profile/edit">
            Edit portfolio
          </Link>
        )}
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
          {pf?.bio && <p style={{ whiteSpace: "pre-wrap", fontSize: "1.05rem" }}>{pf.bio}</p>}
          {pf?.skills?.length ? (
            <div className="chips" style={{ marginBottom: 16 }}>
              {pf.skills.map((s) => (
                <span key={s} className="chip">{s}</span>
              ))}
            </div>
          ) : null}
          {links.length > 0 && (
            <div className="row" style={{ marginBottom: 8 }}>
              {links.map(([k, v]) => (
                <a key={k} href={v} target="_blank" rel="noreferrer noopener" style={{ textTransform: "capitalize" }}>
                  {k}
                </a>
              ))}
            </div>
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
        </div>

        <aside>
          <WorkStats who={who} />
          <div className="panel" style={{ marginTop: 20 }}>
            <h3 style={{ marginBottom: 14 }}>Verified credentials</h3>
            <CredentialList holder={who} />
          </div>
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
  return (
    <RequireDeployment readOnly>
      <ProfileView who={address} />
    </RequireDeployment>
  );
}
