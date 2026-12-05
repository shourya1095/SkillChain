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
  if (!list.length) return <p className="muted">No credentials yet.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Skill</th>
          <th>Issuer</th>
          <th>Issued</th>
          <th>Status</th>
          {onRevoke && <th />}
        </tr>
      </thead>
      <tbody>
        {list.map((id, i) => {
          const c = creds.data?.[i * 2]?.result as
            | { issuer: Address; skill: string; metadataURI: string; issuedAt: bigint; revoked: boolean }
            | undefined;
          const valid = creds.data?.[i * 2 + 1]?.result as boolean | undefined;
          return (
            <tr key={String(id)}>
              <td>{String(id)}</td>
              <td>
                {c?.metadataURI ? (
                  <a href={ipfsUrl(c.metadataURI)} target="_blank" rel="noreferrer">
                    {c.skill}
                  </a>
                ) : (
                  c?.skill
                )}
              </td>
              <td className="mono">{short(c?.issuer)}</td>
              <td>{fmtTime(c?.issuedAt)}</td>
              <td>{valid === undefined ? "" : valid ? <Badge tone="ok">Verified</Badge> : <Badge tone="err">{c?.revoked ? "Revoked" : "Issuer removed"}</Badge>}</td>
              {onRevoke && (
                <td>
                  {c && !c.revoked && revoker && c.issuer.toLowerCase() === revoker.toLowerCase() && (
                    <button className="secondary small" onClick={() => onRevoke(id)}>
                      Revoke
                    </button>
                  )}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
