"use client";
import { useReadContract, useReadContracts } from "wagmi";
import type { Address } from "viem";
import { abis, useDeployment } from "@/lib/contracts";
import { fmtTime, short } from "@/lib/format";
import { ipfsUrl } from "@/lib/ipfs";
import { Badge } from "./ui";

/** Lists a holder's SkillChain credentials with a live verification badge. */
export function CredentialList({ holder, onRevoke, revoker }: { holder: Address; onRevoke?: (id: bigint) => void; revoker?: Address }) {
  const { deployment } = useDeployment();
  const d = deployment!;
  const ids = useReadContract({ address: d.SkillChain, abi: abis.skillChain, functionName: "credentialsOf", args: [holder] });
  const list = ids.data || [];
  const creds = useReadContracts({
    contracts: list.flatMap((id) => [
      { address: d.SkillChain, abi: abis.skillChain, functionName: "getCredential", args: [id] } as const,
      { address: d.SkillChain, abi: abis.skillChain, functionName: "verifyCredential", args: [id] } as const,
    ]),
  });
  if (!list.length) return <p className="muted" style={{ margin: 0 }}>No credentials yet.</p>;
  return (
    <div className="creds">
      {list.map((id, i) => {
        const c = creds.data?.[i * 2]?.result as
          | { issuer: Address; skill: string; metadataURI: string; issuedAt: bigint; revoked: boolean }
          | undefined;
        const valid = creds.data?.[i * 2 + 1]?.result as boolean | undefined;
        return (
          <div key={String(id)} className="cred">
            <div style={{ minWidth: 0 }}>
              <div className="cred-skill">
                {c?.metadataURI ? (
                  <a href={ipfsUrl(c.metadataURI)} target="_blank" rel="noreferrer">
                    {c.skill}
                  </a>
                ) : (
                  c?.skill
                )}
              </div>
              <div className="faint">
                Issued {fmtTime(c?.issuedAt)} by <span className="mono">{short(c?.issuer)}</span>
              </div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {valid === undefined ? null : valid ? <Badge tone="paid">Verified</Badge> : <Badge tone="err">{c?.revoked ? "Revoked" : "Issuer removed"}</Badge>}
              {onRevoke && c && !c.revoked && revoker && c.issuer.toLowerCase() === revoker.toLowerCase() && (
                <button className="secondary small" onClick={() => onRevoke(id)}>
                  Revoke
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
