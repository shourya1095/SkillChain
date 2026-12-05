"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export type Toast = { id: number; kind: "info" | "ok" | "error"; title: string; body?: string; href?: string; hrefLabel?: string };
type Ctx = { show: (t: Omit<Toast, "id">, id?: number) => number; dismiss: (id: number) => void };

const ToastContext = createContext<Ctx>({ show: () => 0, dismiss: () => {} });
let nextId = 1;

/** Small toast stack in the bottom-right corner. `show` with an existing id updates that toast in place. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (t: Omit<Toast, "id">, id?: number) => {
      const tid = id ?? nextId++;
      setToasts((ts) => (ts.some((x) => x.id === tid) ? ts.map((x) => (x.id === tid ? { ...t, id: tid } : x)) : [...ts, { ...t, id: tid }]));
      if (t.kind !== "info") setTimeout(() => dismiss(tid), t.kind === "ok" ? 6000 : 15000);
      return tid;
    },
    [dismiss]
  );
  return (
    <ToastContext.Provider value={{ show, dismiss }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <div className="spread">
              <strong>
                {t.kind === "info" && <span className="spinner" />} {t.title}
              </strong>
              <button className="toast-x" onClick={() => dismiss(t.id)} aria-label="Dismiss">
                ×
              </button>
            </div>
            {t.body && <div className="toast-body">{t.body}</div>}
            {t.href && (
              <a href={t.href} target="_blank" rel="noreferrer">
                {t.hrefLabel || "View"} ↗
              </a>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
