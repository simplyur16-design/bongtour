"use client";

import { useState } from "react";
import Link from "next/link";
import { EsimLandingWhySection } from "@/app/travel/esim/EsimLandingWhySection";
import { EsimLandingReviews } from "@/app/travel/esim/EsimLandingReviews";
import { SimplyurTeaserBanner } from "@/components/bongsim/SimplyurTeaserBanner";
import { GiftForeignFriendEntry } from "@/components/bongsim/GiftForeignFriendEntry";
import { BONGSIM_GIFT_CHECKOUT_FLAG_KEY, ESIM_COUNTRY_PICKER_HASH, bongsimPath } from "@/lib/bongsim/constants";

const TABS = [
  { id: "why", label: "왜 Bong투어" },
  { id: "reviews", label: "후기" },
  { id: "info", label: "안내" },
] as const;

type TabId = (typeof TABS)[number]["id"];

/** 모바일 랜딩 첫 화면 아래: 기존 섹션을 탭으로 옮겨 내용은 그대로 둔다. */
export function EsimLandingMoreMobile() {
  const [tab, setTab] = useState<TabId | null>(null);
  return (
    <div className="mt-6 lg:hidden" data-esim-landing-more>
      <p className="text-center text-sm font-semibold text-slate-700">더 알아보기</p>
      <div className="mt-2 grid grid-cols-3 gap-1.5" role="tablist" aria-label="랜딩 추가 안내">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`rounded-full px-2 py-2 text-xs font-semibold ${
              tab === item.id ? "bg-[#D85A30] text-white" : "bg-slate-100 text-slate-700"
            }`}
            onClick={() => setTab((cur) => (cur === item.id ? null : item.id))}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === "why" ? (
        <div className="mt-4" role="tabpanel">
          <EsimLandingWhySection />
        </div>
      ) : null}
      {tab === "reviews" ? (
        <div className="mt-4" role="tabpanel">
          <EsimLandingReviews />
        </div>
      ) : null}
      {tab === "info" ? (
        <div className="mt-4 space-y-4" role="tabpanel">
          <Link
            href={bongsimPath("/devices")}
            className="flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-[#F3F2F8] px-5 py-3"
          >
            <span className="text-[15px] font-semibold text-[#1F1B2D]">내 폰이 eSIM을 지원하나요?</span>
            <span className="shrink-0 text-[15px] font-bold text-[#D85A30] underline underline-offset-4">기기 확인</span>
          </Link>
          <GiftForeignFriendEntry
            variant="outline"
            onClick={() => {
              try {
                sessionStorage.setItem(BONGSIM_GIFT_CHECKOUT_FLAG_KEY, "1");
              } catch {
                /* ignore */
              }
              document.getElementById(ESIM_COUNTRY_PICKER_HASH)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
          <SimplyurTeaserBanner variant="inline" />
        </div>
      ) : null}
    </div>
  );
}
