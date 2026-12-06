import { describe, expect, it } from 'vitest'
import { RecollectHardStopError } from '@/lib/parse2/recollect/guard'
import { runVerygoodPriceCheck, extractVerygoodMenuCode, matchVerygoodStoredDeparture, type VerygoodCalendarRowLite, type VerygoodPriceOps } from '@/lib/parse2/recollect/run-1207-verygoodtour-price'
import { RECOLLECT_1207_VERYGOODTOUR_CONTENT, tickRecollect1207VerygoodPrice, VERYGOODTOUR_PRICE_TARGET, VERYGOODTOUR_PRICE_GAP } from '@/lib/parse2/recollect/trigger-1207-verygoodtour-price'

// 공급사 호출 0 — 가짜 DB·가짜 수집기·가짜 저장소만.
type Row = { supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }
function fakeDb() {
  const rows = new Map<string, Row>()
  const db = {
    scraperSupplierState: {
      findUnique: async ({ where }: { where: { supplierKey: string } }) => rows.get(where.supplierKey) ?? null,
      create: async ({ data }: { data: { supplierKey: string; lastStartedAt: Date } }) => {
        if (rows.has(data.supplierKey)) throw Object.assign(new Error('dup'), { code: 'P2002' })
        rows.set(data.supplierKey, { supplierKey: data.supplierKey, lastStartedAt: data.lastStartedAt, lastFinishedAt: null })
        return rows.get(data.supplierKey)
      },
      update: async ({ where, data }: { where: { supplierKey: string }; data: { lastFinishedAt: Date } }) => {
        rows.get(where.supplierKey)!.lastFinishedAt = data.lastFinishedAt
      },
    },
  }
  return { rows, db: db as never }
}

const cal = (rows: Array<{ d: string; code: string; price: number; days?: number }>) =>
  `<script>var $calendarProductListJson = ${JSON.stringify(rows.map((r) => ({ DepartureDateToShortString: r.d, ProductCode: r.code, AdultPrice: r.price, TourDay: r.days ?? 5, TourNight: 3, BtnReserveAltTag: '예약가능' })))};</script>`
const detailText = (adult: number, child: number, infant: number) => `<div>상품가격 성인 ${adult.toLocaleString()} 원 1 2 아동 ${child.toLocaleString()} 원 0 1 유아 ${infant.toLocaleString()} 원 총 금액 ${adult.toLocaleString()} 원 https://img.example/x.jpg</div>`

// 같은 날짜 가격이 저장 성인가와 같은 행으로 맞춘다(저장 출발에는 자기 전체 코드가 없다) — 날짜별 저장 성인가 = 달력 7C35 행 가격
const STORED_ADULT: Record<string, number> = { '2026-12-10': 1199000, '2026-12-20': 1200000, '2027-01-05': 1300000 }

function makeOps(o: { stopAt?: 'detail' | 'calendar' | 'pro'; registered?: boolean; dates?: string[] } = {}) {
  const calls: string[] = []
  const saved: Array<[string, unknown]> = []
  const ops: VerygoodPriceOps = {
    now: () => new Date('2026-12-07T00:00:00Z'),
    productState: async () => (o.registered ? 'registered' : 'pending'),
    pickDates: async () => o.dates ?? ['2026-12-10', '2026-12-20', '2027-01-05'],
    storedPrices: async (_id, ds) => Object.fromEntries(ds.map((d) => [d, { adult: STORED_ADULT[d] ?? 1000000, child: 1000000, infant: null }])),
    fetchDetailHtml: async (url) => {
      calls.push(`detail:${url.includes('ProCode=APP1982-2612037C35') ? 'base' : url.split('ProCode=')[1]}`)
      if (o.stopAt === 'detail' && url.includes('2612037C35')) throw new RecollectHardStopError('http_403', url)
      if (o.stopAt === 'pro' && !url.includes('2612037C35')) throw new RecollectHardStopError('network_error', url, { name: 'TypeError', stage: 'dns', cause: { code: 'ENOTFOUND' } })
      return url.includes('2612037C35') ? '<script>var x = {MenuCode: "1234"}</script>' : detailText(1200000, 1100000, 100000)
    },
    fetchCalendarHtml: async ({ year, month, menuCode }) => {
      calls.push(`cal:${year}-${month}:${menuCode}`)
      if (o.stopAt === 'calendar') throw new RecollectHardStopError('http_429', 'https://www.verygoodtour.com/Product/ProductCalendarSearch')
      return cal([
        { d: '2026-12-10', code: 'APP1982-2612107C35', price: 1199000 },
        { d: '2026-12-10', code: 'APP1982-2612108Z99', price: 5 }, // 접미 다른 행은 안 고름
        { d: '2026-12-20', code: 'APP1982-2612207C35', price: 1200000 },
        { d: '2027-01-05', code: 'APP1982-2701057C35', price: 1300000 },
      ])
    },
    putPrivateJson: async (k, v) => void saved.push([k, v]),
    httpCalls: () => calls.length,
  }
  return { ops, calls, saved }
}
const opts = { runId: 'r', reportKey: 'r/report.json' }

describe('참좋은 가격 확인 러너', () => {
  it('상세 1 + 달력 달마다 1 + 출발별 상세 3 — 같은 접미(7C35) 행만 고르고, 달력 성인가와 상세 표·저장값 차이를 기록', async () => {
    const { ops, calls, saved } = makeOps()
    const r = await runVerygoodPriceCheck(ops, VERYGOODTOUR_PRICE_TARGET, opts)
    expect(r.state).toBe('done')
    expect(calls).toEqual(['detail:base', 'cal:2026-12:1234', 'cal:2027-1:1234', 'detail:APP1982-2612107C35', 'detail:APP1982-2612207C35', 'detail:APP1982-2701057C35'])
    expect(r.rows.map((x) => [x.date, x.proCode, x.status])).toEqual([
      ['2026-12-10', 'APP1982-2612107C35', 'saved'],
      ['2026-12-20', 'APP1982-2612207C35', 'saved'],
      ['2027-01-05', 'APP1982-2701057C35', 'saved'],
    ])
    expect(r.rows[0]).toMatchObject({ calendarAdult: 1199000, detail: { adult: 1200000, child: 1100000, infant: 100000 }, calendarVsDetailAdultDiff: true })
    expect(r.rows[1]!.calendarVsDetailAdultDiff).toBe(false)
    expect(r.rows[0]!.storedDiff).toEqual(['adult', 'child'])
    expect(r.dbProductWrites).toBe(0)
    // 원문 저장에 URL·HTML 이 없다
    const raw = saved.find(([k]) => k.startsWith('verygoodtour-price/'))![1]
    expect(JSON.stringify(raw)).not.toMatch(/https?:|<script|<div/)
    expect(saved.some(([k]) => k === 'r/report.json')).toBe(true)
  })
  it('등록 상품·미래 출발 없음이면 요청을 보내지 않는다', async () => {
    const a = makeOps({ registered: true })
    expect((await runVerygoodPriceCheck(a.ops, VERYGOODTOUR_PRICE_TARGET, opts)).state).toBe('skipped_registered')
    expect(a.calls).toHaveLength(0)
    const b = makeOps({ dates: [] })
    expect((await runVerygoodPriceCheck(b.ops, VERYGOODTOUR_PRICE_TARGET, opts)).state).toBe('skipped_no_future_departure')
    expect(b.calls).toHaveLength(0)
  })
  it.each(['detail', 'calendar'] as const)('막힘 신호(%s 단계)면 그 자리에서 멈추고 다음 요청을 보내지 않는다', async (stopAt) => {
    const { ops, calls } = makeOps({ stopAt })
    const r = await runVerygoodPriceCheck(ops, VERYGOODTOUR_PRICE_TARGET, opts)
    expect(r.state).toBe('stopped')
    expect(r.stop?.reason).toBe(stopAt === 'detail' ? 'http_403' : 'http_429')
    expect(calls.length).toBeLessThanOrEqual(2)
  })
  it('출발별 상세에서 연결 실패면 멈추고 원인(name·code·단계)만 보고서에 남는다', async () => {
    const { ops, calls } = makeOps({ stopAt: 'pro' })
    const r = await runVerygoodPriceCheck(ops, VERYGOODTOUR_PRICE_TARGET, opts)
    expect(r.state).toBe('stopped')
    expect(r.stop).toMatchObject({ reason: 'network_error', detail: { name: 'TypeError', stage: 'dns', cause: { code: 'ENOTFOUND' } } })
    expect(calls.filter((c) => c.startsWith('detail:APP')).length).toBe(1)
    expect(r.rows.map((x) => x.status)).toEqual(['stopped', 'not_run', 'not_run'])
  })
  it('저장 가격과 같은 행이 둘 이상이면 고르지 않고 애매로 적으며 그 출발의 상세는 요청하지 않는다', async () => {
    const { ops, calls } = makeOps({ dates: ['2026-12-10'] })
    ops.storedPrices = async () => ({ '2026-12-10': { adult: 1199000, child: null, infant: null } })
    ops.fetchCalendarHtml = async () => cal([
      { d: '2026-12-10', code: 'APP1982-261210TW35', price: 1199000 },
      { d: '2026-12-10', code: 'APP1982-261210ZE35', price: 1199000 },
    ])
    const r = await runVerygoodPriceCheck(ops, VERYGOODTOUR_PRICE_TARGET, opts)
    expect(r.rows[0]).toMatchObject({ status: 'ambiguous', proCode: null, matchHow: 'ambiguous', matchCandidates: ['APP1982-261210TW35', 'APP1982-261210ZE35'] })
    expect(calls.filter((c) => c.startsWith('detail:APP'))).toHaveLength(0)
  })
  it('MenuCode 읽기', () => {
    expect(extractVerygoodMenuCode('x MenuCode: "1234"')).toBe('1234')
    expect(extractVerygoodMenuCode('없음')).toBeNull()
  })
})

// 2026-12-07 저장 원문 verygoodtour-price/APP1982/67e37b548ad3d783.json 의 달력 행(사진·주소 없음)
const RAW: VerygoodCalendarRowLite[] = [
  ['2027-03-04', 'APP1982-270304TW35', 949000], ['2027-03-04', 'APP1982-270304LJ35', 999000], ['2027-03-04', 'APP1982-270304ZE35', 999000],
  ['2027-03-04', 'APP1982-270304BX35', 1099000], ['2027-03-04', 'APP1982-270304VJD5', 1199000], ['2027-03-04', 'APP1982-270304KE', 1299000],
  ['2027-05-29', 'APP1982-270529ZE35', 999000], ['2027-05-29', 'APP1982-270529VJD5', 1099000], ['2027-05-29', 'APP1982-270529BX35', 1149000], ['2027-05-29', 'APP1982-270529TW35', 1299000],
].map(([date, proCode, adultPrice]) => ({ date: date as string, proCode: proCode as string, adultPrice: adultPrice as number, statusRaw: '예약가능', tourDays: 5 }))

describe('저장 출발 ↔ 달력 행 맞추기 (기본 코드 APP1982 단위)', () => {
  const m = (date: string, stored: { adult: number | null; ownCode?: string | null } | null) =>
    matchVerygoodStoredDeparture({ date, calendarRows: RAW, stored: stored ? { adult: stored.adult, child: null, infant: null, ownCode: stored.ownCode } : null, masterCode: 'APP1982' })
  it('자기 코드가 없으면 같은 날짜 행 중 가격이 같은 행 하나로 맞춘다(7C35 행이 없어도)', () => {
    expect(m('2027-03-04', { adult: 949000 })).toMatchObject({ how: 'same_price', candidates: ['APP1982-270304TW35'] })
    expect(m('2027-05-29', { adult: 999000 })).toMatchObject({ how: 'same_price', candidates: ['APP1982-270529ZE35'] })
    expect(m('2027-03-04', { adult: 1099000 })).toMatchObject({ how: 'same_price', candidates: ['APP1982-270304BX35'] })
  })
  it('같은 가격 후보가 2개 이상이면 애매 — 고르지 않고 후보를 전부 적는다', () => {
    const r = m('2027-03-04', { adult: 999000 })
    expect(r).toMatchObject({ how: 'ambiguous', pick: null })
    expect(r.candidates).toEqual(['APP1982-270304LJ35', 'APP1982-270304ZE35'])
  })
  it('가격이 같은 행이 없거나 저장 가격이 없으면 다른 항공 행으로 채우지 않는다', () => {
    expect(m('2027-03-04', { adult: 1 })).toMatchObject({ how: 'no_price_match', pick: null })
    expect(m('2027-03-04', null)).toMatchObject({ how: 'no_price_match', pick: null })
  })
  it('자기 전체 코드가 저장돼 있으면 가격과 상관없이 그 코드 행, 달력에 없으면 행 없음', () => {
    expect(m('2027-03-04', { adult: 1, ownCode: 'APP1982-270304BX35' })).toMatchObject({ how: 'own_code', candidates: ['APP1982-270304BX35'] })
    expect(m('2027-03-04', { adult: 949000, ownCode: 'APP1982-2703047C35' })).toMatchObject({ how: 'no_calendar_row', pick: null })
  })
  it('달력에 그 날짜 행이 하나도 없으면(12/08처럼 공급사에서 빠진 출발) 행 없음', () => {
    expect(m('2026-12-08', { adult: 1299000 })).toMatchObject({ how: 'no_calendar_row', pick: null })
  })
  it('다른 기본 코드(마스터) 행은 후보가 아니다', () => {
    const rows = [...RAW, { date: '2027-03-04', proCode: 'AGP4946-270304TW35', adultPrice: 949000, statusRaw: '예약가능', tourDays: 5 }]
    expect(matchVerygoodStoredDeparture({ date: '2027-03-04', calendarRows: rows, stored: { adult: 949000, child: null, infant: null }, masterCode: 'APP1982' }).candidates).toEqual(['APP1982-270304TW35'])
  })
})

describe('트리거', () => {
  it('요청 행이 없으면 아무것도 하지 않고, 있으면 평생 1번만 돈다. 키·간격·대상', async () => {
    expect(RECOLLECT_1207_VERYGOODTOUR_CONTENT.requestKey).toBe('parse2-recollect-1207-verygoodtour-content2:request')
    expect(RECOLLECT_1207_VERYGOODTOUR_CONTENT.runKey).toBe('parse2-recollect-1207-verygoodtour-content2:run')
    expect(VERYGOODTOUR_PRICE_GAP.verygoodtour).toEqual({ minMs: 5_000, maxMs: 8_000 })
    expect(VERYGOODTOUR_PRICE_TARGET.code).toBe('APP1982')
    const { rows, db } = fakeDb()
    const { ops } = makeOps({ dates: [] })
    expect((await tickRecollect1207VerygoodPrice(db, () => ops, { swapGlobalFetch: false })).ran).toBe(false)
    rows.set(RECOLLECT_1207_VERYGOODTOUR_CONTENT.requestKey, { supplierKey: RECOLLECT_1207_VERYGOODTOUR_CONTENT.requestKey, lastStartedAt: new Date(), lastFinishedAt: null })
    const a = await tickRecollect1207VerygoodPrice(db, () => ops, { swapGlobalFetch: false })
    expect(a.ran).toBe(true)
    expect(rows.get(RECOLLECT_1207_VERYGOODTOUR_CONTENT.runKey)?.lastFinishedAt).not.toBeNull()
    expect(await tickRecollect1207VerygoodPrice(db, () => ops, { swapGlobalFetch: false })).toEqual({ ran: false, why: 'already_claimed' })
  })
})
