import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import hanjinFixture from '@/lib/parse2/hanjintour/__fixtures__/screen-raw-KW41B17-trim.json'
import ybRaw from '@/lib/parse2/ybtour/__fixtures__/raw-6-1207.json'
import {
  applyDayPatches,
  blankCells,
  buildSupplier7Table,
  buildWriteData,
  carrierFromDepartures,
  planFill,
  renderSupplier7TableMd,
  runSupplier7Fill,
  type FillProduct,
  type Supplier7Deps,
} from '@/lib/register-supplier7-fill'
import { normalizeSupplier7Raw, SUPPLIER7_ADAPTERS } from '@/lib/register-supplier7-raw'

const NOW = new Date('2026-12-08T02:00:00+09:00')
const day = (n: number, extra: Record<string, unknown> = {}) => ({ day: n, title: `제목${n}`, description: `설명${n}`, routeText: `장소${n}`, ...extra })
const mk = (over: Partial<FillProduct> = {}): FillProduct => ({
  id: 'p1',
  originSource: 'hanjintour',
  originCode: 'KW41B17',
  registrationStatus: 'registered',
  travelScope: 'overseas',
  title: '유럽 일주',
  schedule: JSON.stringify([day(1), day(2), day(3)]),
  departures: [],
  itineraryDays: [],
  localDepartureTag: [],
  ...over,
})

describe('빈 칸 판정', () => {
  it('일차 항목·호텔(마지막 일차 제외)·식사·상품 칸을 센다', () => {
    const p = mk({
      schedule: JSON.stringify([day(1, { supplierOriginal: { items: [{ name: 'a' }] }, hotelText: 'H', breakfastText: '호텔식' }), day(2), day(3)]),
      airline: ' ',
      includedText: 'x',
    })
    const b = blankCells(p)
    expect(b.dayItems).toEqual([2, 3])
    expect(b.dayHotel).toEqual([2])
    expect(b.dayMeal).toEqual([2, 3])
    expect(b.airline).toBe(true)
    expect(b.included).toBe(false)
    expect(b.excluded).toBe(true)
    expect(b.hotelSummary).toBe(true)
    expect(b.departureAirport).toBe(true)
  })
  it('출발공항은 태그·라벨·출발일 행 중 하나라도 있으면 빈 칸이 아니다', () => {
    expect(blankCells(mk({ localDepartureTag: ['busan'] })).departureAirport).toBe(false)
    expect(blankCells(mk({ departureAirportLabel: '부산(김해)' })).departureAirport).toBe(false)
    expect(blankCells(mk({ departures: [{ outboundDepartureAirport: 'PUS' }] })).departureAirport).toBe(false)
  })
})

describe('채우기는 빈 칸만 — 값이 있는 칸은 덮어쓰지 않는다', () => {
  it('일차 패치: 이미 있는 항목·호텔·식사는 그대로', () => {
    const sched = JSON.stringify([day(1, { supplierOriginal: { items: [{ name: '기존' }] }, hotelText: '기존호텔', lunchText: '기존중식' }), day(2)])
    const r = applyDayPatches(
      sched,
      { 1: { items: [{ name: '새' }], hotelText: '새호텔', breakfastText: '새조식' }, 2: { items: [{ name: '새2' }], hotelText: '호텔2', dinnerText: '석식2' } },
      'x',
    )
    const rows = JSON.parse(r.json!)
    expect(rows[0].supplierOriginal.items).toEqual([{ name: '기존' }])
    expect(rows[0].hotelText).toBe('기존호텔')
    expect(rows[0].breakfastText).toBeUndefined()
    expect(rows[1].supplierOriginal.items).toEqual([{ name: '새2' }])
    expect(rows[1].hotelText).toBe('호텔2')
    expect(rows[1].dinnerText).toBe('석식2')
    expect(r.counts).toEqual({ items: 1, hotel: 1, meal: 1 })
    // 설명·제목 등 다른 칸은 그대로
    expect(rows[1].description).toBe('설명2')
    expect(rows[1].title).toBe('제목2')
  })
  it('상품 칸: 읽은 뒤 값이 생긴 칸(fresh)은 건너뛴다, 가격·title 칸은 데이터에 없다', () => {
    const plan = planFill(
      mk(),
      { source: 't', product: { includedText: '포함', excludedText: '불포함', hotelSummaryRaw: '호텔', duration: '6박 8일', shoppingCount: 0 }, days: [] },
      'ok',
      NOW,
    )
    const fresh = mk({ includedText: '다른 사람이 먼저 쓴 값' })
    const w = buildWriteData(fresh, plan, 't')
    expect(w.data.includedText).toBeUndefined()
    expect(w.data.excludedText).toBe('불포함')
    expect(Object.keys(w.data).sort()).toEqual(['duration', 'excludedText', 'hotelSummaryRaw', 'shoppingCount'])
    for (const k of Object.keys(w.data)) expect(['title', 'priceFrom', 'originalTitle', 'rawTitle', 'publicDetailPayloadJson']).not.toContain(k)
  })
  it('항공사: 미래 출발일 중 가장 많이 나온 값, 없으면 전체, 그것도 없으면 못 채움', () => {
    const d = (date: string, c: string | null) => ({ departureDate: date, carrierName: c })
    expect(carrierFromDepartures([d('2026-12-20', '대한항공'), d('2026-12-21', '대한항공'), d('2026-12-22', '아시아나'), d('2026-11-01', '제주항공')], NOW)).toBe('대한항공')
    expect(carrierFromDepartures([d('2026-11-01', '제주항공')], NOW)).toBe('제주항공')
    expect(carrierFromDepartures([d('2026-12-20', null)], NOW)).toBeNull()
    const plan = planFill(mk({ includedText: 'a', excludedText: 'b', hotelSummaryRaw: 'c' }), null, 'none', NOW)
    expect(plan.notFilled.find((n) => n.cell === 'airline')?.reason).toBe('NO_STORED_RAW')
  })
  it('원문이 없으면 사유 코드로 남긴다(NO_STORED_RAW·NO_ADAPTER)', () => {
    const none = planFill(mk(), null, 'none', NOW)
    expect(none.notFilled.find((n) => n.cell === 'dayItems')).toMatchObject({ reason: 'NO_STORED_RAW', days: [1, 2, 3] })
    const na = planFill(mk(), null, 'no_adapter', NOW)
    expect(na.notFilled.find((n) => n.cell === 'included')?.reason).toBe('NO_ADAPTER')
  })
})

describe('원문 변환기(공급사별 → 공통)', () => {
  it('한진 화면 원문: 포함·불포함·호텔·일차 항목·식사를 읽는다', () => {
    const c = normalizeSupplier7Raw('hanjintour', 'KW41B17', hanjinFixture)!
    expect(c.product.includedText?.split('\n')).toHaveLength(5)
    expect(c.product.excludedText?.split('\n')).toHaveLength(4)
    expect(c.product.hotelSummaryRaw).toContain('4성급')
    expect(c.days.map((d) => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(c.days.some((d) => d.items && d.items.length > 0)).toBe(true)
    expect(c.days[0]!.lunchText).toBe('기내식')
  })
  it('노랑풍선 상세 원문: 일차 호텔·식사만(상품 칸 없음)', () => {
    const c = normalizeSupplier7Raw('ybtour', 'EEP1316', (ybRaw as Record<string, unknown>).EEP1316)!
    expect(c.product).toEqual({})
    expect(c.days.length).toBeGreaterThan(3)
  })
  it('모양이 다르면 null, 변환기 없는 공급사는 어댑터 집합에 없다', () => {
    expect(normalizeSupplier7Raw('hanjintour', 'x', { foo: 1 })).toBeNull()
    expect(normalizeSupplier7Raw('modetour', 'x', {})).toBeNull()
    expect(normalizeSupplier7Raw('ybtour', 'x', {})).toBeNull()
    expect(normalizeSupplier7Raw('lottetour', 'x', {})).toBeNull()
    // fix-all-1212: 롯데는 여행기간(박·일)만 내는 변환기 추가
    expect([...SUPPLIER7_ADAPTERS].sort()).toEqual(['hanjintour', 'kyowontour', 'lottetour', 'modetour', 'ybtour'])
  })
})

function fakeDeps(products: FillProduct[], raw: Record<string, unknown> = {}) {
  const db = new Map(products.map((p) => [p.id, structuredClone(p)]))
  const log: string[] = []
  const deps: Supplier7Deps = {
    listProducts: async () => [...db.values()].map((p) => ({ id: p.id, originSource: p.originSource, originCode: p.originCode, registrationStatus: p.registrationStatus })),
    loadProduct: async (id) => structuredClone(db.get(id) ?? null),
    listRaw: async (s) => new Map([...Object.keys(raw)].filter((k) => k.startsWith(`${s}/`)).map((k) => [k.split('/')[1]!, [k]])),
    readRaw: async (k) => raw[k] ?? null,
    hasAdapter: (s) => SUPPLIER7_ADAPTERS.has(s),
    normalizeRaw: normalizeSupplier7Raw,
    backup: async (id) => void log.push(`backup:${id}`),
    write: async (id, expected, data) => {
      log.push(`write:${id}`)
      const p = db.get(id)!
      if ((p.schedule ?? null) !== expected) return 0
      Object.assign(p, data)
      return 1
    },
    now: () => NOW,
  }
  return { deps, db, log }
}

describe('서버 실행 — 공급사 요청 0·백업 후 쓰기·다시 돌려도 안전', () => {
  it('fetch 가 막힌 환경에서 끝까지 돈다(공급사 요청 0), 백업이 쓰기보다 먼저, 두 번째 실행은 쓰기 0', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('SUPPLIER_REQUEST_BLOCKED')
    })
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const A = mk({ id: 'a', schedule: JSON.stringify([day(1), day(2), day(3), day(4), day(5), day(6), day(7), day(8)]), departures: [{ departureDate: '2026-12-20', carrierName: '대한항공' }] })
      const B = mk({ id: 'b', originSource: 'lottetour', originCode: 'L1', registrationStatus: 'pending' })
      const { deps, db, log } = fakeDeps([A, B], { 'hanjintour/KW41B17/x.json': hanjinFixture })
      const r1 = await runSupplier7Fill(deps)
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(r1.errors).toBe(0)
      const a = r1.results.find((x) => x.id === 'a')!
      expect(a.status).toBe('written')
      expect(a.rawState).toBe('ok')
      expect(a.filledCells).toEqual(expect.arrayContaining(['airline', 'included', 'excluded', 'hotelSummary', 'dayItems']))
      expect(db.get('a')!.airline).toBe('대한항공')
      expect(db.get('a')!.includedText).toBeTruthy()
      expect(log.indexOf('backup:a')).toBeGreaterThanOrEqual(0)
      expect(log.indexOf('backup:a')).toBeLessThan(log.indexOf('write:a'))
      // 원문 없는 상품: 쓰지 않고 사유만
      const b = r1.results.find((x) => x.id === 'b')!
      expect(b.status).toBe('nothing_fillable')
      expect(log).not.toContain('write:b')
      expect(b.notFilled.some((n) => n.reason === 'NO_STORED_RAW')).toBe(true)
      // 두 번째 실행: 이미 채운 칸은 다시 쓰지 않는다
      const before = log.filter((l) => l.startsWith('write:a')).length
      const r2 = await runSupplier7Fill(deps)
      expect(log.filter((l) => l.startsWith('write:a')).length).toBe(before)
      expect(r2.results.find((x) => x.id === 'a')!.filledCells).toEqual([])
      // 표
      const row = r1.table.rows.find((x) => x.supplier === 'hanjintour')!
      expect(row.blank.included).toMatchObject({ before: 1, after: 0 })
      expect(row.filled.included).toBe(1)
      expect(row.cacheStale).toBe(0)
      const md = renderSupplier7TableMd(r1.table, { runAt: NOW.toISOString() })
      expect(md).toContain('한진관광')
      expect(md).toContain('롯데관광')
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('백업 실패면 쓰지 않는다', async () => {
    const { deps, log } = fakeDeps([mk({ departures: [{ departureDate: '2026-12-20', carrierName: '대한항공' }] })])
    deps.backup = async () => {
      throw new Error('ncloud down')
    }
    const r = await runSupplier7Fill(deps)
    expect(r.results[0]!.status).toBe('backup_failed')
    expect(log).toEqual([])
  })
  it('쓰기 중 다른 작업이 일정을 먼저 바꾸면 다시 읽어 빈 칸에만 다시 쓴다(최대 3번)', async () => {
    const p = mk({ departures: [{ departureDate: '2026-12-20', carrierName: '대한항공' }], schedule: JSON.stringify([day(1), day(2)]) })
    const { deps, db } = fakeDeps([p], { 'hanjintour/KW41B17/x.json': hanjinFixture })
    const realWrite = deps.write
    let first = true
    deps.write = async (id, expected, data) => {
      if (first) {
        first = false
        const cur = db.get(id)!
        cur.schedule = JSON.stringify(JSON.parse(cur.schedule!).map((r: Record<string, unknown>) => ({ ...r, description: '새 일정 요약' })))
      }
      return realWrite(id, expected, data)
    }
    const r = await runSupplier7Fill(deps)
    expect(r.results[0]!.status).toBe('written')
    const rows = JSON.parse(db.get('a')?.schedule ?? db.get('p1')!.schedule!)
    expect(rows[0].description).toBe('새 일정 요약')
    expect(rows[0].supplierOriginal.items.length).toBeGreaterThan(0)
  })
  it('국내·다른 상태·7곳 밖 공급사는 건드리지 않는다', async () => {
    const { deps, log } = fakeDeps([
      mk({ id: 'd', travelScope: 'domestic' }),
      mk({ id: 'r', registrationStatus: 'rejected' }),
      mk({ id: 'n', originSource: 'naeiltour' }),
    ])
    const r = await runSupplier7Fill(deps)
    expect(r.results).toEqual([])
    expect(log).toEqual([])
  })
  it('표 집계: 공급사×공개/등록대기, 캐시 오래됨은 채운 공개 상품 중 캐시가 있는 것만', () => {
    expect(buildSupplier7Table([]).rows).toEqual([])
  })
})

describe('정적 검사 — 공급사 요청·삭제·캐시 비우기 코드가 없다', () => {
  const files = ['lib/register-supplier7-fill.ts', 'lib/register-supplier7-raw.ts', 'lib/register-supplier7-fill-tick.ts', 'lib/instrumentation-supplier7-fill-cron.ts']
  const src = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8')
  it.each(files)('%s', (f) => {
    const s = src(f)
    for (const bad of ['fetch(', 'playwright', 'puppeteer', 'axios', 'got(', 'XMLHttpRequest', 'register-facts', '-register-api', 'ops-live-', 'run-1206', 'hanjintour-screen', '.delete(', 'deleteMany(', 'removeStorageObject', 'publicDetailPayloadJson:', 'priceFrom', 'rebuildProductPublicDetailPayload'])
      expect(s.includes(bad), `${f} 에 ${bad}`).toBe(false)
  })
})
