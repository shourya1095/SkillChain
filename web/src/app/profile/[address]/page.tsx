"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { isAddress, type Address } from "viem";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { abis, useDeployment } from "@/lib/contracts";
import { fmtTime, fmtUsdc, sameAddr, short } from "@/lib/format";
import { fetchJson, ipfsUrl, type Portfolio } from "@/lib/ipfs";
import { Badge, Card, Notice, RequireDeployment } from "@/components/ui";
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
    <div className="grid">
      <div>
        <div className="muted">Jobs as freelancer</div>
        <strong>{ids.data?.length ?? "–"}</strong>
      </div>
      <div>
        <div className="muted">Completed</div>
        <strong>{done}</strong>
      </div>
      <div>
        <div className="muted">Paid through escrow</div>
        <strong>{fmtUsdc(earned)} USDC</strong>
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

  return (
    <>
      <Card>
        <div className="spread">
          <div className="row" style={{ gap: 16 }}>
            {pf?.avatar ? <img className="avatar" src={ipfsUrl(pf.avatar)} alt="" /> : <div className="avatar" />}
            <div>
              <h1 style={{ margin: 0 }}>{pf?.name || short(who)}</h1>
              {pf?.headline && <div className="muted">{pf.headline}</div>}
              <div className="mono muted">{who}</div>
            </div>
          </div>
          {mine && (
            <Link className="btn secondary" href="/profile/edit">
              Edit portfolio
            </Link>
          )}
        </div>
        {pf?.bio && <p style={{ whiteSpace: "pre-wrap" }}>{pf.bio}</p>}
        {pf?.skills?.length ? (
          <div className="chips">
            {pf.skills.map((s) => (
              <Badge key={s} tone="accent">
                {s}
              </Badge>
            ))}
          </div>
        ) : null}
        {pf?.links && (
          <div className="row" style={{ marginTop: 12 }}>
            {Object.entries(pf.links)
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <a key={k} href={v} target="_blank" rel="noreferrer noopener">
                  {k}
                </a>
              ))}
          </div>
        )}
        {cid.data ? (
          <p className="muted" style={{ fontSize: 13 }}>
            {cid.data.startsWith("data:") ? "Portfolio stored inline on-chain (IPFS not set up on this site)" : "Portfolio stored on IPFS"}{" "}
            <a href={ipfsUrl(cid.data)} target="_blank" rel="noreferrer" className="mono">
              {cid.data.startsWith("local:") ? "(local dev store)" : cid.data.startsWith("data:") ? "" : cid.data}
            </a>{" "}
            · updated {fmtTime(updated.data)}
          </p>
        ) : (
          <Notice>{mine ? "You haven't published a portfolio yet." : "No portfolio published yet."}</Notice>
        )}
        {cid.data && p.isFetched && !pf && <Notice kind="error">Couldn&apos;t load the portfolio from IPFS. The gateway may be slow; try again shortly.</Notice>}
      </Card>

      <Card title="Track record">
        <WorkStats who={who} />
      </Card>

      <Card title="Verified credentials">
        <CredentialList holder={who} />
      </Card>

      {pf?.projects?.length ? (
        <Card title="Projects">
          <div className="grid">
            {pf.projects.map((pr, i) => (
              <div key={i} className="card" style={{ background: "var(--panel-2)", margin: 0 }}>
                {pr.image && <img src={ipfsUrl(pr.image)} alt="" style={{ width: "100%", borderRadius: 8, marginBottom: 10 }} />}
                <h3>{pr.url ? <a href={pr.url} target="_blank" rel="noreferrer noopener">{pr.title}</a> : pr.title}</h3>
                {pr.description && <p className="muted" style={{ margin: 0 }}>{pr.description}</p>}
              </div>
            ))}
          </div>
        </Card>
      ) : null}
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
