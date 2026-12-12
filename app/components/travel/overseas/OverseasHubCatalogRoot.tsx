'use client'

import OverseasHubCatalogGallery from '@/app/components/travel/overseas/OverseasHubCatalogGallery'
import OverseasCountryCityNightsList from '@/app/components/travel/overseas/OverseasCountryCityNightsList'
import type { ResultItem } from '@/components/products/ProductResultsList'
import { filterOverseasHubCatalogByUrl } from '@/lib/overseas-hub-client-catalog-filter'
import {
  buildOverseasHubCatalogSectionsForUrl,
  type OverseasHubCatalogSection,
} from '@/lib/overseas-hub-catalog-sections'
import {
  EMPTY_OVERSEAS_HUB_CATALOG,
  ensureOverseasHubCatalog,
  peekOverseasHubCatalogItems,
} from '@/lib/overseas-hub-catalog-client'
import {
  getOverseasHubSearchParamsString,
  subscribeOverseasHubUrl,
} from '@/lib/overseas-hub-client-nav'
import { shouldEnsureOverseasHubFullCatalog } from '@/lib/overseas-hub-city-list-load'
import { resolveOverseasHubCatalogLoadPlan } from '@/lib/overseas-hub-catalog-load-plan'
import { fetchProductsBrowseClientJson } from '@/lib/products-browse-client-fetch'
import {
  buildOverseasHubBrowseQueryKey,
  overseasHubUrlNeedsServerGeoFetch,
} from '@/lib/products-browse-hub-query'
import {
  buildOverseasCountryCityNightsView,
  isOverseasCountryCityNightsListUrl,
  type OverseasCountryBlock,
  type OverseasListCatalogItem,
  type OverseasListEntry,
} from '@/lib/overseas-country-city-nights-list'
import { SITE_CONTENT_CLASS } from '@/lib/site-content-layout'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

type Props = {
  /** RSC가 매 soft-nav마다 갱신 — `useSearchParams` 미사용(허브 무한 리마운트 방지) */
  initialSearchParamsString: string
  hubGalleryRotationSeed: number
  /**
   * REGRESSION-FREEZE[seo-list-ssr-index]: 카탈로그 로딩 중 자리에 서버 렌더 상품 목록(JS 없이도 HTML 에 상품 링크) — manifest
   */
  ssrFallback?: ReactNode
  /** 나라 → 도시+박일 묶음 항목(서버 계산). 없거나 비면 기존 섹션 목록 */
  listEntries?: OverseasListEntry[]
}

/**
 * 해외 허브 상품 목록 —
 * - 상위탭(region-only): 전량 카탈로그 1회 + 클라이언트 필터
 * - 중·하: 워밍 카탈로그 있으면 즉시 클라이언트 필터 (메가메뉴 클릭 지연 제거)
 * - 중·하 cold(카탈로그 없음): 서버 geo WHERE fetch. 전량 카탈로그(limit=10000)는
 *   geo가 상한(500)에 닿아 잘렸을 때만 이어서 로드한다(첫 클릭 병행 제거).
 * - 하이드레이션 첫 effect(서버 스냅샷 '')는 실제 URL과 다르면 건너뛴다 — 국가·도시 페이지 cold 진입에서
 *   전량 카탈로그가 먼저 나가던 경로 제거 (`resolveOverseasHubCatalogLoadPlan`).
 * REGRESSION-FREEZE[overseas-hub-server-geo-fetch]: root wires server geo fetch — manifest
 * REGRESSION-FREEZE[overseas-hub-mega-warm-catalog-instant]: warm mid/leaf no server wait — manifest
 */
export default function OverseasHubCatalogRoot({
  initialSearchParamsString,
  hubGalleryRotationSeed,
  ssrFallback,
  listEntries,
}: Props) {
  const serverSearchParamsRef = useRef(initialSearchParamsString)
  const searchParamsString = useSyncExternalStore(
    subscribeOverseasHubUrl,
    getOverseasHubSearchParamsString,
    () => serverSearchParamsRef.current,
  )
  const [catalogItems, setCatalogItems] = useState<ResultItem[]>(EMPTY_OVERSEAS_HUB_CATALOG)
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [sections, setSections] = useState<OverseasHubCatalogSection[]>([])
  const [listBlocks, setListBlocks] = useState<OverseasCountryBlock<OverseasListCatalogItem>[] | null>(null)
  const [sectionsBusy, setSectionsBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rotationSeedRef = useRef(hubGalleryRotationSeed)
  const sectionsCacheRef = useRef(
    new Map<string, { sections: OverseasHubCatalogSection[]; blocks: OverseasCountryBlock<OverseasListCatalogItem>[] | null }>(),
  )
  const geoFetchGenRef = useRef(0)

  useEffect(() => {
    let cancelled = false
    const sp = new URLSearchParams(searchParamsString)

    // REGRESSION-FREEZE[overseas-hub-mega-warm-catalog-instant]: peek 있으면 mid/leaf도 즉시 — manifest
    const peek = peekOverseasHubCatalogItems()
    // REGRESSION-FREEZE[overseas-hub-no-hydration-full-catalog]: 하이드레이션 서버 스냅샷('')으로
    // 국가·도시 페이지에서 전량 카탈로그(limit=10000)를 먼저 쏘지 않음 — manifest
    const plan = resolveOverseasHubCatalogLoadPlan({
      renderedSearchParams: searchParamsString,
      liveSearchParams: typeof window === 'undefined' ? null : getOverseasHubSearchParamsString(),
      warmCatalogCount: peek.length,
    })
    if (plan === 'await-live-url') {
      return () => {
        cancelled = true
      }
    }

    if (plan === 'warm-catalog') {
      setCatalogItems(peek)
      setCatalogLoading(false)
      setError(null)
      // cold 대비: 백그라운드로 전량 카탈로그도 최신 유지
      void ensureOverseasHubCatalog().catch(() => {})
      return () => {
        cancelled = true
      }
    }

    if (plan === 'full-catalog') {
      setCatalogLoading(true)
      void ensureOverseasHubCatalog()
        .then((items) => {
          if (cancelled) return
          setCatalogItems(items)
          setCatalogLoading(false)
          setError(null)
        })
        .catch((e) => {
          if (cancelled) return
          setError(e instanceof Error ? e.message : '목록을 불러오지 못했습니다.')
          setCatalogLoading(false)
        })

      return () => {
        cancelled = true
      }
    }

    const gen = ++geoFetchGenRef.current
    setCatalogLoading(true)
    const queryKey = buildOverseasHubBrowseQueryKey(sp)
    // cold mid/leaf — 서버 geo만. 전량 카탈로그는 상한에 닿았을 때만.
    void fetchProductsBrowseClientJson(queryKey)
      .then((json) => {
        if (cancelled || gen !== geoFetchGenRef.current) return
        // warm이 중간에 채워졌으면 서버 결과로 덮지 않음 (이미 즉시 경로)
        const warm = peekOverseasHubCatalogItems()
        if (warm.length > 0) {
          setCatalogItems(warm)
          setCatalogLoading(false)
          setError(null)
          return
        }
        const items = (json.items ?? []) as ResultItem[]
        setCatalogItems(items)
        setCatalogLoading(false)
        setError(null)
        if (shouldEnsureOverseasHubFullCatalog(sp, items.length)) {
          void ensureOverseasHubCatalog()
            .then((catalog) => {
              if (cancelled || gen !== geoFetchGenRef.current) return
              if (catalog.length > 0) setCatalogItems(catalog)
            })
            .catch(() => {})
        }
      })
      .catch((e) => {
        if (cancelled || gen !== geoFetchGenRef.current) return
        const warm = peekOverseasHubCatalogItems()
        if (warm.length > 0) {
          setCatalogItems(warm)
          setCatalogLoading(false)
          setError(null)
          return
        }
        setError(e instanceof Error ? e.message : '목록을 불러오지 못했습니다.')
        setCatalogLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [searchParamsString])

  useEffect(() => {
    sectionsCacheRef.current.clear()
  }, [catalogItems, listEntries])

  useEffect(() => {
    if (catalogItems.length === 0) {
      setSections([])
      setListBlocks(null)
      setSectionsBusy(false)
      return
    }

    const cacheKey = searchParamsString
    const cached = sectionsCacheRef.current.get(cacheKey)
    if (cached) {
      setSections(cached.sections)
      setListBlocks(cached.blocks)
      setSectionsBusy(false)
      return
    }

    let cancelled = false
    setSectionsBusy(true)

    const run = () => {
      if (cancelled) return
      const sp = new URLSearchParams(searchParamsString)
      // REGRESSION-FREEZE[overseas-hub-mega-warm-catalog-instant]: 항상 URL 클라이언트 필터 — manifest
      // (서버 geo 결과도 동일 URL 필터로 재적용 — 과다 노출 방지)
      const filtered = filterOverseasHubCatalogByUrl(catalogItems, sp)
      const built = buildOverseasHubCatalogSectionsForUrl(filtered, sp)
      const blocks =
        listEntries && listEntries.length > 0 && filtered.length > 0 && isOverseasCountryCityNightsListUrl(sp)
          ? buildOverseasCountryCityNightsView<OverseasListCatalogItem>(filtered, listEntries)
          : null
      sectionsCacheRef.current.set(cacheKey, { sections: built, blocks })
      setSections(built)
      setListBlocks(blocks)
      setSectionsBusy(false)
    }

    // 메가메뉴 클릭 체감 지연: idle 대기 제거 — 즉시 필터
    const t = setTimeout(run, 0)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [catalogItems, searchParamsString, listEntries])

  const emptyMessage =
    error != null
      ? error
      : catalogItems.length === 0
        ? overseasHubUrlNeedsServerGeoFetch(searchParamsString)
          ? '선택한 조건에 맞는 상품이 없습니다.'
          : '목록을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.'
        : sections.length === 0
          ? '선택한 조건에 맞는 상품이 없습니다.'
          : '등록된 여행상품이 없습니다.'

  return (
    <div className={`${SITE_CONTENT_CLASS} pt-3 pb-6 sm:pt-4`}>
      {catalogLoading ? (
        ssrFallback ?? <p className="mt-10 text-center text-sm text-slate-500">불러오는 중…</p>
      ) : null}
      {error ? (
        <div className="mx-auto mt-10 max-w-lg px-4 text-center text-sm text-rose-800" role="alert">
          <p className="font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg border border-rose-300 bg-white px-4 py-2 font-semibold"
          >
            새로고침
          </button>
        </div>
      ) : null}
      {!catalogLoading && !error ? (
        <>
          {sectionsBusy && sections.length === 0 ? (
            <p className="mt-10 text-center text-sm text-slate-500">불러오는 중…</p>
          ) : null}
          {/* REGRESSION-FREEZE[mobile-departure-group-actual-airport]: 검색창 아래 패키지/자유여행 토글 없음 — manifest */}
          {listBlocks ? (
            <OverseasCountryCityNightsList blocks={listBlocks} />
          ) : (
            <OverseasHubCatalogGallery
              sections={sections}
              rotationSeed={rotationSeedRef.current}
              emptyMessage={emptyMessage}
            />
          )}
        </>
      ) : null}
    </div>
  )
}
