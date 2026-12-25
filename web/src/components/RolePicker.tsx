"use client";
import { ROLE_KEYS, ROLES, type AccountRole } from "@/lib/account";

export function RolePicker({ value, onChange, legend }: { value?: AccountRole; onChange: (r: AccountRole) => void; legend: string }) {
  return (
    <fieldset className="role-picker">
      <legend>{legend}</legend>
      {ROLE_KEYS.map((r) => (
        <label key={r} className={r}>
          <input type="radio" name="role" value={r} checked={value === r} onChange={() => onChange(r)} />
          <span>
            <strong>{ROLES[r].label}</strong>
            <span className="muted">{ROLES[r].pitch}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
