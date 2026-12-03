"use client";

import Link from "next/link";
import { GiftForeignFriendEntry } from "@/components/bongsim/GiftForeignFriendEntry";
import { BONGSIM_GIFT_CHECKOUT_FLAG_KEY, ESIM_COUNTRY_PICKER_HASH, bongsimPath } from "@/lib/bongsim/constants";

/** 사이트에 이미 있는 안내만 사용(품질보장 전액 환불·1분 설치·평일 08:00~19:00 고객센터) */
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
    body: "고객센터 평일 08:00 ~ 19:00",
    href: null,
  },
] as const;

/** eSIM 랜딩 — 나라 선택 바로 아래: 기기 확인 · 구매 전 안심 3가지 · 선물하기 */
export function EsimLandingTrustThree() {
  return (
    <div className="space-y-10">
      <Link
        href={bongsimPath("/devices")}
        className="flex min-h-[3.5rem] items-center justify-between gap-3 rounded-2xl bg-[#F3F2F8] px-5 py-3 lg:hidden"
      >
        <span className="text-[16px] font-semibold leading-[1.5] text-[#1F1B2D]">내 폰이 eSIM을 지원하나요?</span>
        <span className="shrink-0 text-[16px] font-bold text-[#D85A30] underline underline-offset-4">기기 확인</span>
      </Link>

      <section aria-labelledby="esim-trust-heading">
        <h2 id="esim-trust-heading" className="text-[22px] font-bold leading-[1.4] text-[#1F1B2D] lg:sr-only">
          구매 전 안심되는 3가지
        </h2>
        <ol className="mt-5 space-y-5 lg:mt-0 lg:grid lg:grid-cols-3 lg:gap-8 lg:space-y-0">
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
                  <span className="block text-[18px] font-bold leading-[1.4] text-[#1F1B2D]">{item.title}</span>
                  <span className="mt-1 block text-[16px] leading-[1.5] text-slate-600 break-keep">{item.body}</span>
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

      <div className="lg:mx-auto lg:max-w-xl">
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
