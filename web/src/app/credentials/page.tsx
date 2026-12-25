"use client";
import { useState } from "react";
import { isAddress, type Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { abis, useDeployment } from "@/lib/contracts";
import { useTx } from "@/lib/useTx";
import { Badge, Card, ConnectBar, CopyButton, Notice, PageHead, RequireDeployment, Status } from "@/components/ui";
import { Certificate, useCredentials } from "@/components/Credentials";
import { CredentialGuide } from "@/components/guides";

const isMissing = (e: Error | null) => /not found/i.test(e?.message ?? "");

/** Anyone can check a credential, so this works without a wallet. */
function Verify() {
  const { deployment } = useDeployment();
  const d = deployment!;
  const [input, setInput] = useState("");
  const [id, setId] = useState<bigint | null>(null);
  const read = { address: d.SkillChain, abi: abis.skillChain, args: [id ?? 0n] } as const;
  // A missing credential is a final answer, so only network trouble is worth retrying.
  const query = { enabled: id !== null, retry: (count: number, e: Error) => count < 3 && !isMissing(e) };
  const valid = useReadContract({ ...read, functionName: "verifyCredential", query });
  const cred = useReadContract({ ...read, functionName: "getCredential", query });
  const missing = isMissing(cred.error);
  return (
    <div className="verify">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (input) setId(BigInt(input));
        }}
      >
        <input inputMode="numeric" aria-label="Credential ID" placeholder="Credential ID, for example 12" value={input} onChange={(e) => setInput(e.target.value.replace(/\D/g, ""))} />
        <button disabled={!input || cred.isFetching}>{cred.isFetching ? "Checking…" : "Check"}</button>
      </form>
      <div aria-live="polite">
        {id !== null && cred.isError && <Notice kind="error">{missing ? `There is no credential #${id}.` : "Couldn't reach the network to check this. Try again in a moment."}</Notice>}
        {id !== null && cred.data && <Certificate cred={cred.data} valid={valid.data} showHolder />}
      </div>
    </div>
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
          Holder&apos;s wallet address
          <input className="mono" value={holder} onChange={(e) => setHolder(e.target.value.trim())} placeholder="0x…" />
        </label>
        <label>
          Skill
          <input value={skill} onChange={(e) => setSkill(e.target.value)} placeholder="Solidity" />
        </label>
        <label>
          Certificate link
          <span className="hint">Optional, for example ipfs://…</span>
          <input value={uri} onChange={(e) => setUri(e.target.value)} />
        </label>
        <div>
          <button
            disabled={busy || !isAddress(holder) || !skill.trim()}
            onClick={() => run([{ label: "Issue", args: { address: d.SkillChain, abi: abis.skillChain, functionName: "issueCredential", args: [holder as Address, skill.trim(), uri] } }], "Credential issued.")}
          >
            Issue credential
          </button>
        </div>
      </div>
      <Status status={status} />
    </Card>
  );
}

function Mine({ address }: { address: Address }) {
  const { deployment } = useDeployment();
  const d = deployment!;
  const isIssuer = useReadContract({ address: d.SkillChain, abi: abis.skillChain, functionName: "isIssuer", args: [address] });
  const { rows, loading } = useCredentials(address);
  const { run, status } = useTx();
  return (
    <div className="split">
      <div>
        <h2 style={{ marginBottom: 16 }}>Your credentials</h2>
        {loading ? (
          <p className="faint">Loading…</p>
        ) : rows.length ? (
          <div className="stack">
            {rows.map(({ id, cred, valid }) =>
              cred ? (
                <Certificate
                  key={String(id)}
                  cred={cred}
                  valid={valid}
                  onRevoke={
                    !cred.revoked && cred.issuer === address
                      ? () => run([{ label: "Revoke", args: { address: d.SkillChain, abi: abis.skillChain, functionName: "revokeCredential", args: [id] } }], "Revoked.")
                      : undefined
                  }
                />
              ) : null
            )}
          </div>
        ) : (
          <div className="empty">
            <h3>No credentials yet</h3>
            <p className="muted" style={{ marginBottom: 0 }}>Once an approved issuer signs one for you, it appears here and on your public profile.</p>
          </div>
        )}
        <Status status={status} />
        {isIssuer.data && (
          <div style={{ marginTop: 32 }}>
            <Issue />
          </div>
        )}
      </div>
      <aside className="panel">
        <h3>Get a new credential</h3>
        <p className="muted" style={{ marginTop: 8 }}>Send an approved issuer proof of your skill and this address.</p>
        <p className="mono address-box">{address}</p>
        <CopyButton text={address} label="Copy address" />
      </aside>
    </div>
  );
}

function Credentials() {
  const { address } = useAccount();
  return (
    <>
      {address ? <Mine address={address} /> : <ConnectBar what="see the credentials you hold" />}
      <div style={{ marginTop: 56 }}>
        <CredentialGuide />
      </div>
    </>
  );
}

export default function CredentialsPage() {
  return (
    <RequireDeployment readOnly>
      <PageHead title="Credentials" lead="Skill certificates signed by approved issuers. Anyone can check one, without an account or a wallet.">
        <Verify />
      </PageHead>
      <Credentials />
    </RequireDeployment>
  );
}
