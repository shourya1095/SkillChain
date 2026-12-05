import { MilestoneStatus } from "@/lib/contracts";

/** Milestone status words as shown to people. */
export const statusLabel: Record<string, string> = {
  Funded: "Locked",
  Submitted: "Awaiting review",
  Released: "Paid",
  Refunded: "Refunded",
  Disputed: "In dispute",
  Resolved: "Settled by jury",
};
export const statusTone: Record<string, string> = {
  Funded: "locked",
  Submitted: "locked",
  Released: "paid",
  Refunded: "plain",
  Disputed: "disputed",
  Resolved: "paid",
};

/**
 * The escrow rail: one segment per milestone, sized by amount and coloured by state.
 * Hatched blue = locked, solid blue = delivered and awaiting review, green = paid,
 * amber = in dispute, grey = refunded.
 */
export function EscrowRail({ milestones, size }: { milestones: readonly { amount: bigint; status: number }[]; size?: "lg" }) {
  const total = milestones.reduce((s, m) => s + m.amount, 0n) || 1n;
  return (
    <div className={`rail ${size || ""}`} role="img" aria-label={milestones.map((m, i) => `Milestone ${i + 1}: ${statusLabel[MilestoneStatus[m.status]]}`).join(", ")}>
      {milestones.map((m, i) => (
        <span key={i} className={`s-${MilestoneStatus[m.status]}`} style={{ flexGrow: Number((m.amount * 1000n) / total) || 1 }} title={`Milestone ${i + 1}: ${statusLabel[MilestoneStatus[m.status]]}`} />
      ))}
    </div>
  );
}

export function RailLegend() {
  return (
    <div className="rail-legend">
      <span>
        <i style={{ background: "repeating-linear-gradient(-45deg, var(--locked) 0 3px, #5c7ff0 3px 6px)" }} />
        Locked
      </span>
      <span>
        <i style={{ background: "var(--locked)" }} />
        Awaiting review
      </span>
      <span>
        <i style={{ background: "var(--paid)" }} />
        Paid
      </span>
      <span>
        <i style={{ background: "var(--disputed)" }} />
        In dispute
      </span>
      <span>
        <i style={{ background: "var(--refunded)" }} />
        Refunded
      </span>
    </div>
  );
}
