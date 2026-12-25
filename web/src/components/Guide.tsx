"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useAccount } from "wagmi";

export type GuideStep = { title: string; text: string };

/** True once we know there is no wallet, so pages don't flash the visitor view while one reconnects. */
export function useIsVisitor() {
  const { status } = useAccount();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted && status === "disconnected";
}

/**
 * A walkthrough the reader drives: steps on the left, a live example on the right that changes with
 * the chosen step. The stage stays mounted between steps so its parts animate from state to state.
 * It can be hidden, and stays hidden on later visits.
 */
export function Guide({ id, title, intro, steps, step, onStep, children }: {
  id: string;
  title: string;
  intro: ReactNode;
  steps: GuideStep[];
  step: number;
  onStep: (n: number) => void;
  children: ReactNode;
}) {
  const key = `skillchain:guide-hidden:${id}`;
  const [hidden, setHidden] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(key) === "1");
    } catch {
      setHidden(false); // Storage can be blocked; show the guide.
    }
  }, [key]);
  const hide = (v: boolean) => {
    setHidden(v);
    try {
      localStorage.setItem(key, v ? "1" : "0");
    } catch {
      // Not remembered, but it still works for this visit.
    }
  };

  if (hidden === null) return null;
  if (hidden)
    return (
      <p className="guide-show">
        <button type="button" className="secondary small" onClick={() => hide(false)}>
          Show how it works
        </button>
      </p>
    );
  const last = step === steps.length - 1;
  return (
    <section className="guide" aria-label={title}>
      <div className="guide-head">
        <div>
          <h2>{title}</h2>
          <p className="muted">{intro}</p>
        </div>
        <button type="button" className="ghost small" onClick={() => hide(true)}>
          Hide guide
        </button>
      </div>
      <div className="guide-body">
        <ol className="guide-steps">
          {steps.map((s, i) => (
            <li key={s.title}>
              <button type="button" className={i === step ? "active" : i < step ? "done" : ""} aria-current={i === step ? "step" : undefined} onClick={() => onStep(i)}>
                <span className="guide-num" aria-hidden>
                  {i < step ? "✓" : i + 1}
                </span>
                <span>
                  <strong>{s.title}</strong>
                  <span className="guide-text">{s.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div className="guide-stage">
          <div className="guide-scene" aria-live="polite">
            {children}
          </div>
          <div className="guide-foot">
            <span className="faint">Example only, nothing is sent</span>
            <button type="button" className="small" onClick={() => onStep(last ? 0 : step + 1)}>
              {last ? "Start again" : `Next: ${steps[step + 1].title}`}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Two or three choices that change the example. */
export function Choices<T extends string | number>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Live progress through a real form. Each step jumps to its section. */
export function FormProgress({ steps }: { steps: { label: string; hint: string; done: boolean; target: string }[] }) {
  const done = steps.filter((s) => s.done).length;
  const next = steps.findIndex((s) => !s.done);
  const go = (target: string) => {
    const el = document.getElementById(target);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    const field = el?.querySelector<HTMLElement>("input:not([hidden]), textarea") ?? el?.querySelector<HTMLElement>("button");
    field?.focus({ preventScroll: true });
  };
  return (
    <nav className="form-progress" aria-label={`Progress: ${done} of ${steps.length} done`}>
      <ol>
        {steps.map((s, i) => (
          <li key={s.label} className={s.done ? "done" : i === next ? "active" : ""}>
            <button type="button" onClick={() => go(s.target)} aria-current={i === next ? "step" : undefined}>
              <span className="bar" aria-hidden />
              <strong>
                {s.done ? "✓ " : ""}
                {s.label}
              </strong>
              <span className="faint">{s.hint}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
