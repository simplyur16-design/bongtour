'use client'

import { useCallback, useEffect, useState } from 'react'
import SafeImage from '@/app/components/SafeImage'
import PublicImageBottomOverlay from '@/app/components/ui/PublicImageBottomOverlay'
import { scheduleDayImageAiRightLabel } from '@/lib/schedule-day-image-ai-label-display'
import { formatMealDisplay, formatScheduleDayHotelLine } from '@/lib/hotel-meal-display'
import { resolvePublicScheduleDayDescription } from '@/lib/public-schedule-display'
import { resolveScheduleThumbCaption } from '@/lib/schedule-image-thumb-caption'
import type { ScheduleDaySupplierOriginal } from '@/lib/schedule-day-supplier-original'
import { ScheduleDaySupplierOriginalToggle } from '@/components/itinerary/ScheduleDaySupplierOriginalToggle'
import { Bed, UtensilsCrossed, X } from 'lucide-react'

const CATEGORY = {
  hotel: { color: '#C9C2E3', icon: Bed, chipBg: '#EFEDF8', chipText: '#534AB7', iconColor: '#534AB7', label: '숙소' },
  meal: { color: 'var(--bt-brand-gold-strong)', icon: UtensilsCrossed, chipBg: '#FAEEDA', chipText: '#85510B', iconColor: 'white', label: '식사' },
} as const

/** 숙소·식사 카드(min-h 5.5rem)×2 + gap-3 — 썸네일 열 높이 */
const HOTEL_MEAL_STACK_H = 'h-[calc(5.5rem*2+0.75rem)]'

export type ScheduleDayItineraryBlocksDay = {
  day: number
  title?: string | null
  description?: string | null
  imageKeyword?: string | null
  imageKeyword2?: string | null
  imageUrl?: string | null
  imageUrl2?: string | null
  imageDisplayName?: string | null
  imageDisplayName2?: string | null
  imagePhotographer?: string | null
  imageSource?: string | null
  imagePhotographer2?: string | null
  imageSource2?: string | null
  imageIsGenerated?: boolean | null
  imageIsGenerated2?: boolean | null
  hotelText?: string | null
  breakfastText?: string | null
  lunchText?: string | null
  dinnerText?: string | null
  mealSummaryText?: string | null
  meals?: string | null
  routeText?: string | null
  /** 공급사 원문(일차) — 있으면 '자세한 일정 보기' 토글 */
  supplierOriginal?: ScheduleDaySupplierOriginal | null
}

type Props = {
  day: ScheduleDayItineraryBlocksDay
  hotelNames?: string[] | null
  hotelSummaryText?: string | null
  isLastScheduleRow?: boolean
}

type ThumbOverlayProps = {
  src: string
  leftLabel?: string | null
  rightLabel?: string | null
}

function ScheduleDayImageLightbox({
  src,
  alt,
  leftLabel,
  rightLabel,
  onClose,
}: {
  src: string
  alt: string
  leftLabel?: string | null
  rightLabel?: string | null
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="일정 사진 확대"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-bt-text-navy shadow"
        aria-label="닫기"
      >
        <X size={22} />
      </button>
      <div
        className="relative max-h-[85vh] max-w-[min(960px,100%)] w-full overflow-hidden rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <SafeImage
          src={src}
          alt={alt}
          width={1200}
          height={800}
          className="max-h-[85vh] w-full object-contain"
        />
        <PublicImageBottomOverlay leftLabel={leftLabel} rightLabel={rightLabel} />
      </div>
    </div>
  )
}

function DayThumb({
  src,
  alt,
  caption,
  leftLabel,
  rightLabel,
  onOpen,
}: {
  src: string
  alt: string
  caption?: string | null
  leftLabel?: string | null
  rightLabel?: string | null
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={caption ?? alt}
      className="group relative h-full min-h-0 w-full overflow-hidden rounded-lg border border-[#DAD4EE] bg-[#CFC8B8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#85510B]"
    >
      {/* 상품 상세 속도(1208): 로딩 중에는 흰 칸 대신 배경색, 칸 크기에 맞춘 사진(srcset) — detail-speed-images-1208 */}
      <SafeImage src={src} alt={alt} fill className="object-cover transition group-hover:scale-[1.02]" sizes="(max-width: 768px) 50vw, 240px" responsiveNcloud />
      <PublicImageBottomOverlay leftLabel={leftLabel} rightLabel={rightLabel} />
    </button>
  )
}

export function ScheduleDayItineraryBlocks({ day, hotelNames, hotelSummaryText, isLastScheduleRow }: Props) {
  const [lightbox, setLightbox] = useState<
    ({ src: string; alt: string } & ThumbOverlayProps) | null
  >(null)
  const closeLightbox = useCallback(() => setLightbox(null), [])

  const hotelLine = formatScheduleDayHotelLine({
    hotelNames: hotelNames ?? null,
    hotelSummaryText: hotelSummaryText ?? null,
    dayHotelText: day.hotelText ?? null,
    isLastScheduleRow: Boolean(isLastScheduleRow),
    dayDescription: day.description ?? null,
  })
  const mealLines = formatMealDisplay({
    breakfastText: day.breakfastText,
    lunchText: day.lunchText,
    dinnerText: day.dinnerText,
    mealSummaryText: day.mealSummaryText,
    mealsLegacy: day.meals ?? null,
  })
  const mealLine = mealLines.length > 0 ? mealLines.join(', ') : null
  const hotelCat = CATEGORY.hotel
  const mealCat = CATEGORY.meal
  const HotelIcon = hotelCat.icon
  const MealIcon = mealCat.icon

  const url1 = day.imageUrl?.trim() || null
  const url2 = day.imageUrl2?.trim() || null
  const caption1 = resolveScheduleThumbCaption({
    imageKeyword: day.imageKeyword,
    imageDisplayNameManual: day.imageDisplayName,
  })
  const caption2 = resolveScheduleThumbCaption({
    imageKeyword: day.imageKeyword2,
    imageDisplayNameManual: day.imageDisplayName2,
  })
  const thumbs: Array<{
    src: string
    alt: string
    caption: string | null
    leftLabel: string | null
    rightLabel: string | null
  }> = []
  if (url1) {
    thumbs.push({
      src: url1,
      alt: caption1 || `Day ${day.day} itinerary photo`,
      caption: caption1,
      leftLabel: caption1,
      rightLabel: scheduleDayImageAiRightLabel(day.imageIsGenerated),
    })
  }
  if (url2 && url2 !== url1) {
    thumbs.push({
      src: url2,
      alt: caption2 || `Day ${day.day} itinerary photo 2`,
      caption: caption2,
      leftLabel: caption2,
      rightLabel: scheduleDayImageAiRightLabel(day.imageIsGenerated2),
    })
  }

  return (
    <>
      <div className="space-y-3">
        {(() => {
          // arrival 스킵 등으로 description이 비면 슬롯 자체 숨김 (빈 박스·대체 문구 금지)
          const desc = resolvePublicScheduleDayDescription(day.description)
          return desc ? (
            <article className="flex gap-3 rounded-2xl bg-white border border-[#DAD4EE] p-4">
              <div className="rounded-xl bg-bt-text-navy text-white w-12 h-12 flex items-center justify-center text-xl shrink-0">
                📋
              </div>
              <div className="flex-1 min-w-0">
                <span className="inline-block rounded-full bg-[#EFEDF8] px-2.5 py-0.5 text-xs font-semibold fit-tx-primary mb-2">
                  일정 요약
                </span>
                <p className="text-sm fit-tx-primary whitespace-pre-line leading-relaxed">{desc}</p>
              </div>
            </article>
          ) : null
        })()}

        <ScheduleDaySupplierOriginalToggle day={day} />

        {(hotelLine || mealLine || thumbs.length > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
            <div className="space-y-3 min-w-0">
            {hotelLine ? (
              <article className="flex gap-2.5 rounded-2xl bg-white border border-[#DAD4EE] p-3 min-h-[5.5rem]">
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: hotelCat.color }}
                >
                  <HotelIcon size={18} color={hotelCat.iconColor} strokeWidth={1.8} />
                </div>
                <div className="flex-1 min-w-0">
                  <span
                    className="inline-block rounded-full px-2 py-0.5 text-[10px] font-medium mb-1 tracking-wide"
                    style={{ background: hotelCat.chipBg, color: hotelCat.chipText }}
                  >
                    {hotelCat.label}
                  </span>
                  <p className="text-xs sm:text-sm fit-tx-primary leading-snug line-clamp-4">{hotelLine}</p>
                </div>
              </article>
            ) : null}
            {mealLine ? (
              <article className="flex gap-2.5 rounded-2xl bg-white border border-[#DAD4EE] p-3 min-h-[5.5rem]">
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: mealCat.color }}
                >
                  <MealIcon size={18} color={mealCat.iconColor} strokeWidth={1.8} />
                </div>
                <div className="flex-1 min-w-0">
                  <span
                    className="inline-block rounded-full px-2 py-0.5 text-[10px] font-medium mb-1 tracking-wide"
                    style={{ background: mealCat.chipBg, color: mealCat.chipText }}
                  >
                    {mealCat.label}
                  </span>
                  <p className="text-xs sm:text-sm fit-tx-primary leading-snug line-clamp-4">{mealLine}</p>
                </div>
              </article>
            ) : null}
            </div>
            {thumbs.length > 0 ? (
              <div
                className={`grid gap-2 ${HOTEL_MEAL_STACK_H} w-full min-w-0 ${
                  thumbs.length === 1 ? 'grid-cols-1 max-w-[50%] justify-self-end' : 'grid-cols-2'
                }`}
              >
                {thumbs.map((t) => (
                  <DayThumb
                    key={t.src}
                    src={t.src}
                    alt={t.alt}
                    caption={t.caption}
                    leftLabel={t.leftLabel}
                    rightLabel={t.rightLabel}
                    onOpen={() => setLightbox(t)}
                  />
                ))}
              </div>
            ) : (
              <div className="hidden sm:block" aria-hidden />
            )}
          </div>
        )}
      </div>

      {lightbox ? (
        <ScheduleDayImageLightbox
          src={lightbox.src}
          alt={lightbox.alt}
          leftLabel={lightbox.leftLabel}
          rightLabel={lightbox.rightLabel}
          onClose={closeLightbox}
        />
      ) : null}
    </>
  )
}
