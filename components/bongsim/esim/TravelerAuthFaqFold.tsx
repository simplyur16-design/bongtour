"use client";

import { useState } from "react";
import {
  ESIM_TRAVELER_AUTH_BULLETS,
  ESIM_TRAVELER_AUTH_SUMMARY,
} from "@/lib/bongsim/esim-install-guide";

/** 혜택 페이지용. 기본은 1~3줄 요약, 펼치면 검수된 5단계 문장. */
export function TravelerAuthFaqFold() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
      <p className="text-sm leading-relaxed text-slate-800 lg:text-base">{ESIM_TRAVELER_AUTH_SUMMARY}</p>
      {open ? (
        <ol className="mt-3 list-none space-y-2 text-sm leading-relaxed text-slate-800 lg:text-base">
          {ESIM_TRAVELER_AUTH_BULLETS.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      ) : null}
      <button
        type="button"
        className="mt-2 text-sm font-semibold text-teal-800 underline-offset-2 hover:underline"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "접기" : "인증 방법 보기"}
      </button>
    </div>
  );
}
