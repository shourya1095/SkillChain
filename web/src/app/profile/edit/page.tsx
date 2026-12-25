"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount, useReadContract } from "wagmi";
import { abis, useDeployment } from "@/lib/contracts";
import { LINK_LABELS } from "@/lib/format";
import { fetchJson, ipfsUrl, uploadFile, uploadJson, type Portfolio } from "@/lib/ipfs";
import { useTx } from "@/lib/useTx";
import { RolePicker } from "@/components/RolePicker";
import { ProfileGuide } from "@/components/guides";
import { Card, Notice, PageHead, Status } from "@/components/ui";

type Project = Portfolio["projects"][number];

function ImageInput({ value, onChange, label }: { value?: string; onChange: (uri: string) => void; label: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="stack">
      <div className="row">
        {value && <img src={ipfsUrl(value)} alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8 }} />}
        <label className="btn secondary" style={{ flexDirection: "row"}}>
          {busy ? "Uploading…" : label}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setBusy(true);
              setErr("");
              try {
                onChange(await uploadFile(f));
              } catch (x) {
                setErr((x as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
      </div>
      {err && <Notice kind="error">{err}</Notice>}
    </div>
  );
}

function Editor() {
  const router = useRouter();
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const d = deployment!;
  const { run, busy, status, setStatus } = useTx();
  const cid = useReadContract({ address: d.ProfileRegistry, abi: abis.profiles, functionName: "portfolioOf", args: [address!] });
  const [pf, setPf] = useState<Portfolio>({ version: 1, name: "", headline: "", bio: "", skills: [], links: {}, projects: [], updatedAt: "" });
  const [skills, setSkills] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (loaded || cid.isLoading) return;
    (async () => {
      const existing = cid.data ? await fetchJson<Portfolio>(cid.data) : null;
      if (existing) {
        setPf({ ...existing, links: existing.links || {}, projects: existing.projects || [], skills: existing.skills || [] });
        setSkills((existing.skills || []).join(", "));
      }
      setLoaded(true);
    })();
  }, [cid.data, cid.isLoading, loaded]);

  const set = (patch: Partial<Portfolio>) => setPf({ ...pf, ...patch });
  const setProject = (i: number, patch: Partial<Project>) => set({ projects: pf.projects.map((p, j) => (i === j ? { ...p, ...patch } : p)) });

  async function publish() {
    if (!pf.name.trim()) return setStatus({ kind: "error", text: "Add your name." });
    const doc: Portfolio = {
      ...pf,
      version: 1,
      skills: skills.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 30),
      projects: pf.projects.filter((p) => p.title.trim()),
      updatedAt: new Date().toISOString(),
    };
    const ok = await run(
      [
        {
          label: "Upload portfolio to IPFS and save its address on-chain",
          args: async () => {
            setStatus({ kind: "info", text: "Uploading your portfolio to IPFS…" });
            const uri = await uploadJson(`portfolio-${address}`, doc);
            return { address: d.ProfileRegistry, abi: abis.profiles, functionName: "setPortfolio", args: [uri] } as const;
          },
        },
      ],
      "Portfolio published."
    );
    if (ok) router.push(`/profile/${address}`);
  }

  const checks = [
    { label: "Name", done: !!pf.name.trim(), target: "step-about" },
    { label: "Photo", done: !!pf.avatar, target: "step-about" },
    { label: "Headline", done: !!pf.headline?.trim(), target: "step-about" },
    { label: "Bio", done: !!pf.bio?.trim(), target: "step-about" },
    { label: "Skills", done: !!skills.trim(), target: "step-skills" },
    { label: "A past project", done: pf.projects.some((p) => p.title.trim()), target: "step-projects" },
  ];
  const percent = Math.round((checks.filter((c) => c.done).length / checks.length) * 100);
  const jump = (target: string) => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(target)?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  };

  if (!loaded) return <p className="muted">Loading your current portfolio…</p>;
  return (
    <div className="split">
      <div>
      <Card title="Account type" id="account-type">
        <RolePicker legend="Decides which pages you see. A change takes effect when you publish." value={pf.role} onChange={(role) => set({ role })} />
      </Card>
      <Card title="About you" id="step-about">
        <div className="stack">
          <ImageInput value={pf.avatar} onChange={(avatar) => set({ avatar })} label={pf.avatar ? "Change photo" : "Upload photo"} />
          <label>
            Name
            <input value={pf.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label>
            Headline
            <input value={pf.headline} onChange={(e) => set({ headline: e.target.value })} placeholder="Full-stack developer, 5 years in fintech" />
          </label>
          <label>
            Bio
            <textarea value={pf.bio} onChange={(e) => set({ bio: e.target.value })} />
          </label>
          <label id="step-skills">
            Skills
            <span className="hint">Comma separated</span>
            <input value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="Solidity, React, Node.js" />
          </label>
          <div className="grid">
            {(["website", "github", "linkedin"] as const).map((k) => (
              <label key={k}>
                {LINK_LABELS[k]}
                <input value={pf.links[k] || ""} onChange={(e) => set({ links: { ...pf.links, [k]: e.target.value } })} placeholder="https://" />
              </label>
            ))}
          </div>
        </div>
      </Card>
      <Card id="step-projects" title="Projects" actions={<button className="secondary small" onClick={() => set({ projects: [...pf.projects, { title: "" }] })}>Add project</button>}>
        {pf.projects.length === 0 && <p className="muted">Show off past work. Images are stored on IPFS.</p>}
        {pf.projects.map((p, i) => (
          <div key={i} className="panel" style={{ background: "var(--paper)" }}>
            <div className="stack">
              <div className="row">
                <input style={{ flex: 1 }} placeholder="Project title" value={p.title} onChange={(e) => setProject(i, { title: e.target.value })} />
                <button className="secondary small" onClick={() => set({ projects: pf.projects.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
              <textarea placeholder="What you built and how" value={p.description || ""} onChange={(e) => setProject(i, { description: e.target.value })} />
              <input placeholder="Link (https://…)" value={p.url || ""} onChange={(e) => setProject(i, { url: e.target.value })} />
              <ImageInput value={p.image} onChange={(image) => setProject(i, { image })} label={p.image ? "Change image" : "Add image"} />
            </div>
          </div>
        ))}
      </Card>
      </div>
      <aside className="sticky">
        <div className="panel">
          <div className="spread">
            <h3>Profile strength</h3>
            <strong className="num">{percent}%</strong>
          </div>
          <div className="meter" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile strength">
            <i style={{ width: `${percent}%` }} />
          </div>
          <ul className="todo">
            {checks.map((c) => (
              <li key={c.label} className={c.done ? "done" : ""}>
                <button type="button" onClick={() => jump(c.target)}>
                  <span className="tick" aria-hidden>{c.done ? "✓" : ""}</span>
                  {c.label}
                  <span className="sr">{c.done ? " done" : " missing"}</span>
                </button>
              </li>
            ))}
          </ul>
          <button className="solid" disabled={busy} onClick={publish}>
            {busy ? "Publishing…" : "Publish portfolio"}
          </button>
          <p className="faint" style={{ margin: "10px 0 0" }}>Saves to IPFS and links it to your wallet in one transaction.</p>
          <Status status={status} />
        </div>
        <div className="panel">
          <div className="faint" style={{ marginBottom: 12 }}>What clients see</div>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            {pf.avatar ? <img className="avatar small" src={ipfsUrl(pf.avatar)} alt="" /> : <span className="avatar small" aria-hidden>{(pf.name || "?")[0].toUpperCase()}</span>}
            <div style={{ minWidth: 0 }}>
              <strong>{pf.name || "Your name"}</strong>
              <div className="muted">{pf.headline || "Your headline"}</div>
            </div>
          </div>
          {skills.trim() && (
            <div className="chips" style={{ marginTop: 14 }}>
              {skills.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6).map((s, i) => (
                <span key={i} className="chip">{s}</span>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function EditProfilePage() {
  return (
    <>
      <PageHead title="Your portfolio" lead="Stored on IPFS and linked to your wallet on-chain, so nobody can change it but you." />
      <Editor />
      <div style={{ marginTop: 56 }}>
        <ProfileGuide />
      </div>
    </>
  );
}
