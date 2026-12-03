"use client";

import { useState } from "react";
import type { CountryPurchaseNotice as Notice } from "@/lib/bongsim/country-purchase-notices";
import { getCountryPurchaseNotices, getMergedPurchaseNotices } from "@/lib/bongsim/country-purchase-notices";

function NoticeCard({ notice, large }: { notice: Notice; large?: boolean }) {
  const isWarning = notice.severity === "warning";
  return (
    <div
      className={
        isWarning
          ? "rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 sm:px-4 sm:py-3"
          : "rounded-xl border border-[#dbeafe] bg-[#f3f8ff] px-3 py-2.5 sm:px-4 sm:py-3"
      }
      role="note"
    >
      <p
        className={`${large ? "text-[16px] leading-[1.5]" : "text-[13px] leading-snug"} font-semibold ${
          isWarning ? "text-amber-950" : "text-[#121417]"
        }`}
      >
        {notice.title}
      </p>
      <p
        className={`mt-1 ${large ? "text-[16px] leading-[1.5]" : "text-[12px] leading-relaxed"} ${
          isWarning ? "text-amber-900/90" : "text-[#424242]"
        }`}
      >
        {notice.body}
      </p>
    </div>
  );
}

type Props =
  | { countryCode: string; countryCodes?: never; compact?: boolean; collapsible?: boolean }
  | { countryCodes: string[]; countryCode?: never; compact?: boolean; collapsible?: boolean };

/** 접힘 한 줄 — 「구매 전 꼭 확인 N가지 · 펼치기」 + 제목 요약 (12/03 요금 화면 시안) */
function CollapsibleNoticeList({ notices }: { notices: Notice[] }) {
  const [open, setOpen] = useState(false);
  const hasWarning = notices.some((n) => n.severity === "warning");
  return (
    <div aria-label="구매 전 꼭 확인">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`flex min-h-[3.25rem] w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left ${
          hasWarning ? "bg-[#FFF6DB]" : "bg-[#f3f8ff]"
        }`}
      >
        <span className="text-[16px] font-bold leading-[1.5] text-[#1F1B2D]">
          구매 전 꼭 확인 {notices.length}가지
        </span>
        <span className="shrink-0 text-[16px] font-bold text-[#1F1B2D]">
          {open ? "접기 ▴" : "펼치기 ▾"}
        </span>
      </button>
      {open ? (
        <div className="mt-2 space-y-2">
          {notices.map((n) => (
            <NoticeCard key={`${n.severity}-${n.title}`} notice={n} large />
          ))}
        </div>
      ) : (
        <p className="mt-2 line-clamp-1 text-[15px] leading-[1.5] text-slate-600 lg:line-clamp-none">
          {notices.map((n) => n.title).join(" · ")}
        </p>
      )}
    </div>
  );
}

export function CountryPurchaseNoticeList({ compact, collapsible, ...props }: Props) {
  const notices =
    "countryCode" in props && props.countryCode
      ? getCountryPurchaseNotices(props.countryCode)
      : getMergedPurchaseNotices(props.countryCodes ?? []);

  if (notices.length === 0) return null;

  if (collapsible) return <CollapsibleNoticeList notices={notices} />;

  return (
    <div className={compact ? "space-y-2" : "space-y-2.5"} aria-label="구매 전 꼭 확인">
      {notices.map((n) => (
        <NoticeCard key={`${n.severity}-${n.title}`} notice={n} />
      ))}
    </div>
  );
}
