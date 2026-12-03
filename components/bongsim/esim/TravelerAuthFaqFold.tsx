"use client";

import { useState } from "react";
import {
  ESIM_TRAVELER_AUTH_BULLETS,
  ESIM_TRAVELER_AUTH_LINE,
  ESIM_TRAVELER_AUTH_SUMMARY,
} from "@/lib/bongsim/esim-install-guide";

/** 혜택·FAQ용. 기본은 1줄 요약, 펼치면 전체 요약과 검수된 5단계. */
export function TravelerAuthFaqFold() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
      <p className="text-sm leading-relaxed text-slate-800 lg:text-base">{open ? ESIM_TRAVELER_AUTH_SUMMARY : ESIM_TRAVELER_AUTH_LINE}</p>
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
        {open ? "접기" : "자세히 보기"}
      </button>
    </div>
  );
}
