"use client";
import { useReadContract, useReadContracts } from "wagmi";
import type { Address } from "viem";
import { abis, useDeployment } from "@/lib/contracts";
import { fmtDate, short } from "@/lib/format";
import { ipfsUrl } from "@/lib/ipfs";
import { Badge } from "./ui";

export type Credential = { id: bigint; issuer: Address; holder: Address; skill: string; metadataURI: string; issuedAt: bigint; revoked: boolean };
type Row = { id: bigint; cred?: Credential; valid?: boolean };

/** A wallet's credentials, newest first, each with a live validity check. */
export function useCredentials(holder?: Address): { rows: Row[]; loading: boolean } {
  const { deployment } = useDeployment();
  const d = deployment!;
  const ids = useReadContract({ address: d.SkillChain, abi: abis.skillChain, functionName: "credentialsOf", args: [holder!], query: { enabled: !!holder } });
  const list = ids.data || [];
  const reads = useReadContracts({
    contracts: list.flatMap((id) => [
      { address: d.SkillChain, abi: abis.skillChain, functionName: "getCredential", args: [id] } as const,
      { address: d.SkillChain, abi: abis.skillChain, functionName: "verifyCredential", args: [id] } as const,
    ]),
  });
  const rows = list.map((id, i) => ({ id, cred: reads.data?.[i * 2]?.result as Credential | undefined, valid: reads.data?.[i * 2 + 1]?.result as boolean | undefined }));
  return { rows: rows.reverse(), loading: ids.isLoading };
}

/** One credential drawn as a certificate. */
export function Certificate({ cred, valid, showHolder, onRevoke }: { cred: Credential; valid?: boolean; showHolder?: boolean; onRevoke?: () => void }) {
  const bad = valid === false;
  return (
    <article className={`cert ${bad ? "revoked" : "signed"}`}>
      <div>
        <span className="faint">Credential #{String(cred.id)}</span>
        <strong>{cred.skill}</strong>
        <span className="muted">
          Issued by <span className="mono">{short(cred.issuer)}</span> on {fmtDate(cred.issuedAt)}
        </span>
        {showHolder && (
          <span className="muted">
            Held by <a className="mono" href={`/profile/${cred.holder}`}>{short(cred.holder)}</a>
          </span>
        )}
        <div className="row" style={{ marginTop: 8 }}>
          {valid !== undefined && <Badge tone={bad ? "err" : "paid"}>{!bad ? "Valid" : cred.revoked ? "Revoked by issuer" : "Issuer no longer approved"}</Badge>}
          {cred.metadataURI && (
            <a href={ipfsUrl(cred.metadataURI)} target="_blank" rel="noreferrer">
              View certificate
            </a>
          )}
          {onRevoke && (
            <button className="ghost small" onClick={onRevoke}>
              Revoke
            </button>
          )}
        </div>
      </div>
      <span className="seal" aria-hidden>
        {bad ? "×" : "✓"}
      </span>
    </article>
  );
}

/** Compact list for a profile's side column. */
export function CredentialList({ holder }: { holder: Address }) {
  const { rows } = useCredentials(holder);
  if (!rows.length) return <p className="muted" style={{ margin: 0 }}>No credentials yet.</p>;
  return (
    <div className="creds">
      {rows.map(({ id, cred, valid }) => (
        <div key={String(id)} className="cred">
          <div style={{ minWidth: 0 }}>
            <div className="cred-skill">{cred?.metadataURI ? <a href={ipfsUrl(cred.metadataURI)} target="_blank" rel="noreferrer">{cred.skill}</a> : cred?.skill}</div>
            <div className="faint">
              {fmtDate(cred?.issuedAt)} by <span className="mono">{short(cred?.issuer)}</span>
            </div>
          </div>
          {valid !== undefined && <Badge tone={valid ? "paid" : "err"}>{valid ? "Verified" : cred?.revoked ? "Revoked" : "Issuer removed"}</Badge>}
        </div>
      ))}
    </div>
  );
}
