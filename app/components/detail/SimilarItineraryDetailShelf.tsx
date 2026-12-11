'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { formatCompareDayLabel, formatCompareWeekPriceLabel } from '@/lib/similar-itinerary-compare-week'
import {
  formatAdultPriceDelta,
  pickSimilarListPins,
  type SimilarItineraryDetailCard,
  type SimilarItineraryDetailShelf as ShelfModel,
} from '@/lib/similar-itinerary-detail-shelf'

/**
 * REGRESSION-FREEZE[similar-compare-design-1211]: 사장님 2026-12-11 「여행사별 비교하기도 눈에 보이지 않으니 디자인셋팅도 다시하라」.
 * 버튼·모달 뒤에 숨기지 않고 일정 위에 펼친 표로 보인다: 출발 주간 선택(기본 = 여행사 2곳 이상 가장 가까운 주) ·
 * 여행사 · 박일 · 출발공항(지방출발 표시) · 그 주 1인 가격(저장 출발가만, 새 가격 계산 없음) · 상품 링크 — manifest
 */
type SortKey = 'price' | 'date' | 'supplier'

const VISIBLE_COUNT = 5

const AIRPORT_KO: Record<string, string> = {
  incheon: '인천',
  gimpo: '김포',
  busan: '부산(김해)',
  daegu: '대구',
  cheongju: '청주',
  jeju: '제주',
}
const REGIONAL = new Set(['busan', 'daegu', 'cheongju', 'jeju'])

/** 묶음 출발공항 키 → 화면 표기. 지방 출발이면 regional=true(지방출발 표시) */
export function similarShelfAirportDisplay(key: string | null | undefined): { label: string; regional: boolean } | null {
  const parts = String(key ?? '')
    .split('+')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
  if (!parts.length) return null
  const label = parts.map((x) => AIRPORT_KO[x] ?? x).join('·')
  return { label: `${label} 출발`, regional: parts.some((x) => REGIONAL.has(x)) }
}

function shortDeparture(label: string, count: number): string {
  const dated = label.match(/(\d{1,2}\/\d{1,2}\([^)]+\))/)
  const nearest = dated?.[1]
  if (!nearest) return label
  if (count > 1) return `${nearest} · ${count}일`
  return nearest
}

type WeekPick = { adultKrw: number; dateYmd: string } | null

function weekPickOf(card: SimilarItineraryDetailCard, weekStartYmd: string | null): WeekPick {
  if (!weekStartYmd) return null
  return card.weekPrices?.find((w) => w.weekStartYmd === weekStartYmd) ?? null
}

function AirportChip({ airport }: { airport: { label: string; regional: boolean } | null }) {
  if (!airport) return null
  return airport.regional ? (
    <span className="inline-flex items-center rounded-full bg-bt-brand-gold px-2 py-0.5 text-[11px] font-bold text-bt-title">
      지방출발 · {airport.label}
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-bt-border px-2 py-0.5 text-[11px] font-medium text-bt-body">
      {airport.label}
    </span>
  )
}

function AgencyBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span
        aria-hidden
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-bt-brand-blue-soft text-[11px] font-bold text-bt-brand-blue-strong"
      >
        {label.slice(0, 1)}
      </span>
      <span className="truncate text-sm font-bold text-bt-card-title">{label}</span>
    </span>
  )
}

function Row({
  card,
  anchorAdultKrw,
  pinLabel,
  weekStartYmd,
  airport,
}: {
  card: SimilarItineraryDetailCard
  anchorAdultKrw: number | null
  pinLabel?: string
  weekStartYmd: string | null
  airport: { label: string; regional: boolean } | null
}) {
  const pick = weekPickOf(card, weekStartYmd)
  const adult = pick ? pick.adultKrw : card.adultKrw
  const delta = formatAdultPriceDelta(adult, anchorAdultKrw)
  const departure = pick ? formatCompareDayLabel(pick.dateYmd) : shortDeparture(card.departureLabel, card.departureCount)
  const priceText = pick ? formatCompareWeekPriceLabel(pick.adultKrw) : card.priceLabel
  return (
    <li className="border-b border-bt-border-soft last:border-b-0">
      <Link
        href={card.href}
        data-similar-card=""
        data-adult={adult ?? ''}
        data-delta={delta ?? ''}
        className="group grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-3 py-3 outline-none hover:bg-bt-surface-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bt-card-accent-strong sm:grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_7rem_8rem] sm:gap-x-4 sm:px-4"
      >
        <span className="min-w-0 sm:col-start-1 sm:row-start-1">
          <AgencyBadge label={card.supplierLabel} />
        </span>
        <span className="text-right sm:col-start-5 sm:row-span-2 sm:row-start-1">
          <span className="block text-base font-extrabold tabular-nums text-bt-title">{priceText}</span>
          {delta ? <span className="block text-[11px] font-medium text-bt-meta">{delta}</span> : null}
        </span>
        <span className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-1 sm:row-start-2">
          {pinLabel ? (
            <span className="mb-0.5 inline-block rounded bg-bt-brand-blue-soft px-1.5 py-0.5 text-[11px] font-semibold text-bt-brand-blue-strong">
              {pinLabel}
            </span>
          ) : null}
          <span className="line-clamp-2 text-sm font-medium text-bt-title group-hover:underline">{card.title}</span>
        </span>
        <span className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-bt-body sm:hidden">
          <span className="font-semibold text-bt-card-title">{card.durationLabel}</span>
          <span aria-hidden>·</span>
          <span>{airport?.label ?? '출발공항 정보 없음'}</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{pick ? `이 주 ${departure}` : `가장 가까운 ${departure}`}</span>
          <span className="ml-auto font-semibold text-bt-card-accent-strong">상품 보기 →</span>
        </span>
        <span className="hidden text-sm font-semibold text-bt-card-title sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:block">{card.durationLabel}</span>
        <span className="hidden text-xs text-bt-body sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:block">{airport?.label ?? '정보 없음'}</span>
        <span className="hidden text-xs tabular-nums text-bt-body sm:col-start-4 sm:row-span-2 sm:row-start-1 sm:block">
          {pick ? departure : <span className="text-bt-meta">이 주 출발 없음</span>}
          {pick ? null : <span className="block text-[11px] text-bt-meta">가장 가까운 {departure}</span>}
        </span>
      </Link>
    </li>
  )
}

/**
 * REGRESSION-FREEZE[detail-speed-stream-1208]: 사장님 2026-12-08 01:56 「속도는 세 가지 다 하고」 —
 * 서버가 묶음을 넘기지 않은 상세(shelf === undefined)는 본문을 먼저 그린 뒤 이 상품 묶음을 따로 받아 그린다(상품별 10분 캐시 API). 내용·정렬·표시는 그대로 — manifest
 */
export default function SimilarItineraryDetailShelf({
  shelf,
  selectedAdultKrw = null,
  productId,
}: {
  shelf: ShelfModel | null | undefined
  /** 예약 패널에 보이는 선택 출발일의 성인 1인 가격. 출발일이 바뀌면 이 값이 바뀐다. */
  selectedAdultKrw?: number | null
  /** shelf 를 서버가 안 넘겼을 때 따로 받아 올 상품 id */
  productId?: string | number | null
}) {
  if (shelf === undefined && productId != null && String(productId)) {
    return <SimilarItineraryDetailShelfDeferred productId={String(productId)} selectedAdultKrw={selectedAdultKrw} />
  }
  return <SimilarItineraryDetailShelfView shelf={shelf} selectedAdultKrw={selectedAdultKrw} />
}

export function similarShelfApiPath(productId: string): string {
  return `/api/products/${encodeURIComponent(productId)}/similar-shelf`
}

function SimilarItineraryDetailShelfDeferred({ productId, selectedAdultKrw }: { productId: string; selectedAdultKrw: number | null }) {
  const [loaded, setLoaded] = useState<ShelfModel | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    fetch(similarShelfApiPath(productId))
      .then((r) => (r.ok ? r.json() : { shelf: null }))
      .then((j: { shelf?: ShelfModel | null }) => {
        if (alive) setLoaded(j?.shelf ?? null)
      })
      .catch(() => {
        if (alive) setLoaded(null)
      })
    return () => {
      alive = false
    }
  }, [productId])
  if (!loaded) return null
  return <SimilarItineraryDetailShelfView shelf={loaded} selectedAdultKrw={selectedAdultKrw} />
}

function SimilarItineraryDetailShelfView({
  shelf,
  selectedAdultKrw = null,
}: {
  shelf: ShelfModel | null | undefined
  selectedAdultKrw?: number | null
}) {
  const [sort, setSort] = useState<SortKey>('price')
  const [expanded, setExpanded] = useState(false)
  const weekOptions = shelf?.weekOptions ?? []
  const [week, setWeek] = useState<string | null>(shelf?.weekStartYmd ?? weekOptions[0]?.weekStartYmd ?? null)
  const airport = similarShelfAirportDisplay(shelf?.departureAirport)

  const cards = useMemo(() => {
    const copy = [...(shelf?.cards ?? [])]
    const priceOf = (c: SimilarItineraryDetailCard) => weekPickOf(c, week)?.adultKrw ?? c.priceSort
    // 고른 주에 출발이 있는 여행사를 먼저(같은 주 비교), 그다음 정렬 기준
    const inWeek = (c: SimilarItineraryDetailCard) => (week && !weekPickOf(c, week) ? 1 : 0)
    copy.sort((a, b) => {
      const w = inWeek(a) - inWeek(b)
      if (w !== 0) return w
      if (sort === 'supplier') return a.supplierLabel.localeCompare(b.supplierLabel, 'ko')
      if (sort === 'date') {
        if (!a.departureSort && !b.departureSort) return 0
        if (!a.departureSort) return 1
        if (!b.departureSort) return -1
        return a.departureSort.localeCompare(b.departureSort)
      }
      const pa = priceOf(a)
      const pb = priceOf(b)
      if (pa == null && pb == null) return 0
      if (pa == null) return 1
      if (pb == null) return -1
      return pa - pb
    })
    return copy
  }, [shelf, sort, week])

  const anchorAdultKrw =
    selectedAdultKrw != null && selectedAdultKrw > 0 ? selectedAdultKrw : (shelf?.anchorAdultKrw ?? null)
  const pins = useMemo(() => pickSimilarListPins(cards, anchorAdultKrw), [cards, anchorAdultKrw])
  const pinLabelById = useMemo(() => new Map(pins.map((pin) => [pin.id, pin.labels.join(' · ')])), [pins])
  const visible = expanded ? cards : cards.slice(0, VISIBLE_COUNT + pins.length)
  const hiddenCount = cards.length - visible.length
  const agencyCount = new Set(cards.map((c) => c.supplierKey)).size
  const weekAgencyCount = week ? new Set(cards.filter((c) => weekPickOf(c, week)).map((c) => c.supplierKey)).size : 0

  if (!shelf || cards.length === 0) return null

  return (
    <section
      aria-labelledby="similar-itinerary-heading"
      data-similar-shelf=""
      data-selected-adult={anchorAdultKrw ?? ''}
      className="rounded-2xl border border-bt-border bg-bt-surface shadow-sm"
    >
      <div className="border-b border-bt-border-soft px-4 pb-3 pt-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2
            id="similar-itinerary-heading"
            className="border-l-4 border-bt-text-navy pl-3 text-lg font-black tracking-tight text-bt-card-title md:text-xl"
          >
            여행사별 비교
          </h2>
          <span className="text-xs font-semibold text-bt-meta">
            비슷한 일정 · 여행사 {agencyCount}곳 · 상품 {cards.length}개
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-bt-body">
          <span className="inline-flex items-center rounded-full border border-bt-border px-2 py-0.5 text-[11px] font-medium">
            {shelf.placeLabel}
          </span>
          <span className="inline-flex items-center rounded-full border border-bt-border px-2 py-0.5 text-[11px] font-semibold text-bt-card-title">
            {shelf.durationLabel}
          </span>
          <AirportChip airport={airport} />
          {shelf.widened ? <span className="text-[11px] text-bt-meta">하루 차이 포함</span> : null}
        </div>
      </div>

      {weekOptions.length > 0 ? (
        <div className="border-b border-bt-border-soft px-4 py-3 sm:px-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-bt-card-title">출발 주간</span>
            {week ? <span className="text-[11px] text-bt-meta">이 주 출발 여행사 {weekAgencyCount}곳</span> : null}
          </div>
          <div role="radiogroup" aria-label="출발 주간" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {weekOptions.map((o) => {
              const on = o.weekStartYmd === week
              return (
                <button
                  key={o.weekStartYmd}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-similar-week={o.weekStartYmd}
                  onClick={() => setWeek(o.weekStartYmd)}
                  className={`shrink-0 rounded-lg border px-3 py-1.5 text-left outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bt-card-accent-strong ${
                    on
                      ? 'border-bt-brand-blue-strong bg-bt-brand-blue-soft text-bt-brand-blue-strong'
                      : 'border-bt-border bg-bt-surface text-bt-body hover:bg-bt-surface-soft'
                  }`}
                >
                  <span className="block whitespace-nowrap text-xs font-bold tabular-nums">{o.label}</span>
                  <span className="block text-[11px] text-bt-meta">여행사 {o.supplierCount}곳</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2 px-4 pt-2 sm:px-5">
        <label className="flex items-center gap-1.5 text-xs text-bt-meta">
          정렬
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
            className="rounded-md border border-bt-border bg-bt-surface px-1.5 py-1 text-xs text-bt-title outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bt-card-accent-strong"
          >
            <option value="price">가격 낮은 순</option>
            <option value="date">출발 빠른 순</option>
            <option value="supplier">공급사</option>
          </select>
        </label>
      </div>

      <div className="hidden grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_7rem_8rem] gap-x-4 border-b border-bt-border-soft px-4 pb-2 pt-1 text-[11px] font-semibold text-bt-meta sm:mx-1 sm:grid">
        <span>여행사 · 상품</span>
        <span>박일</span>
        <span>출발공항</span>
        <span>이 주 출발</span>
        <span className="text-right">1인 가격</span>
      </div>
      <ul data-similar-panel="" className="sm:mx-1">
        {visible.map((card) => (
          <Row
            key={card.id}
            card={card}
            anchorAdultKrw={anchorAdultKrw}
            pinLabel={pinLabelById.get(card.id)}
            weekStartYmd={week}
            airport={airport}
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-4 pt-2 sm:px-5">
        {cards.length > VISIBLE_COUNT + pins.length ? (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="text-sm font-medium text-bt-card-accent-strong underline-offset-4 hover:underline"
          >
            {expanded ? '접기' : `더 보기 ${hiddenCount}개`}
          </button>
        ) : (
          <span />
        )}
        {shelf.compareHref ? (
          <Link
            href={shelf.compareHref}
            className="inline-flex rounded-md border border-bt-brand-blue-strong px-2 py-1 text-xs text-bt-meta underline-offset-2 hover:underline"
          >
            같은 일정, 공급사별 사실 비교
          </Link>
        ) : null}
      </div>
      <p className="px-4 pb-4 text-[11px] text-bt-meta sm:px-5">가격은 각 여행사 출발일의 성인 1인 등록가입니다. 추천·우위 표시가 아닙니다.</p>
    </section>
  )
}
