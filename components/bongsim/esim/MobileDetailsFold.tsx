"use client";

import { useState, type ReactNode } from "react";

/**
 * 내용은 삭제하지 않고, 모바일에서는 제목+더보기로 접는다.
 * alwaysFolded가 아니면 md 이상에서는 항상 펼쳐 둔다.
 */
export function MobileDetailsFold({
  title,
  children,
  defaultOpen = false,
  alwaysFolded = false,
  openLabel,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  alwaysFolded?: boolean;
  openLabel?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const label = open ? "접기" : openLabel ?? "더보기";
  return (
    <div className="mt-3">
      <button
        type="button"
        className={`flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm font-semibold text-slate-900 ${alwaysFolded ? "" : "md:hidden"}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{title}</span>
        <span className="shrink-0 text-xs font-semibold text-teal-800">{label}</span>
      </button>
      <div className={`${open ? "mt-2 block" : "hidden"} ${alwaysFolded ? "" : "md:mt-0 md:block"}`}>
        {children}
      </div>
    </div>
  );
}
