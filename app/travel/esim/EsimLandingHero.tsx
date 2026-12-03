import Link from 'next/link'
import { bongsimCountryPickerHref, bongsimPath } from '@/lib/bongsim/constants'
import { BongsimHomeMobile } from '@/components/bongsim/BongsimHomeMobile'

/**
 * eSIM 랜딩 첫 화면 — 12/03 시안(사장님 승인 14:14).
 * 모바일: 제목 → 주 버튼 하나 → 검색·인기 국가. PC: 왼쪽 제목, 오른쪽 나라 선택 패널.
 */
export default function EsimLandingHero() {
  return (
    <section
      className="relative w-full overflow-hidden bg-gradient-to-b from-[#FFF1E9] via-[#FFF8F4] to-white"
      aria-labelledby="esim-hero-heading"
    >
      <div className="relative z-10 mx-auto grid max-w-6xl gap-2 px-4 pb-2 pt-2 md:px-8 md:gap-6 md:pb-6 md:pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:items-center lg:gap-14 lg:px-12 lg:py-16">
        <div className="min-w-0">
          <h1
            id="esim-hero-heading"
            className="text-balance text-[24px] font-bold leading-[1.25] text-[#1F1B2D] md:text-[44px] lg:text-[52px]"
          >
            해외 데이터,
            <br />
            <span className="text-[#D85A30]">QR 한 번</span>이면 끝
          </h1>
          <p className="mt-1.5 text-[14px] leading-[1.4] text-[#1F1B2D] md:mt-3 md:text-[18px] lg:mt-4 lg:text-[22px]">
            초보도 OK · 요금 폭탄 없이 eSIM
          </p>

          <Link
            href={bongsimCountryPickerHref()}
            // REGRESSION-FREEZE[bongsim-esim-hero-country-picker-landing]: 히어로→랜딩 피커 — manifest
            className="mt-2 flex min-h-10 w-full items-center justify-center rounded-full bg-[#D85A30] px-8 text-[15px] font-bold text-white transition-colors hover:bg-[#C04A20] lg:hidden"
          >
            나라 고르고 요금 보기
          </Link>

          <div className="mt-8 hidden flex-wrap gap-3 lg:flex">
            <Link
              href={bongsimPath('/devices')}
              className="inline-flex min-h-12 items-center rounded-full border-2 border-[#1F1B2D] bg-white px-6 text-[16px] font-semibold text-[#1F1B2D] transition hover:bg-slate-50"
            >
              사용 가능 기기 확인
            </Link>
            <Link
              href={bongsimPath('/guide')}
              className="inline-flex min-h-12 items-center rounded-full border-2 border-[#1F1B2D] bg-white px-6 text-[16px] font-semibold text-[#1F1B2D] transition hover:bg-slate-50"
            >
              설치 가이드 보기
            </Link>
          </div>
        </div>

        <div className="min-w-0">
          <BongsimHomeMobile />
        </div>
      </div>
    </section>
  )
}
