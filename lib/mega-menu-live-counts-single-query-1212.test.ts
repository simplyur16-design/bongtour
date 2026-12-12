/**
 * 메가메뉴 링크 수 — 링크마다 count(예전) 와 한 번 읽고 메모리로 센 수(지금)가 같은지 고정 픽스처로 확인 (2026-12-12).
 * DB 대신 이 시험 안의 작은 Prisma where 평가기(lib 코드와 별개)로 product.count / findMany 를 흉내 낸다.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({
  products: [] as Record<string, unknown>[],
  cardCountries: [] as Record<string, unknown>[],
  cardCities: [] as Record<string, unknown>[],
  calls: { count: 0, findMany: 0, cardCountry: 0, cardCity: 0 },
}))

function cmp(a: unknown, b: unknown): number {
  const x = a instanceof Date ? a.getTime() : (a as number | string)
  const y = b instanceof Date ? b.getTime() : (b as number | string)
  return x < y ? -1 : x > y ? 1 : 0
}

function matchField(value: unknown, cond: unknown): boolean {
  if (cond === null) return value == null
  if (typeof cond !== 'object' || cond instanceof Date) {
    if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime()
    return value === cond
  }
  const c = cond as Record<string, unknown>
  for (const [op, v] of Object.entries(c)) {
    if (op === 'equals') { if (!matchField(value, v)) return false }
    else if (op === 'in') { if (!(v as unknown[]).includes(value)) return false }
    else if (op === 'notIn') { if ((v as unknown[]).includes(value)) return false }
    else if (op === 'not') { if (matchField(value, v)) return false }
    else if (op === 'gte') { if (value == null || cmp(value, v) < 0) return false }
    else if (op === 'gt') { if (value == null || cmp(value, v) <= 0) return false }
    else if (op === 'lt') { if (value == null || cmp(value, v) >= 0) return false }
    else if (op === 'lte') { if (value == null || cmp(value, v) > 0) return false }
    else if (op === 'has') { if (!((value as unknown[]) ?? []).includes(v)) return false }
    else if (op === 'isEmpty') { if ((((value as unknown[]) ?? []).length === 0) !== v) return false }
    else if (op === 'some') { if (!((value as Row[]) ?? []).some((r) => matchWhere(r, v))) return false }
    else if (op === 'none') { if (((value as Row[]) ?? []).some((r) => matchWhere(r, v))) return false }
    else if (op === 'mode') continue
    else throw new Error('test evaluator: unknown op ' + op)
  }
  return true
}

function matchWhere(row: Row, where: unknown): boolean {
  if (!where) return true
  for (const [k, v] of Object.entries(where as Row)) {
    if (k === 'AND') { if (!(Array.isArray(v) ? v : [v]).every((w) => matchWhere(row, w))) return false }
    else if (k === 'OR') { if (!(v as unknown[]).some((w) => matchWhere(row, w))) return false }
    else if (k === 'NOT') { if ((Array.isArray(v) ? v : [v]).some((w) => matchWhere(row, w))) return false }
    else if (row[k] && typeof row[k] === 'object' && !Array.isArray(row[k]) && !(row[k] instanceof Date)) {
      if (!matchWhere(row[k] as Row, v)) return false // to-one 관계(card)
    } else if (!matchField(row[k], v)) return false
  }
  return true
}

function cardFindMany(rows: Row[], args: { where?: unknown; select?: Record<string, boolean>; distinct?: string[]; orderBy?: Record<string, 'asc' | 'desc'> }) {
  let out = rows.filter((r) => matchWhere(r, args.where))
  if (args.orderBy) {
    const [[f, dir]] = Object.entries(args.orderBy)
    out = [...out].sort((a, b) => cmp(a[f], b[f]) * (dir === 'desc' ? -1 : 1))
  }
  if (args.distinct) {
    const seen = new Set<string>()
    out = out.filter((r) => { const k = args.distinct!.map((d) => String(r[d])).join('|'); if (seen.has(k)) return false; seen.add(k); return true })
  }
  return out.map((r) => Object.fromEntries(Object.keys(args.select ?? r).map((k) => [k, r[k]])))
}

vi.mock('@/lib/prisma', () => ({
  prisma: {
    product: {
      count: async ({ where }: { where: unknown }) => { db.calls.count++; return db.products.filter((p) => matchWhere(p, where)).length },
      findMany: async ({ where }: { where: unknown }) => { db.calls.findMany++; return db.products.filter((p) => matchWhere(p, where)) },
    },
    megaMenuGroupCardCountry: { findMany: async (a: never) => { db.calls.cardCountry++; return cardFindMany(db.cardCountries, a) } },
    megaMenuGroupCardCity: { findMany: async (a: never) => { db.calls.cardCity++; return cardFindMany(db.cardCities, a) } },
  },
}))

import { collectMegaMenuHrefs } from '@/lib/mega-menu-live-menu'
import { TOP_NAV_MEGA_REGIONS } from '@/lib/top-nav-resolve'
import { resolveBrowseCityKeysForFilter, resolveBrowseCountryParamToCountryKeySlugs } from '@/lib/browse-country-url-resolve'
import { computeMegaMenuLiveCounts, countPublicProductsForMegaMenuHref } from '@/lib/mega-menu-live-counts'

const NOW = new Date('2026-12-12T03:00:00Z')
const FUTURE = new Date('2027-02-01T00:00:00Z')
const PAST = new Date('2026-10-01T00:00:00Z')

function buildFixture() {
  const hrefs = collectMegaMenuHrefs(TOP_NAV_MEGA_REGIONS)
  const products: Row[] = []
  const cardCountries: Row[] = []
  const cardCities: Row[] = []
  let n = 0
  let variantsPerLink = 0
  for (const h of hrefs) {
    const sp = new URL(h, 'https://bongtour.com').searchParams
    const region = sp.get('region') ?? ''
    const countries = resolveBrowseCountryParamToCountryKeySlugs(sp.get('country'))
    const cities = sp.get('city') ? resolveBrowseCityKeysForFilter(sp.get('city')) : []
    const ck = countries[0] ?? (region ? `${region}-c` : 'x')
    if (region) {
      cardCountries.push({ cardKey: region, countryKey: ck, sortOrder: n, card: { isActive: true, continentKey: region } })
      for (const c of cities) cardCities.push({ cardKey: region, cityKey: c, sortOrder: n, card: { isActive: true, continentKey: region } })
    }
    // 변형: 공개·등록 / 지방출발 / 비공개(과거 출발) / 등록대기 / 자유여행 / 연수 / 국가태그 nodeKey 로만 도시
    const variants: Row[] = [
      { registrationStatus: 'registered', lastFutureDepartureDate: FUTURE, localDepartureTag: [] },
      { registrationStatus: 'registered', lastFutureDepartureDate: FUTURE, localDepartureTag: ['busan'] },
      { registrationStatus: 'registered', lastFutureDepartureDate: PAST, localDepartureTag: [] },
      { registrationStatus: 'pending', lastFutureDepartureDate: FUTURE, localDepartureTag: [] },
      { registrationStatus: 'registered', lastFutureDepartureDate: FUTURE, localDepartureTag: [], listingKind: 'air_hotel_free', productType: 'air_hotel_free' },
      { registrationStatus: 'registered', lastFutureDepartureDate: FUTURE, localDepartureTag: [], listingKind: 'overseas_training' },
      { registrationStatus: 'registered', lastFutureDepartureDate: FUTURE, localDepartureTag: [], nodeOnly: true },
    ]
    variantsPerLink = variants.length
    for (const v of variants) {
      const nodeOnly = v.nodeOnly === true
      products.push({
        id: `p${n++}`,
        travelScope: n % 3 === 0 ? null : 'overseas',
        listingKind: null,
        productType: null,
        noFutureDepartureConfirmedAt: null,
        sportsThemeTag: n % 11 === 0 ? ['golf'] : [],
        countryTags: [{ countryKey: ck, nodeKey: nodeOnly ? cities[0] ?? null : null }],
        cityTags: nodeOnly ? [] : cities.slice(0, 1).map((c) => ({ cityKey: c })),
        ...v,
      })
    }
  }
  return { hrefs, products, cardCountries, cardCities, variantsPerLink }
}

describe('mega-menu-live-counts single query 1212', () => {
  const fx = buildFixture()
  beforeEach(() => {
    db.products = fx.products
    db.cardCountries = fx.cardCountries
    db.cardCities = fx.cardCities
    db.calls = { count: 0, findMany: 0, cardCountry: 0, cardCity: 0 }
  })

  it('픽스처에서 링크별 수가 예전 방식(링크마다 count)과 같다', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    try {
      const old: Record<string, number> = {}
      for (const h of fx.hrefs) old[h] = await countPublicProductsForMegaMenuHref(h)
      const oldCalls = { ...db.calls }
      db.calls = { count: 0, findMany: 0, cardCountry: 0, cardCity: 0 }
      // CPU 시간(사용자+시스템) — 가짜 DB 의 findMany 1번·geo 해석 포함, 같은 방식으로 전/후 비교
      await computeMegaMenuLiveCounts({ now: NOW }) // 워밍(모듈·JIT)
      db.calls = { count: 0, findMany: 0, cardCountry: 0, cardCity: 0 }
      const cpu0 = process.cpuUsage()
      const now = await computeMegaMenuLiveCounts({ now: NOW })
      const cpu = process.cpuUsage(cpu0)
      const cpuMs = (cpu.user + cpu.system) / 1000
      const newCalls = { ...db.calls }
      expect(now.failed).toBe(0)
      expect(now.counts).toEqual(old)
      // 의미 있는 픽스처: 0 아닌 링크가 많다
      expect(Object.values(old).filter((v) => v > 0).length).toBeGreaterThan(fx.hrefs.length / 2)
      // 쿼리 수: 예전 = 링크 수만큼 count, 지금 = findMany 1번(count 0번)
      expect(oldCalls.count).toBe(fx.hrefs.length)
      expect(newCalls.count).toBe(0)
      expect(newCalls.findMany).toBe(1)
      expect(newCalls.cardCountry + newCalls.cardCity).toBeLessThanOrEqual(oldCalls.cardCountry + oldCalls.cardCity)
      console.log('[mega-menu-count-queries]', JSON.stringify({ links: fx.hrefs.length, old: oldCalls, new: newCalls, products: fx.products.length, cpuMs: Math.round(cpuMs) }))
    } finally {
      vi.useRealTimers()
    }
  })

  it('링크마다 수가 예전 링크별 DB count 와 하나도 다르지 않다(0 포함 전 링크 비교)', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    try {
      const now = await computeMegaMenuLiveCounts({ now: NOW })
      const diffs: string[] = []
      for (const h of fx.hrefs) {
        const old = await countPublicProductsForMegaMenuHref(h)
        if (now.counts[h] !== old) diffs.push(`${h}: new=${now.counts[h]} old=${old}`)
      }
      expect(diffs).toEqual([])
      // 기대 크기는 시험이 실제로 훑는 메뉴 정의·픽스처 빌더에서 계산(메뉴 링크가 늘어도 깨지지 않게), 줄어드는 건 막는다
      const menuHrefs = collectMegaMenuHrefs(TOP_NAV_MEGA_REGIONS)
      expect(fx.hrefs).toEqual(menuHrefs)
      expect(Object.keys(now.counts).sort()).toEqual([...menuHrefs].sort())
      expect(fx.variantsPerLink).toBe(7)
      expect(fx.products).toHaveLength(menuHrefs.length * fx.variantsPerLink)
      expect(menuHrefs.length).toBeGreaterThanOrEqual(265)
      expect(fx.products.length).toBeGreaterThanOrEqual(1855)
    } finally {
      vi.useRealTimers()
    }
  })

  it('색인 조회: 모르는 where 모양이면 null(그 링크는 DB count 로 넘김)', async () => {
    const { buildMegaMenuCountIndex, megaMenuIndexMatch } = await import('@/lib/mega-menu-live-counts')
    const idx = buildMegaMenuCountIndex([
      { id: 'a', localDepartureTag: [], sportsThemeTag: [], countryTags: [{ countryKey: 'japan', nodeKey: 'osaka' }], cityTags: [] },
      { id: 'b', localDepartureTag: ['busan'], sportsThemeTag: ['golf'], countryTags: [{ countryKey: 'italy', nodeKey: null }], cityTags: [{ cityKey: 'rome' }] },
    ])
    expect(megaMenuIndexMatch(idx, { title: { contains: 'x' } })).toBeNull()
    expect(megaMenuIndexMatch(idx, { countryTags: { some: {} } })).toBeNull()
    expect([...megaMenuIndexMatch(idx, [{ localDepartureTag: { isEmpty: true } }])!]).toEqual(['a'])
    expect([...megaMenuIndexMatch(idx, { countryTags: { some: { countryKey: { in: ['japan'] }, nodeKey: { in: ['osaka'] } } } })!]).toEqual(['a'])
    expect([...megaMenuIndexMatch(idx, { NOT: { countryTags: { some: { countryKey: { in: ['japan'] } } } } })!]).toEqual(['b'])
    expect([...megaMenuIndexMatch(idx, { OR: [{ cityTags: { some: { cityKey: { in: ['rome'] } } } }, { sportsThemeTag: { isEmpty: false } }] })!]).toEqual(['b'])
  })
})
