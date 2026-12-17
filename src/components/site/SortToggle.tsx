"use client";

import { useState, type ReactNode } from "react";

// Category pages: both orders are rendered on the server (so the page stays cached),
// and these buttons just switch which one is shown.
export default function SortToggle({ count, newest, byScore }: { count: number; newest: ReactNode; byScore: ReactNode }) {
  const [sort, setSort] = useState<"new" | "score">("new");
  const pill = (active: boolean) =>
    `flex min-h-10 items-center rounded-full border-[1.5px] px-3.5 text-[14px] font-medium ${
      active ? "border-[#14201A] bg-[#14201A] text-white" : "border-[#C9D3CB] bg-[#EEF1EA] text-[#14201A] hover:border-[#14201A] hover:bg-white"
    }`;
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-bold">
          {count} {count === 1 ? "product" : "products"}
        </h2>
        <div className="flex items-center gap-2 text-sm" role="group" aria-label="Sort">
          <span className="text-[#56635B]">Sort:</span>
          <button type="button" className={pill(sort === "new")} aria-pressed={sort === "new"} onClick={() => setSort("new")}>
            Newest
          </button>
          <button type="button" className={pill(sort === "score")} aria-pressed={sort === "score"} onClick={() => setSort("score")}>
            By our score
          </button>
        </div>
      </div>
      <div hidden={sort !== "new"}>{newest}</div>
      <div hidden={sort !== "score"}>{byScore}</div>
    </>
  );
}
