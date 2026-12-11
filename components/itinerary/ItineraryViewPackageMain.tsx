'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import type { TravelProduct, ScheduleDay } from '@/app/components/travel/TravelProductDetail'
import type { DepartureKeyFacts } from '@/lib/departure-key-facts'
import type { ProductMetaChip } from '@/lib/product-meta-chips'
import ProductHighlightPointsSection from '@/app/components/detail/ProductHighlightPointsSection'
import EsimProductDetailCrossSell from '@/app/components/travel/EsimProductDetailCrossSell'
import MustKnowEssentialsSection from '@/app/components/travel/MustKnowEssentialsSection'
import { filterPublicMustKnowItemsForTripReadiness } from '@/lib/public-must-know-display'
import { normalizeSupplierOrigin } from '@/lib/normalize-supplier-origin'
import { isAirHotelFreeListingForUi } from '@/lib/air-hotel-free-product-ui'
import { ItineraryExtraInfoBoxes } from '@/components/itinerary/ItineraryExtraInfoBoxes'
import { ScheduleDayItineraryBlocks } from '@/components/itinerary/ScheduleDayItineraryBlocks'
import SimilarItineraryDetailShelf from '@/app/components/detail/SimilarItineraryDetailShelf'
import { publicDayTitleRouteLine } from '@/lib/schedule-day-supplier-original'
import type { FlightStructuredBody } from '@/lib/public-product-extras'
import {
  departureKeyFactsToHeroSsotItineraryFlightDisplay,
  type ItineraryFlightLegDisplay,
} from '@/lib/flight-user-display'

function airportLabel(airport: string | null | undefined, code: string | null | undefined) {
  return airport?.trim() || code?.trim() || ''
}

function datetimeLabel(date: string | null | undefined, time: string | null | undefined) {
  return [date, time].filter((x) => x && String(x).trim()).join(' ')
}

function resolvePackageFlightDisplay(flightStructured: FlightStructuredBody | null | undefined) {
  const persisted = flightStructured?.modetourPersistedFlightStructured
  if (!persisted) return null
  const outbound = persisted.outbound
  const inbound = persisted.inbound
  const out =
    outbound &&
    (airportLabel(outbound.departureAirport, outbound.departureAirportCode) ||
      airportLabel(outbound.arrivalAirport, outbound.arrivalAirportCode) ||
      datetimeLabel(outbound.departureDate, outbound.departureTime))
      ? {
          from: airportLabel(outbound.departureAirport, outbound.departureAirportCode),
          to: airportLabel(outbound.arrivalAirport, outbound.arrivalAirportCode),
          departureAt: datetimeLabel(outbound.departureDate, outbound.departureTime),
          arrivalAt: datetimeLabel(outbound.arrivalDate, outbound.arrivalTime),
        }
      : null
  const inn =
    inbound &&
    (airportLabel(inbound.departureAirport, inbound.departureAirportCode) ||
      airportLabel(inbound.arrivalAirport, inbound.arrivalAirportCode) ||
      datetimeLabel(inbound.departureDate, inbound.departureTime))
      ? {
          from: airportLabel(inbound.departureAirport, inbound.departureAirportCode),
          to: airportLabel(inbound.arrivalAirport, inbound.arrivalAirportCode),
          departureAt: datetimeLabel(inbound.departureDate, inbound.departureTime),
          arrivalAt: datetimeLabel(inbound.arrivalDate, inbound.arrivalTime),
        }
      : null
  if (!out && !inn) return null
  return { outbound: out, inbound: inn }
}

type Props = {
  product: TravelProduct
  /** 달력 선택 출발일에 맞춘 항공 facts — 히어로 카드·일정 하단 항공편 SSOT */
  calendarAlignedDepartureFacts?: DepartureKeyFacts | null
  /** 출발일 선택 시 등록 템플릿 항공으로 되돌리지 않기 위함 */
  selectedDepartureIso?: string | null
  selectedDepartureFacts: DepartureKeyFacts | null
  periodContent: React.ReactNode
  travelCitiesLine: string
  reservationLine: string | null
  meetingDefault: string
  productMetaChips: ProductMetaChip[]
  omitBriefRows?: boolean
  showEsimCrossSell?: boolean
  selectedAdultKrw?: number | null
}

export function ItineraryViewPackageMain({
  product,
  calendarAlignedDepartureFacts = null,
  selectedDepartureIso = null,
  showEsimCrossSell = false,
  selectedAdultKrw = null,
}: Props) {
  const schedule = product.schedule ?? []
  const pageSize = 2
  const totalDays = schedule.length
  const pageCount = totalDays > 0 ? Math.ceil(totalDays / pageSize) : 0
  const [activePage, setActivePage] = useState<number | 'all'>(1)
  /** '일정 상세보기' — 펼친 뒤 1일차로 부드럽게 이동 */
  const [pendingDetailScroll, setPendingDetailScroll] = useState(false)
  const dayTabsBarRef = useRef<HTMLDivElement | null>(null)
  const firstDaySectionRef = useRef<HTMLElement | null>(null)

  const mustKnowFiltered = useMemo(
    () =>
      filterPublicMustKnowItemsForTripReadiness(
        product.mustKnowItems ?? [],
        normalizeSupplierOrigin(product.originSource) === 'hanatour' ? 10 : 6,
        product.originSource
      ),
    [product.mustKnowItems, product.originSource]
  )

  const flightDisplay = useMemo((): {
    outbound: ItineraryFlightLegDisplay | null
    inbound: ItineraryFlightLegDisplay | null
  } | null => {
    const fromHeroSsot = departureKeyFactsToHeroSsotItineraryFlightDisplay(calendarAlignedDepartureFacts)
    if (fromHeroSsot) return fromHeroSsot
    if (selectedDepartureIso?.trim()) return null
    return resolvePackageFlightDisplay(product.flightStructured)
  }, [calendarAlignedDepartureFacts, selectedDepartureIso, product.flightStructured])

  const isAirHotelFree = isAirHotelFreeListingForUi(product.listingKind)

  /**
   * tab390 — 모바일(390px)에서 사이트 헤더가 상단 줄 + 메뉴 줄로 72px보다 높아 sticky 일차 탭(top 72px, z-10)이
   * 헤더(z-50) 뒤로 숨던 문제. 패키지 상품만: 실제 사이트 헤더 높이를 재서 탭 바를 헤더 바로 아래에 붙인다.
   */
  const [siteHeaderOffsetPx, setSiteHeaderOffsetPx] = useState<number | null>(null)
  useEffect(() => {
    if (isAirHotelFree || typeof window === 'undefined') return
    const header = document.querySelector<HTMLElement>('header.sticky')
    if (!header) return
    const measure = () => {
      const pos = window.getComputedStyle(header).position
      if (pos !== 'sticky' && pos !== 'fixed') {
        setSiteHeaderOffsetPx(null)
        return
      }
      const h = Math.round(header.getBoundingClientRect().height)
      setSiteHeaderOffsetPx(h > 0 ? h : null)
    }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(header)
    window.addEventListener('resize', measure)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [isAirHotelFree])

  const extraProduct = useMemo(
    () => ({
      productType: product.productType,
      listingKind: product.listingKind ?? null,
      includedText: product.includedText,
      excludedText: product.excludedText,
      originSource: product.originSource,
      optionalToursStructured: product.optionalToursStructured,
      optionalToursPasteRaw: product.optionalToursPasteRaw ?? null,
      shoppingCount:
        normalizeSupplierOrigin(product.originSource) === 'hanatour'
          ? (product.shoppingVisitCountTotal ?? null)
          : (product.shoppingCount ?? product.shoppingVisitCountTotal ?? null),
      shoppingVisitCountTotal: product.shoppingVisitCountTotal ?? null,
      shoppingItems: product.shoppingItems,
      shoppingPasteRaw: product.shoppingPasteRaw ?? null,
      shoppingCautionNoticeRaw: product.shoppingNoticeRaw,
      shoppingStopsStructured: product.shoppingStopsStructured ?? null,
      reservationNoticeRaw: product.reservationNoticeRaw,
    }),
    [product]
  )

  const visibleSchedule = useMemo(() => {
    if (activePage === 'all' || pageCount === 0) return schedule
    const startDay = (activePage - 1) * pageSize + 1
    const endDay = Math.min(startDay + pageSize - 1, totalDays)
    return schedule.filter((d) => {
      const n = Number(d.day)
      return n >= startDay && n <= endDay
    })
  }, [schedule, activePage, pageCount, pageSize, totalDays])

  const lastScheduleDay = useMemo(() => {
    let max = 0
    for (const d of schedule) {
      const n = Math.floor(Number(d.day))
      if (Number.isFinite(n) && n >= 1 && n > max) max = n
    }
    return max
  }, [schedule])

  useEffect(() => {
    if (!pendingDetailScroll) return
    const raf = window.requestAnimationFrame(() => {
      setPendingDetailScroll(false)
      const target = firstDaySectionRef.current
      if (!target) return
      const bar = dayTabsBarRef.current
      // sticky 바가 아직 붙기 전이어도 '붙은 뒤' 기준(sticky top + 바 높이)으로 1일차 위치 계산
      const stickyTop = bar ? parseFloat(window.getComputedStyle(bar).top) || 0 : 0
      const offset = stickyTop + (bar ? bar.offsetHeight : 0) + 12
      const top = target.getBoundingClientRect().top + window.scrollY - offset
      window.scrollTo({ top: Math.max(top, 0), behavior: 'smooth' })
    })
    return () => window.cancelAnimationFrame(raf)
  }, [pendingDetailScroll, visibleSchedule])

  const openDetailFromDayOne = () => {
    // 접혀 있으면(페이지 보기) 전체 펼친 뒤 1일차로 이동
    if (activePage !== 'all') setActivePage('all')
    setPendingDetailScroll(true)
  }

  return (
    <div className="space-y-10 min-w-0">
      <ProductHighlightPointsSection
        highlightPoints={product.highlightPoints ?? null}
        highlightPointsRaw={product.highlightPointsRaw ?? null}
      />

      {/* 여행사별 비교 — 일정 위(묻히지 않게). similar-compare-design-1211 */}
      <SimilarItineraryDetailShelf shelf={product.similarItineraryShelf} selectedAdultKrw={selectedAdultKrw} productId={product.id} />

      <ItineraryExtraInfoBoxes product={extraProduct} section="top" />

      {totalDays > 0 ? (
        <div
          ref={dayTabsBarRef}
          data-testid="package-day-tabs-bar"
          className="sticky top-[72px] sm:top-20 z-30 -mx-1 bg-[#FAFAFC] border-b border-[#DAD4EE] py-3"
          style={siteHeaderOffsetPx != null ? { top: siteHeaderOffsetPx } : undefined}
        >
          {/* REGRESSION-FREEZE[day-tabs-actions-not-cut-1208]: 사장님 2026-12-08 02:03 「일정상세가 깨지네?」 — 일차 탭만 옆으로 넘기고,
              '전체 일정 펼치기'·'일정 상세보기' 버튼 묶음은 탭과 떼어 줄이지 않는다(일차가 많아도·모바일 폭에서도 잘리지 않음).
              모바일은 탭 한 줄(옆으로 넘김)+버튼 다음 줄, sm 이상은 탭이 줄바꿈되고 버튼 묶음은 자리가 없으면 다음 줄 — manifest */}
          <div className="flex flex-wrap items-center gap-2">
          <div data-testid="package-day-tabs-scroll" className="flex min-w-0 basis-full items-center gap-2 overflow-x-auto sm:basis-auto sm:flex-wrap sm:overflow-visible">
            {!isAirHotelFree ? (
              // tab390: 모바일은 '일정 상세보기'를 맨 앞에 — 옆으로 밀지 않아도 보이게 (sm 이상은 기존 순서)
              <button
                type="button"
                onClick={openDetailFromDayOne}
                className="shrink-0 px-4 py-2 rounded-full text-sm whitespace-nowrap transition bg-[#FAEED4] fit-tx-price hover:bg-[#F5E5B8] font-semibold sm:hidden"
              >
                일정 상세보기
              </button>
            ) : null}
            <span className="shrink-0 text-sm text-[#888780] font-medium whitespace-nowrap mr-2">전체 {totalDays}일</span>
            {Array.from({ length: pageCount }, (_, i) => {
              const pageNum = i + 1
              const startDay = i * pageSize + 1
              const endDay = Math.min(startDay + pageSize - 1, totalDays)
              const label = startDay === endDay ? `Day ${startDay}` : `Day ${startDay}-${endDay}`
              return (
                <button
                  key={pageNum}
                  type="button"
                  onClick={() => setActivePage(pageNum)}
                  className={`shrink-0 px-5 py-2 rounded-full text-sm whitespace-nowrap transition ${
                    activePage === pageNum
                      ? 'bg-bt-text-navy text-white font-medium'
                      : 'bg-[#F5F2EA] fit-tx-meta hover:bg-[#E5DFC8] font-semibold'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>
          <div data-testid="package-day-tabs-actions" className="flex shrink-0 items-center gap-2">
            <span className="mx-1 hidden text-[#DAD4EE] sm:inline">|</span>
            <button
              type="button"
              onClick={() => setActivePage('all')}
              className={`px-5 py-2 rounded-full text-sm whitespace-nowrap transition ${
                activePage === 'all' ? 'bg-bt-brand-gold-strong fit-tx-primary font-bold' : 'bg-[#FAEED4] fit-tx-price hover:bg-[#F5E5B8] font-semibold'
              }`}
            >
              전체 일정 펼치기
            </button>
            <button
              type="button"
              onClick={openDetailFromDayOne}
              className={`px-5 py-2 rounded-full text-sm whitespace-nowrap transition bg-[#FAEED4] fit-tx-price hover:bg-[#F5E5B8] font-semibold${
                !isAirHotelFree ? ' hidden sm:inline-flex' : ''
              }`}
            >
              일정 상세보기
            </button>
          </div>
          </div>
        </div>
      ) : null}

      {schedule.length > 0 ? (
        <section className="space-y-8">
          <h2 className="border-l-4 border-bt-text-navy pl-3 text-lg md:text-xl font-black tracking-tight fit-tx-primary">
            일정
          </h2>
          {isAirHotelFree ? (
            <p className="bt-wrap rounded-xl border border-amber-200/80 bg-amber-50/90 px-4 py-3 text-center text-sm font-semibold text-amber-950">
              아래보시는 일정은 예시 일정입니다.
            </p>
          ) : null}
          {visibleSchedule.map((day, idx) => {
            const sd = day as ScheduleDay
            const dayNum = Math.floor(Number(sd.day))
            // REGRESSION-FREEZE[itinerary-detail-route-under-title]: 제목 아래 경로 한 줄 — manifest
            const routeLine = publicDayTitleRouteLine(sd)

            return (
              <section
                key={`${day.day}-${idx}`}
                ref={idx === 0 ? firstDaySectionRef : undefined}
                className="space-y-4 scroll-mt-28"
              >
                <div className="border-b border-[#DAD4EE] pb-4">
                  <p className="text-xs font-bold tracking-widest fit-tx-gold mb-1">DAY {day.day}</p>
                  <h3 className="text-2xl md:text-3xl font-black fit-tx-primary mb-2">
                    {sd.title || `Day ${day.day}`}
                  </h3>
                  {routeLine ? (
                    <p className="text-sm font-medium text-slate-800" data-day-route-line="">
                      {routeLine}
                    </p>
                  ) : null}
                </div>
                <ScheduleDayItineraryBlocks
                  day={sd}
                  hotelNames={product.hotelNames ?? null}
                  hotelSummaryText={product.hotelSummaryText ?? null}
                  isLastScheduleRow={lastScheduleDay > 0 && dayNum === lastScheduleDay}
                />
              </section>
            )
          })}
        </section>
      ) : (
        <p className="text-sm fit-tx-meta">등록된 일정 요약이 없습니다.</p>
      )}

      {/* REGRESSION-FREEZE[public-itinerary-route-map-removed]: 공개 상세에 동선지도 칸을 두지 않는다 — manifest */}
      {flightDisplay ? (
        <section aria-labelledby="product-flight-heading">
          <h2
            id="product-flight-heading"
            className="mb-3 border-l-4 border-bt-text-navy pl-3 text-lg md:text-xl font-black tracking-tight fit-tx-primary"
          >
            항공편
          </h2>
          <div className="rounded-2xl bg-white border border-[#DAD4EE] px-6 py-5 space-y-3">
            {flightDisplay.outbound ? (
              <div className="flex flex-wrap items-center gap-3 text-sm fit-tx-primary">
                <span className="rounded-full bg-bt-text-navy text-white px-2.5 py-1 text-xs font-bold">출국</span>
                {flightDisplay.outbound.from ? <span className="font-semibold">{flightDisplay.outbound.from}</span> : null}
                {flightDisplay.outbound.departureAt ? (
                  <span className="tabular-nums">{flightDisplay.outbound.departureAt}</span>
                ) : null}
                <span className="text-[#DAD4EE]">→</span>
                {flightDisplay.outbound.to ? <span className="font-semibold">{flightDisplay.outbound.to}</span> : null}
                {flightDisplay.outbound.arrivalAt ? (
                  <span className="tabular-nums">{flightDisplay.outbound.arrivalAt}</span>
                ) : null}
              </div>
            ) : null}
            {flightDisplay.inbound ? (
              <div className="flex flex-wrap items-center gap-3 text-sm fit-tx-primary">
                <span className="rounded-full bg-bt-text-navy text-white px-2.5 py-1 text-xs font-bold">귀국</span>
                {flightDisplay.inbound.from ? <span className="font-semibold">{flightDisplay.inbound.from}</span> : null}
                {flightDisplay.inbound.departureAt ? (
                  <span className="tabular-nums">{flightDisplay.inbound.departureAt}</span>
                ) : null}
                <span className="text-[#DAD4EE]">→</span>
                {flightDisplay.inbound.to ? <span className="font-semibold">{flightDisplay.inbound.to}</span> : null}
                {flightDisplay.inbound.arrivalAt ? (
                  <span className="tabular-nums">{flightDisplay.inbound.arrivalAt}</span>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      <ItineraryExtraInfoBoxes product={extraProduct} section="bottom" />

      {mustKnowFiltered.length > 0 ? (
        <section>
          <h2 className="mb-3 border-l-4 border-bt-text-navy pl-3 text-lg md:text-xl font-black tracking-tight fit-tx-primary">
            핵심 정보
          </h2>
          <div className="rounded-2xl border border-[#DAD4EE] bg-white p-4 sm:p-6">
            <MustKnowEssentialsSection
              items={mustKnowFiltered}
              layout="desktop"
              originSource={product.originSource}
            />
          </div>
        </section>
      ) : null}

      {showEsimCrossSell ? (
        <EsimProductDetailCrossSell
          primaryDestination={product.primaryDestination ?? product.destination}
        />
      ) : null}
    </div>
  )
}
