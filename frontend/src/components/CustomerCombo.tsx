import { useEffect, useState } from "react";
import { Combobox } from "./Combobox";

/**
 * A customer chosen from a list, in the same drop-down as Project, Material and Thickness (typing narrows the
 * list; only a listed customer, or empty, is taken). `onChange` gets a value only when it is one of the list's
 * (or empty), not each typed letter.
 */
export function CustomerCombo({ value, onChange, customers, placeholder = "Customer", readOnly, title, className }: {
  value: string; onChange: (v: string) => void; customers: readonly string[];
  placeholder?: string; readOnly?: boolean; title?: string; className?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const list = value && !customers.some((c) => c.toLowerCase() === value.toLowerCase()) ? [value, ...customers] : [...customers];
  const take = (v: string) => {
    setText(v);
    const hit = v.trim() === "" ? "" : list.find((c) => c.toLowerCase() === v.trim().toLowerCase());
    if (hit !== undefined && hit !== value) onChange(hit);
  };
  return (
    <span className={`customer-combo${readOnly ? " is-off" : ""}${className ? ` ${className}` : ""}`} title={title}>
      <Combobox value={text} onChange={take} options={list.map((c) => ({ value: c }))} placeholder={placeholder}
        ariaLabel="Customer" readOnly={readOnly} strict strictNote="not a customer of the list" />
    </span>
  );
}
