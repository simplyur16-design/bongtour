'use client'

import { scheduleDayImageAiRightLabel } from '@/lib/schedule-day-image-ai-label-display'
import { useCallback, useEffect, useMemo, useState } from 'react'
import PublicImageBottomOverlay from '@/app/components/ui/PublicImageBottomOverlay'
import SafeImage from '@/app/components/SafeImage'
import { warnLegacyGeminiUploadPath } from '@/lib/legacy-gemini-upload-path'
import { resolvePublicImageSourceUserLabel } from '@/lib/public-image-overlay-ssot'
import { resolveCarouselDaySlideLeftLabel } from '@/lib/public-product-carousel-day-slide-left-label'

type DaySlide = {
  day: number
  imageUrl: string | null | undefined
  imageDisplayName?: string | null
  title?: string | null
  imageKeyword?: string | null
  city?: string | null
  imagePhotographer?: string | null
  imageSource?: string | null
  /** 일차 사진 AI 생성 기록 — 슬라이드 우측 'AI 생성 이미지' */
  imageIsGenerated?: boolean | null
}

type Slide = {
  src: string
  alt: string
  leftLabel: string | null
  rightLabel: string | null
  /** 대표 사진 슬라이드만 */
  isHero?: boolean
}

type Props = {
  heroUrl: string | null
  /** 일정 day 대표 이미지(순서대로, hero와 동일 URL은 스킵) */
  daySlides: DaySlide[]
  /** 접근성·브라우저 alt 전용(오버레이 좌·우 문구와 분리) */
  productTitle?: string
  className?: string
  /** Product.bgImageSource — 히어로 첫 슬라이드 출처 우선 */
  heroImageSourceType?: string | null
  /** Product.bgImagePhotographer */
  heroImagePhotographer?: string | null
  /** Product.bgImageSourceUrl — 출처 페이지 주소(크레딧 링크 표시 없음) */
  heroImageAuthorProfileUrl?: string | null
  /** Product.bgImageIsGenerated */
  heroImageIsGenerated?: boolean | null
  /** 대표 슬라이드 전용: 상품 SEO 한 줄(등록 저장값·휴리스틱 resolve 결과) */
  heroImageSeoKeywordOverlay?: string | null
  /** DAY 슬라이드 좌측 문구 fallback용 — 상품 SEO와 분리 */
  primaryDestination?: string | null
  destination?: string | null
  /** 풀폭 히어로: 부모 높이를 채움 (aspect 비율 대신) */
  fillParent?: boolean
}

export default function ProductHeroCarousel({
  heroUrl,
  daySlides,
  productTitle,
  className = '',
  heroImageSourceType,
  heroImagePhotographer,
  heroImageAuthorProfileUrl,
  heroImageIsGenerated,
  heroImageSeoKeywordOverlay,
  primaryDestination,
  destination,
  fillParent = false,
}: Props) {
  const heroSeoLeft = (heroImageSeoKeywordOverlay ?? '').trim() || null

  const slides = useMemo((): Slide[] => {
    const out: Slide[] = []
    const heroTrim = heroUrl?.trim() ?? ''
    const titleBase = (productTitle ?? '').trim()
    let slideIdx = 0

    if (heroTrim) {
      slideIdx += 1
      const rightLabel = (() => {
        const heroPhotographer = heroImagePhotographer?.trim()
        const src = (heroImageSourceType ?? '').trim().toLowerCase()
        if (heroPhotographer && src) {
          const sourceLabel = src === 'pexels' ? 'Pexels' : src
          return `Photo by ${heroPhotographer} on ${sourceLabel}`
        }
        if (heroImageIsGenerated || src === 'gemini') return 'AI 생성 이미지'
        if (src === 'pexels') return 'Pexels 스톡이미지'
        return resolvePublicImageSourceUserLabel({
          dbSource: heroImageSourceType,
          dbIsGenerated: heroImageIsGenerated,
          imageUrl: heroTrim,
        })
      })()
      out.push({
        src: heroTrim,
        alt: titleBase ? `${titleBase} 대표 이미지` : '여행 상품 대표 이미지',
        leftLabel: heroSeoLeft,
        rightLabel,
        isHero: true,
      })
    }
    const seen = new Set<string>(heroTrim ? [heroTrim] : [])
    for (const d of daySlides) {
      const s = d.imageUrl?.trim()
      if (!s || seen.has(s)) continue
      seen.add(s)
      slideIdx += 1
      const dayLeft = resolveCarouselDaySlideLeftLabel({
        day: d.day,
        imageDisplayName: d.imageDisplayName,
        title: d.title,
        imageKeyword: d.imageKeyword,
        city: d.city,
        primaryDestination: primaryDestination ?? null,
        destination: destination ?? null,
      })
      out.push({
        src: s,
        alt: titleBase ? `${titleBase} 일정 이미지 ${slideIdx}` : `여행 상품 일정 이미지 ${slideIdx}`,
        leftLabel: dayLeft,
        rightLabel: scheduleDayImageAiRightLabel(d.imageIsGenerated),
      })
    }
    return out
  }, [
    heroUrl,
    daySlides,
    productTitle,
    heroSeoLeft,
    heroImageSourceType,
    heroImagePhotographer,
    heroImageIsGenerated,
    primaryDestination,
    destination,
  ])

  const [index, setIndex] = useState(0)
  // REGRESSION-FREEZE[detail-speed-images-1208]: 사장님 2026-12-08 00:19 「한번에 사진불러오니 … 느리다」 — 지금 슬라이드와 다음 1장만 붙이고, 나머지는 차례가 올 때 붙인다(한 번 붙인 건 유지) — manifest
  const [mounted, setMounted] = useState<ReadonlySet<number>>(() => new Set([0, 1]))

  useEffect(() => {
    setIndex(0)
    setMounted(new Set([0, 1]))
  }, [slides.length])

  useEffect(() => {
    setMounted((prev) => {
      const nextIdx = slides.length ? (index + 1) % slides.length : 0
      if (prev.has(index) && prev.has(nextIdx)) return prev
      const n = new Set(prev)
      n.add(index)
      n.add(nextIdx)
      return n
    })
  }, [index, slides.length])

  useEffect(() => {
    warnLegacyGeminiUploadPath(heroUrl, 'ProductHeroCarousel.heroUrl')
  }, [heroUrl])

  const len = slides.length
  const go = useCallback(
    (delta: number) => {
      if (len <= 1) return
      setIndex((i) => (i + delta + len) % len)
    },
    [len]
  )

  useEffect(() => {
    if (len <= 1) return
    const t = window.setInterval(() => go(1), 6500)
    return () => window.clearInterval(t)
  }, [len, go])

  if (len === 0) {
    return (
      <div
        className={`flex aspect-[16/10] w-full items-center justify-center rounded-2xl border border-bt-border-strong bg-bt-surface-alt text-sm text-bt-muted ${className}`}
      >
        등록된 대표 이미지가 없습니다.
      </div>
    )
  }

  const current = slides[index]!

  return (
    <div
      className={`relative overflow-hidden ${fillParent ? 'bg-bt-title' : 'rounded-2xl border border-bt-border-strong bg-bt-title shadow-lg'} ${className}`}
    >
      <div className={fillParent ? 'relative h-full min-h-[280px] w-full' : 'relative aspect-[16/10] w-full'}>
        {slides.map((s, i) => !mounted.has(i) ? null : (
          <SafeImage
            key={s.src + i}
            src={s.src}
            alt={s.alt}
            fill
            className={`object-cover transition-opacity duration-500 ${
              i === index ? 'opacity-100' : 'opacity-0'
            }`}
            style={{ filter: 'brightness(1.03) contrast(1.02) saturate(1.06)' }}
            sizes="(max-width: 1024px) 100vw, min(896px, 100vw)"
            loading={i === 0 ? 'eager' : 'lazy'}
            priority={i === 0}
            responsiveNcloud
          />
        ))}
        <PublicImageBottomOverlay
          leftLabel={current.leftLabel}
          rightLabel={current.rightLabel}
          className={fillParent ? 'z-[40] [&>div:last-child]:px-11 sm:[&>div:last-child]:px-12' : undefined}
        />
      </div>
      {len > 1 && (
        <>
          <button
            type="button"
            aria-label="이전 이미지"
            onClick={() => go(-1)}
            className="absolute left-1 top-[42%] z-20 flex h-10 w-8 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent text-3xl font-light leading-none text-white opacity-80 shadow-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)] transition hover:opacity-100 active:scale-95 sm:left-2 sm:w-10"
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="다음 이미지"
            onClick={() => go(1)}
            className="absolute right-1 top-[42%] z-20 flex h-10 w-8 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent text-3xl font-light leading-none text-white opacity-80 shadow-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)] transition hover:opacity-100 active:scale-95 sm:right-2 sm:w-10"
          >
            ›
          </button>
          {/* 하단 SEO/출처 오버레이(z-15)와 겹치지 않도록 슬라이드 점을 위로 */}
          <div className="absolute bottom-12 left-0 right-0 z-20 flex justify-center gap-1.5">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`슬라이드 ${i + 1}`}
                onClick={() => setIndex(i)}
                className={`h-2 rounded-full transition-all ${i === index ? 'w-6 bg-white' : 'w-2 bg-white/45'}`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
