"use client";

import Link from "next/link";
import { GiftForeignFriendEntry } from "@/components/bongsim/GiftForeignFriendEntry";
import { BONGSIM_GIFT_CHECKOUT_FLAG_KEY, ESIM_COUNTRY_PICKER_HASH, bongsimPath } from "@/lib/bongsim/constants";

/** 사이트에 이미 있는 안내만 사용(품질보장 전액 환불·1분 설치·챗봇·고객센터 24시간 운영) */
const TRUST_ITEMS = [
  {
    title: "제품 결함 시 전액 환불",
    body: "품질보장서비스 안내를 바로 볼 수 있어요",
    href: bongsimPath("/benefits/quality-guarantee"),
  },
  {
    title: "1분이면 설치",
    body: "알림톡·이메일·마이페이지의 QR로 설치해요",
    href: bongsimPath("/guide"),
  },
  {
    title: "설치·사용 문의는 고객센터로",
    body: "챗봇·고객센터 24시간 운영",
    href: null,
  },
] as const;

/** eSIM 랜딩 — 나라 선택 바로 아래: 구매 전 안심 3가지. 기기 확인·선물하기는 모바일에서 '더 알아보기' 탭으로 이동. */
export function EsimLandingTrustThree({ compact = false }: { compact?: boolean } = {}) {
  return (
    <div className={compact ? "space-y-4 lg:space-y-10" : "space-y-10"}>
      <Link
        href={bongsimPath("/devices")}
        className="hidden min-h-[3.5rem] items-center justify-between gap-3 rounded-2xl bg-[#F3F2F8] px-5 py-3 lg:hidden"
      >
        <span className="text-[16px] font-semibold leading-[1.5] text-[#1F1B2D]">내 폰이 eSIM을 지원하나요?</span>
        <span className="shrink-0 text-[16px] font-bold text-[#D85A30] underline underline-offset-4">기기 확인</span>
      </Link>

      <section aria-labelledby="esim-trust-heading">
        <h2 id="esim-trust-heading" className={`font-bold leading-[1.3] text-[#1F1B2D] lg:sr-only ${compact ? "text-[15px]" : "text-[22px]"}`}>
          구매 전 안심되는 3가지
        </h2>
        <ol className={`${compact ? "mt-2 space-y-1.5" : "mt-5 space-y-5"} lg:mt-0 lg:grid lg:grid-cols-3 lg:gap-8 lg:space-y-0`}>
          {TRUST_ITEMS.map((item, i) => {
            const inner = (
              <>
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FDE9E1] text-[16px] font-bold text-[#D85A30]"
                  aria-hidden
                >
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className={`block font-bold leading-[1.3] text-[#1F1B2D] ${compact ? "text-[14px] lg:text-[18px]" : "text-[18px]"}`}>{item.title}</span>
                  <span className={`mt-0.5 block leading-[1.35] text-slate-600 break-keep ${compact ? "text-[12px] lg:text-[16px]" : "text-[16px]"}`}>{item.body}</span>
                </span>
              </>
            );
            return (
              <li key={item.title}>
                {item.href ? (
                  <Link href={item.href} className="flex items-start gap-3 rounded-xl transition hover:opacity-80">
                    {inner}
                  </Link>
                ) : (
                  <div className="flex items-start gap-3">{inner}</div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="hidden lg:mx-auto lg:block lg:max-w-xl">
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
      </div>
    </div>
  );
}
