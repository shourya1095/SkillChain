"use client";
import { useState } from "react";
import { isAddress, type Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { abis, useDeployment } from "@/lib/contracts";
import { fmtTime, short } from "@/lib/format";
import { useTx } from "@/lib/useTx";
import { Badge, Card, Notice, PageHead, RequireDeployment, Status } from "@/components/ui";
import { CredentialList } from "@/components/Credentials";

function Verify() {
  const { deployment } = useDeployment();
  const d = deployment!;
  const [input, setInput] = useState("");
  const [id, setId] = useState<bigint | null>(null);
  const valid = useReadContract({ address: d.SkillChain, abi: abis.skillChain, functionName: "verifyCredential", args: [id ?? 0n], query: { enabled: id !== null } });
  const cred = useReadContract({ address: d.SkillChain, abi: abis.skillChain, functionName: "getCredential", args: [id ?? 0n], query: { enabled: id !== null } });
  return (
    <Card title="Verify a credential">
      <div className="row">
        <input style={{ width: 200 }} placeholder="Credential ID" value={input} onChange={(e) => setInput(e.target.value.replace(/\D/g, ""))} />
        <button disabled={!input} onClick={() => setId(BigInt(input))}>
          Verify
        </button>
      </div>
      {id !== null && cred.isError && <Notice kind="error">No credential #{String(id)}.</Notice>}
      {id !== null && cred.data && (
        <Notice kind={valid.data ? "ok" : "error"}>
          <strong>
            #{String(id)} {cred.data.skill}: {valid.data ? "valid" : cred.data.revoked ? "revoked" : "issuer no longer approved"}
          </strong>
          <br />
          Held by <span className="mono">{short(cred.data.holder)}</span>, issued by <span className="mono">{short(cred.data.issuer)}</span> on {fmtTime(cred.data.issuedAt)}.
        </Notice>
      )}
    </Card>
  );
}

function Issue() {
  const { deployment } = useDeployment();
  const d = deployment!;
  const { run, busy, status } = useTx();
  const [holder, setHolder] = useState("");
  const [skill, setSkill] = useState("");
  const [uri, setUri] = useState("");
  return (
    <Card title="Issue a credential" actions={<Badge tone="paid">Approved issuer</Badge>}>
      <div className="stack">
        <label>
          Holder address
          <input className="mono" value={holder} onChange={(e) => setHolder(e.target.value.trim())} placeholder="0x…" />
        </label>
        <label>
          Skill
          <input value={skill} onChange={(e) => setSkill(e.target.value)} placeholder="Solidity" />
        </label>
        <label>
          Certificate link (optional, e.g. ipfs://…)
          <input value={uri} onChange={(e) => setUri(e.target.value)} />
        </label>
        <div>
          <button
            disabled={busy || !isAddress(holder) || !skill}
            onClick={() => run([{ label: "Issue", args: { address: d.SkillChain, abi: abis.skillChain, functionName: "issueCredential", args: [holder as Address, skill, uri] } }], "Credential issued.")}
          >
            Issue credential
          </button>
        </div>
      </div>
      <Status status={status} />
    </Card>
  );
}

function Credentials() {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const d = deployment!;
  const isIssuer = useReadContract({ address: d.SkillChain, abi: abis.skillChain, functionName: "isIssuer", args: [address!] });
  const { run, status } = useTx();
  return (
    <>
      <Verify />
      {isIssuer.data && <Issue />}
      <Card title="Your credentials">
        <CredentialList
          holder={address!}
          revoker={address}
          onRevoke={(id) => run([{ label: "Revoke", args: { address: d.SkillChain, abi: abis.skillChain, functionName: "revokeCredential", args: [id] } }], "Revoked.")}
        />
        <Status status={status} />
      </Card>
    </>
  );
}

export default function CredentialsPage() {
  return (
    <>
      <PageHead title="Credentials" lead="Skill credentials issued on-chain by approved issuers. They show on each freelancer's profile." />
      <RequireDeployment>
        <Credentials />
      </RequireDeployment>
    </>
  );
}
