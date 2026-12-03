import { EsimLandingWhySection } from '@/app/travel/esim/EsimLandingWhySection'
import { EsimLandingTrustThree } from '@/app/travel/esim/EsimLandingTrustThree'
import { EsimLandingReviews } from '@/app/travel/esim/EsimLandingReviews'
import { EsimLandingMoreMobile } from '@/app/travel/esim/EsimLandingMoreMobile'
import { SimplyurTeaserBanner } from '@/components/bongsim/SimplyurTeaserBanner'

/** eSIM 랜딩 — 히어로 아래 본문·푸터 (초기 JS 분할용) */
export default function EsimLandingBelowFold() {
  return (
    <>
      <main className="mx-auto max-w-4xl px-4 pb-28 pt-3 lg:max-w-6xl lg:px-12 lg:pb-14 lg:pt-6">
        <EsimLandingTrustThree compact />
        <div className="mt-10 hidden lg:block">
          <SimplyurTeaserBanner variant="inline" />
        </div>
        <div className="mt-14 hidden lg:mt-20 lg:block">
          <EsimLandingWhySection />
        </div>
        <div className="hidden lg:block">
          <EsimLandingReviews />
        </div>
        <EsimLandingMoreMobile />
      </main>

      <footer className="w-full bg-slate-50 py-6 text-center">
        <div className="mx-auto max-w-4xl px-4 lg:max-w-5xl lg:px-0">
          <p className="text-sm leading-relaxed text-slate-600">
            <span className="font-semibold text-slate-800">간편이심</span>은 Bong투어가 직접 운영하고 판매하는 서비스입니다.
          </p>
        </div>
      </footer>
    </>
  )
}
