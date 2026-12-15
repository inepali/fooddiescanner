"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// History page: tags every analyzed scan that has no directory category yet, ten at a time.
export default function TagCategoriesButton({ untagged }: { untagged: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(untagged);
  const [note, setNote] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setNote(null);
    let total = 0;
    try {
      for (let round = 0; round < 50; round++) {
        const res = await fetch("/api/scans/categorize", { method: "POST" });
        const data = (await res.json().catch(() => ({}))) as { tagged?: number; remaining?: number; error?: string };
        if (!res.ok) throw new Error(data.error ?? "Tagging failed.");
        total += data.tagged ?? 0;
        setLeft(data.remaining ?? 0);
        if (!data.remaining || !data.tagged) break; // done, or nothing more it can tag right now
      }
      setNote(`Tagged ${total} ${total === 1 ? "scan" : "scans"}. Check any in “Other” and fix them on the scan page.`);
      router.refresh();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Tagging failed.");
    } finally {
      setBusy(false);
    }
  }

  if (left === 0 && !note) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white px-4 py-3 text-sm">
      {left > 0 && (
        <>
          <span className="text-neutral-600">
            {left} {left === 1 ? "scan has" : "scans have"} no category for the public directory yet.
          </span>
          <button onClick={() => void run()} disabled={busy} className="rounded-xl bg-accent px-3 py-1.5 text-white disabled:opacity-50">
            {busy ? "Tagging…" : "Tag with AI"}
          </button>
        </>
      )}
      {note && <span className="text-neutral-600">{note}</span>}
    </div>
  );
}
