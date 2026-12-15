"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AISLES, categoryLabel } from "@/lib/categories";

// Admin scan page: the scan's directory category (AI picks it; change it here or ask the AI again).
export default function CategoryPicker({ scanId, initial }: { scanId: string; initial: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(initial ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(category: string | null) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/scans/${scanId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; category?: string | null };
      if (!res.ok) throw new Error(data.error ?? "Could not save the category.");
      setValue(data.category ?? "");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the category.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={`cat-${scanId}`} className="text-neutral-500">
        Category
      </label>
      <select
        id={`cat-${scanId}`}
        value={value}
        disabled={busy}
        onChange={(e) => void save(e.target.value || null)}
        className="rounded-xl bg-neutral-100 px-2 py-1"
        title={value ? (categoryLabel(value) ?? "") : "Not tagged yet"}
      >
        <option value="">Not tagged</option>
        {AISLES.map((a) => (
          <optgroup key={a.slug} label={a.name}>
            {a.subs.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <button type="button" disabled={busy} onClick={() => void save("auto")} className="text-xs text-neutral-500 underline disabled:opacity-50">
        {busy ? "Saving…" : "Ask AI"}
      </button>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </div>
  );
}
