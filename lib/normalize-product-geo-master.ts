/**
 * I-6: 트리 키 → 마스터 Continent/Country/City 정합 + 보수적 다국가 자동 태그.
 */
import type { Prisma } from '@prisma/client'
import { resolveProductCityToKoreanDisplay, resolveProductCountryToKoreanDisplay } from '@/lib/browse-country-url-resolve'
import { BROWSE_SLUG_PREFER_TREE_KR_LABEL, koreanCountryLabelFromBrowseSlug } from '@/lib/location-url-slugs'
import { buildMultiCountryDetectionHaystack, termAppearsInHaystack } from '@/lib/geo-haystack-match'
import {
  blankTransitHubTerms,
  lineHasHubCityTour,
  sanitizeScheduleTextForCountryDetection,
  stripNonVisitGeoPhrases,
} from '@/lib/geo-country-evidence-sanitize'
import { matchMegaMenuSsotCityKeysInHaystack } from '@/lib/mega-menu-ssot-city-keys'
import {
  findGroupKeyForCountryKey,
  matchTokensForCountryShallow,
  matchTokensForLeaf,
  OVERSEAS_LOCATION_TREE_CLEAN,
} from '@/lib/overseas-location-tree'
import {
  isMultiCityClusterNode,
  mapTreeKeysToMasterKeys,
  masterCountryKeyFromLatinCaribbeanSouthAmericaTerm,
  type MapTreeKeysInput,
  type MapTreeKeysResult,
} from '@/lib/product-master-mapping'
import type { ProductLocationKeyPrismaFields } from '@/lib/product-location-key-match'
import { continentTabIdForMatch } from '@/lib/unified-location-tree'

/** `mapTreeKeysToMaster` 명세 — I-3 `mapTreeKeysToMasterKeys` 별칭 */
export function mapTreeKeysToMaster(input: MapTreeKeysInput): MapTreeKeysResult {
  return mapTreeKeysToMasterKeys(input)
}

function fallbackBrowseKoreanLabels(d: ProductLocationKeyPrismaFields): {
  country: string | null
  city: string | null
} {
  const slugForKr = (d.countryKey ?? d.country ?? '').trim().toLowerCase()
  const fromResolve =
    resolveProductCountryToKoreanDisplay(d.country) ??
    resolveProductCountryToKoreanDisplay(d.countryKey)
  const treeLabelOverride =
    slugForKr && BROWSE_SLUG_PREFER_TREE_KR_LABEL.has(slugForKr)
      ? koreanCountryLabelFromBrowseSlug(slugForKr)
      : null
  const country = treeLabelOverride ?? fromResolve ?? d.country
  const city = resolveProductCityToKoreanDisplay(d.city) ?? d.city
  return { country, city }
}

export type EnrichPrismaGeoDestinationContext = {
  primaryDestination?: string | null
  title?: string | null
}

/** cuba-mexico leaf — browse city slug(`cuba`) 오염 방지; 상품 목적지·제목 우선 */
function destinationHintForMasterMapping(
  d: ProductLocationKeyPrismaFields,
  ctx?: EnrichPrismaGeoDestinationContext,
): string | null {
  const parts = [ctx?.primaryDestination, ctx?.title, d.country]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
  return parts.length > 0 ? parts.join(' ').trim() : null
}

/**
 * D-3 트리 추론 결과에 마스터 라벨·FK(continentKey/cityKey)·canonical countryKey 보강.
 */
export async function enrichPrismaGeoWithMasterLabels(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  d: ProductLocationKeyPrismaFields,
  ctx?: EnrichPrismaGeoDestinationContext,
): Promise<ProductLocationKeyPrismaFields> {
  const mapped = mapTreeKeysToMasterKeys({
    groupKey: d.groupKey,
    countryKey: d.countryKey,
    nodeKey: d.nodeKey,
    destinationHint: destinationHintForMasterMapping(d, ctx),
  })

  if (!mapped.masterCountryKey) {
    const { country, city } = fallbackBrowseKoreanLabels(d)
    return {
      ...d,
      continentKey: null,
      cityKey: null,
      country,
      city,
    }
  }

  const countryRow = await db.country.findFirst({
    where: { countryKey: mapped.masterCountryKey, isActive: true },
    select: { countryKey: true, continentKey: true, koreanLabel: true },
  })

  if (!countryRow) {
    const { country, city } = fallbackBrowseKoreanLabels(d)
    return {
      ...d,
      continentKey: null,
      cityKey: null,
      countryKey: mapped.masterCountryKey,
      country,
      city,
    }
  }

  let cityKey: string | null = null
  let cityKr: string | null = null
  const nk = mapped.cityKey
  if (nk && !isMultiCityClusterNode(nk)) {
    const cityRow = await db.city.findFirst({
      where: {
        cityKey: nk,
        countryKey: mapped.masterCountryKey,
        isActive: true,
      },
      select: { cityKey: true, koreanLabel: true },
    })
    if (cityRow) {
      cityKey = cityRow.cityKey
      cityKr = cityRow.koreanLabel
    }
  }

  const gk = d.groupKey ?? findGroupKeyForCountryKey(mapped.masterCountryKey) ?? ''
  const continent = gk ? continentTabIdForMatch(gk, mapped.masterCountryKey) : d.continent

  return {
    ...d,
    countryKey: mapped.masterCountryKey,
    groupKey: d.groupKey,
    nodeKey: d.nodeKey,
    continent,
    continentKey: countryRow.continentKey,
    cityKey,
    country: countryRow.koreanLabel,
    city: cityKr,
  }
}

/** REGRESSION-FREEZE[ingest-region-guard-1204]: 국가 판정은 붙여쓰기(glue) 매칭 없이 — manifest */
const STRICT_COUNTRY_TERM_MATCH = { strictGlue: true } as const

export type MultiCountryAutoPlan =
  | { kind: 'none' }
  | {
      kind: 'multi'
      confidence: 'high' | 'medium' | 'low'
      countryKeys: string[]
      declaredN: number
      /** 제목에 Country.koreanLabel 그대로 적힌 나라 (트리 토큰 제외) */
      titleCountryKeys?: string[]
      /** 국가 목록 전부가 제목에 국가명으로 적혀 있음 (low여도 태그 가능) */
      fromTitle?: boolean
    }

export function declaredCountryCountFromTitle(title: string): number | null {
  const t = title.trim()
  const m1 = t.match(/(\d+)\s*개국/)
  if (m1) return Math.min(Math.max(2, parseInt(m1[1]!, 10)), 24)
  const m2 = t.match(/(\d+)\s*국(?:\s|패키지|연계|일주|순회|투어|$)/)
  if (m2) return Math.min(Math.max(2, parseInt(m2[1]!, 10)), 24)
  return null
}

/**
 * 제목의 N국·N개국 + 목적지 문자열에 등장하는 Country.koreanLabel 매칭(보수적).
 */
function collectMasterCountryKeysFromTreeTokens(hay: string): string[] {
  const keys: string[] = []
  const used = new Set<string>()
  for (const group of OVERSEAS_LOCATION_TREE_CLEAN) {
    for (const country of group.countries) {
      const tryToken = (term: string, nodeKey: string) => {
        const t = term.trim()
        if (t.length < 2) return
        if (!termAppearsInHaystack(t, hay, STRICT_COUNTRY_TERM_MATCH)) return
        const mapped = mapTreeKeysToMasterKeys({
          groupKey: group.groupKey,
          countryKey: country.countryKey,
          nodeKey,
        })
        let mk = mapped.masterCountryKey?.trim() || null
        // REGRESSION-FREEZE[mega-menu-product-alignment]: latin-caribbean south-america alias → master — manifest
        if (
          !mk &&
          country.countryKey === 'latin-caribbean' &&
          nodeKey === 'south-america'
        ) {
          mk = masterCountryKeyFromLatinCaribbeanSouthAmericaTerm(t)
        }
        if (!mk || used.has(mk)) return
        used.add(mk)
        keys.push(mk)
      }
      for (const term of matchTokensForCountryShallow(country)) {
        tryToken(term, country.countryKey)
      }
      for (const leaf of country.children) {
        for (const term of matchTokensForLeaf(country, leaf)) {
          tryToken(term, leaf.nodeKey)
        }
      }
    }
  }
  return keys
}

/** 일정·제목에만 도시명(리마·라파즈·이과수)이 있을 때 중남미 마스터 국가 보강 */
function collectLatinAmericaMasterCountryKeysFromPlaceHints(hay: string): string[] {
  const out: string[] = []
  const used = new Set<string>()
  const push = (ck: string) => {
    if (used.has(ck)) return
    used.add(ck)
    out.push(ck)
  }
  // 「라페루즈(La Perouse, 시드니 해안)」 속 '페루' 부분 일치 금지 — 앞이 한글이면 지명 일부(pkg-vg-0056 시드니 → peru 오태깅)
  if (/리마|쿠스코|마추\s*픽추|(?<![가-힣])페루(?!즈)|\bLima\b|\bCusco\b|\bMachu\b/i.test(hay)) push('peru')
  if (/우유니|라파즈|라파스|볼리비아|\bUyuni\b|La\s*Paz/i.test(hay)) push('bolivia')
  if (/리오\s*데\s*자|리우\s*데\s*자|브라질|Rio\s*de\s*Janeiro/i.test(hay)) push('brazil')
  if (/이과수|아르헨|부에노스|Iguazu|Buenos\s*Aires/i.test(hay)) push('argentina')
  // REGRESSION-FREEZE[santiago-compostela-not-chile]: 산티아고 순례길 ≠ 칠레 — manifest
  if (/(칠레|\bChile\b)/i.test(hay)) push('chile')
  else if (
    // 「산티아고 요새」(말라카 Porta de Santiago, pkg-hn-0026 쿠알라룸푸르 → chile 오태깅)는 칠레 근거 아님
    /(산티아고(?!\s*요새)|\bSantiago\b(?!\s*(?:fort|요새)))/i.test(hay) &&
    !/(순례|Compostela|compostela|스페인|포르투갈|\bSpain\b|\bPortugal\b)/i.test(hay)
  ) {
    push('chile')
  }
  return out
}

/** 코카서스·발칸 클러스터 표기 → 마스터 국가 보강 (트리 countryKey는 FK 아님) */
function collectCaucasusBalkansMasterCountryKeysFromPlaceHints(hay: string): string[] {
  const out: string[] = []
  const used = new Set<string>()
  const push = (ck: string) => {
    if (used.has(ck)) return
    used.add(ck)
    out.push(ck)
  }
  // REGRESSION-FREEZE[mega-menu-product-alignment]: 코카서스/발칸 cluster → master country tags — manifest
  if (/코카서스|카카서스|\bcaucasus\b/i.test(hay)) {
    push('georgia')
    push('azerbaijan')
    push('armenia')
  } else {
    if (/조지아|\bgeorgia\b|트빌리시|\btbilisi\b/i.test(hay)) push('georgia')
    if (/아제르바이잔|\bazerbaijan\b|바쿠|\bbaku\b/i.test(hay)) push('azerbaijan')
    if (/아르메니아|\barmenia\b|예레반|\byerevan\b/i.test(hay)) push('armenia')
  }
  if (/발칸|\bbalkan/i.test(hay)) {
    push('croatia')
    push('slovenia')
  } else {
    if (/크로아티아|\bcroatia\b|두브로브니크|\bdubrovnik\b/i.test(hay)) push('croatia')
    if (/슬로베니아|\bslovenia\b|류블랴나|\bljubljana\b/i.test(hay)) push('slovenia')
  }
  return out
}

export async function detectMultiCountryAutoPlan(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  opts: {
    title: string
    primaryDestination: string | null
    destinationRaw: string | null
    scheduleHaystack?: string | null
  },
  primaryMasterCountryKey: string | null,
): Promise<MultiCountryAutoPlan> {
  const nDeclared = declaredCountryCountFromTitle(opts.title.trim())
  // 제목·목적지의 비방문 고정 표현(「#하바나호텔」 등)도 국가 판정에서는 지운다.
  const title = stripNonVisitGeoPhrases(opts.title).trim()
  const primaryDestination = opts.primaryDestination ? stripNonVisitGeoPhrases(opts.primaryDestination) : null
  const destinationRaw = opts.destinationRaw ? stripNonVisitGeoPhrases(opts.destinationRaw) : null

  // 일정 본문은 방문 근거가 아닌 토막(경유·공항·「스페인 계단」「로마 문명」 등)을 지운 뒤 국가 판정에 쓴다.
  const hay = buildMultiCountryDetectionHaystack({
    title,
    primaryDestination,
    destinationRaw,
    scheduleHaystack: sanitizeScheduleTextForCountryDetection(opts.scheduleHaystack),
  })
  if (!hay.trim()) {
    if (nDeclared) return { kind: 'multi', confidence: 'low', countryKeys: [], declaredN: nDeclared }
    return { kind: 'none' }
  }

  const countries = await db.country.findMany({
    where: { isActive: true },
    select: { countryKey: true, koreanLabel: true },
  })
  const sorted = [...countries].sort((a, b) => b.koreanLabel.length - a.koreanLabel.length)
  // 제목에 국가명이 독립 표기로 적힌 나라만(「아일랜드투어」「프랑스풍」 같은 붙여쓰기는 제외)
  const titleCountryKeys = sorted
    .filter((c) => {
      const label = c.koreanLabel.trim()
      if (label.length < 2) return false
      const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(^|[^\\uac00-\\ud7a3])${esc}(?:일주)?(?=$|[^\\uac00-\\ud7a3])`).test(title)
    })
    .map((c) => c.countryKey)

  const collectFromHay = (haystack: string): string[] => {
    const foundKeys: string[] = []
    const used = new Set<string>()
    for (const c of sorted) {
      const label = c.koreanLabel.trim()
      if (label.length < 2) continue
      if (termAppearsInHaystack(label, haystack, STRICT_COUNTRY_TERM_MATCH) && !used.has(c.countryKey)) {
        foundKeys.push(c.countryKey)
        used.add(c.countryKey)
      }
    }
    for (const mk of collectMasterCountryKeysFromTreeTokens(haystack)) {
      if (!used.has(mk)) {
        foundKeys.push(mk)
        used.add(mk)
      }
    }
    for (const mk of collectLatinAmericaMasterCountryKeysFromPlaceHints(haystack)) {
      if (!used.has(mk)) {
        foundKeys.push(mk)
        used.add(mk)
      }
    }
    for (const mk of collectCaucasusBalkansMasterCountryKeysFromPlaceHints(haystack)) {
      if (!used.has(mk)) {
        foundKeys.push(mk)
        used.add(mk)
      }
    }
    return foundKeys
  }

  // REGRESSION-FREEZE[mega-menu-product-alignment]: title/dest countries beat schedule transit hubs — manifest
  const destHay = [title, primaryDestination ?? '', destinationRaw ?? '']
    .filter((s) => String(s).trim())
    .join(' ')
  let foundKeys = collectFromHay(hay)
  const destKeys = collectFromHay(destHay).filter((k) => k !== 'united-states')
  if (destKeys.length >= 2 && (!nDeclared || destKeys.length === nDeclared || destKeys.length >= 2)) {
    // 제목·목적지에 국가가 2개 이상이면 일정 경유(LA·리마 환승)를 국가 목록에 섞지 않음
    if (!nDeclared || destKeys.length === nDeclared || destKeys.length >= nDeclared) {
      foundKeys = destKeys
    } else if (nDeclared && destKeys.length < nDeclared) {
      // N개국보다 적으면 일정에서 보강하되, dest에 없는 미국 경유는 제외
      const extra = foundKeys.filter((k) => !destKeys.includes(k) && k !== 'united-states')
      foundKeys = [...destKeys, ...extra].slice(0, nDeclared)
    }
  } else if (
    foundKeys.includes('united-states') &&
    !/(미국|미서부|미동부|하와이|\bUSA\b|\bUnited\s*States\b)/i.test(destHay) &&
    foundKeys.some((k) =>
      ['peru', 'bolivia', 'brazil', 'argentina', 'chile', 'mexico', 'cuba'].includes(k),
    )
  ) {
    foundKeys = foundKeys.filter((k) => k !== 'united-states')
  }

  // 경유 허브(이스탄불·두바이·도하 등)만 근거인 나라는 방문국에서 뺀다.
  // 제목·목적지에 나라가 1개 이상 있거나, 제목 N국보다 많이 잡혔을 때만. 대표 국가는 빼지 않는다.
  // 제목·목적지 나라이거나, 그 허브 도시의 시내관광 일차(같은 줄에 시내관광·명소 표현)가 있으면 유지한다.
  const transitOnly = new Set<string>()
  if (destKeys.length >= 1 || (nDeclared && foundKeys.length > nDeclared)) {
    const keysWithoutHubs = new Set(collectFromHay(blankTransitHubTerms(hay)))
    const hubTourKeys = new Set<string>()
    for (const line of hay.split('\n')) {
      if (!lineHasHubCityTour(line)) continue
      const without = new Set(collectFromHay(blankTransitHubTerms(line)))
      for (const k of collectFromHay(line)) if (!without.has(k)) hubTourKeys.add(k)
    }
    const candidates = foundKeys.filter(
      (k) =>
        !destKeys.includes(k) &&
        k !== primaryMasterCountryKey &&
        !keysWithoutHubs.has(k) &&
        !hubTourKeys.has(k),
    )
    const canDrop =
      destKeys.length >= 1 ? candidates : candidates.slice(0, Math.max(0, foundKeys.length - (nDeclared ?? 0)))
    for (const k of canDrop) transitOnly.add(k)
    if (transitOnly.size > 0) foundKeys = foundKeys.filter((k) => !transitOnly.has(k))
  }

  const used = new Set(foundKeys)
  const megaCityKeys = await matchMegaMenuSsotCityKeysInHaystack(db, hay, STRICT_COUNTRY_TERM_MATCH)
  if (megaCityKeys.length > 0 && destKeys.length < 2) {
    const cities = await db.city.findMany({
      where: { cityKey: { in: megaCityKeys }, isActive: true },
      select: { countryKey: true },
    })
    for (const c of cities) {
      if (transitOnly.has(c.countryKey)) continue
      if (!used.has(c.countryKey)) {
        foundKeys.push(c.countryKey)
        used.add(c.countryKey)
      }
    }
  }

  const labelIndex = (countryKey: string) => {
    const label = countries.find((x) => x.countryKey === countryKey)?.koreanLabel ?? ''
    const i = label ? hay.indexOf(label) : -1
    return i === -1 ? 99999 : i
  }
  foundKeys.sort((a, b) => labelIndex(a) - labelIndex(b))

  const declaredN = nDeclared ?? (foundKeys.length >= 2 ? foundKeys.length : 0)

  if (foundKeys.length < 2) {
    if (nDeclared && foundKeys.length > 0) {
      return { kind: 'multi', confidence: 'low', countryKeys: foundKeys, declaredN: nDeclared, titleCountryKeys }
    }
    return { kind: 'none' }
  }

  /** 트리 클러스터 primary(latin-caribbean 등)는 Country 마스터 FK가 아니므로 foundKeys 포함 여부를 완화 */
  const primaryIsTreeClusterOnly =
    primaryMasterCountryKey === 'latin-caribbean' ||
    primaryMasterCountryKey === 'nordic-baltic' ||
    primaryMasterCountryKey === 'africa' ||
    primaryMasterCountryKey === 'caucasus' ||
    primaryMasterCountryKey === 'central-asia' ||
    primaryMasterCountryKey === 'balkans' ||
    primaryMasterCountryKey === 'india-nepal-sri-bhutan' ||
    primaryMasterCountryKey === 'sea-multi'

  // REGRESSION-FREEZE[mega-menu-product-alignment]: null primary + N개국 일치 → high multi tags — manifest
  if (!primaryMasterCountryKey) {
    if (nDeclared && foundKeys.length === nDeclared) {
      return { kind: 'multi', confidence: 'high', countryKeys: foundKeys, declaredN: nDeclared, titleCountryKeys }
    }
    if (nDeclared && foundKeys.length >= 2) {
      return {
        kind: 'multi',
        confidence: foundKeys.length >= nDeclared ? 'medium' : 'low',
        countryKeys: foundKeys,
        declaredN: nDeclared,
        titleCountryKeys,
      }
    }
    if (foundKeys.length >= 2) {
      return {
        kind: 'multi',
        confidence: 'medium',
        countryKeys: foundKeys,
        declaredN: foundKeys.length,
        titleCountryKeys,
      }
    }
    return { kind: 'none' }
  }

  if (!foundKeys.includes(primaryMasterCountryKey) && !primaryIsTreeClusterOnly) {
    const fromTitle = foundKeys.length >= 2 && foundKeys.every((k) => titleCountryKeys.includes(k))
    return {
      kind: 'multi',
      confidence: 'low',
      countryKeys: foundKeys,
      declaredN: declaredN,
      titleCountryKeys,
      ...(fromTitle ? { fromTitle: true } : {}),
    }
  }

  if (primaryIsTreeClusterOnly && foundKeys.length >= 2) {
    if (nDeclared && foundKeys.length === nDeclared) {
      return { kind: 'multi', confidence: 'high', countryKeys: foundKeys, declaredN: nDeclared, titleCountryKeys }
    }
    return {
      kind: 'multi',
      confidence: 'medium',
      countryKeys: foundKeys,
      declaredN: nDeclared ?? foundKeys.length,
      titleCountryKeys,
    }
  }

  if (nDeclared && foundKeys.length === nDeclared) {
    return { kind: 'multi', confidence: 'high', countryKeys: foundKeys, declaredN: nDeclared, titleCountryKeys }
  }

  if (foundKeys.length >= 2) {
    return {
      kind: 'multi',
      confidence: 'medium',
      countryKeys: foundKeys,
      declaredN: nDeclared ?? foundKeys.length,
      titleCountryKeys,
    }
  }

  return { kind: 'multi', confidence: 'low', countryKeys: foundKeys, declaredN: declaredN, titleCountryKeys }
}

/** low만 운영자 검수(pending). medium은 태그 생성·등록 가능(마스터 bar 통과 시). */
export function multiCountryNeedsOperatorReview(plan: MultiCountryAutoPlan): boolean {
  return plan.kind === 'multi' && plan.confidence === 'low'
}

/**
 * @deprecated `syncProductCountryTags` 사용. 하위 호환 re-export.
 */
export async function syncAutoMultiCountryTags(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  productId: string,
  geo: ProductLocationKeyPrismaFields,
  opts: { title: string; primaryDestination: string | null; destinationRaw: string | null },
): Promise<void> {
  const { syncProductGeoTags } = await import('@/lib/sync-product-geo-tags')
  await syncProductGeoTags(db, productId, geo, opts)
}

/**
 * I-7: 트리가 국가를 특정했는데 마스터 continent/단일 도시 cityKey를 채우지 못하면 등록 승인 불가(pending).
 */
export function masterGeoMeetsRegistrationBar(
  tree: ProductLocationKeyPrismaFields,
  enriched: ProductLocationKeyPrismaFields,
): boolean {
  if (!tree.countryKey?.trim()) return true
  if (!enriched.continentKey?.trim()) return false
  if (!enriched.countryKey?.trim()) return false

  const mapped = mapTreeKeysToMasterKeys({
    groupKey: tree.groupKey,
    countryKey: tree.countryKey,
    nodeKey: tree.nodeKey,
  })
  if (mapped.cityKey?.trim() && !isMultiCityClusterNode(mapped.cityKey)) {
    if (!enriched.cityKey?.trim()) return false
  }
  return true
}
