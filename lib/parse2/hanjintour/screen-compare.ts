/**
 * 한진 화면 값 vs 저장 API/DB 값 비교표(봉실장 23:15: 첫 1건 성공이면 비교표). 값은 원문 그대로 나란히 놓기만 한다(덮어쓰기·추정 없음).
 * 항목: 출발일 수 · 출발일별 성인/아동/유아 · 상태 · 항공(가는편·오는편 편명).
 * 입력: 화면 원문(HanjintourScreenRaw, NCloud hanjintour/<코드>/<해시>.json) + DB SELECT 결과(ProductDeparture 행·Product 항공 편명).
 */
import { hasValue, type Got, type Parse2Product } from '@/lib/parse2/common/spec'
import { parseHanjintourScreenFlightNos, parseHanjintourScreenRawToSpec } from '@/lib/parse2/hanjintour/screen'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

export type HanjinDbDepartureRow = {
  departureDate: string // YYYY-MM-DD
  adultPrice: number | null
  childBedPrice: number | null
  infantPrice: number | null
  statusRaw: string | null
}
export type HanjinDbFlight = { out: string | null; back: string | null }

export type HanjinCompareCell = { screen: number | string | null; db: number | string | null; same: boolean }
export type HanjinCompareRow = {
  date: string
  inScreen: boolean
  inDb: boolean
  adult: HanjinCompareCell
  child: HanjinCompareCell
  infant: HanjinCompareCell
  status: HanjinCompareCell
}
export type HanjinScreenCompare = {
  gdsNo: string
  source: 'screen-json' | 'screen-dom'
  departureCount: { screen: number; db: number; both: number; screenOnly: number; dbOnly: number }
  rows: HanjinCompareRow[]
  flight: { out: HanjinCompareCell; back: HanjinCompareCell }
  /** 화면 카드 가격 ≠ 화면 JSON 성인가 */
  domMismatch: number
  differences: number
}

const v = <T>(g: Got<T> | undefined): T | null => (g && hasValue(g) ? g.value : null)
const cell = (screen: number | string | null, db: number | string | null): HanjinCompareCell => ({ screen, db, same: screen === db })

function flightNo(p: Parse2Product, which: 'out' | 'back'): string | null {
  const f = p.flights['*'] ?? Object.values(p.flights)[0]
  const leg = f ? v(f[which]) : null
  return leg ? v(leg.flightNo) : null
}

/** 화면 출발일 범위 안의 DB 행만 비교한다(화면이 첫 달만 눌렀으면 그 달만). 범위 = 화면 출발일 최소~최대 */
export function buildHanjinScreenCompare(
  raw: HanjintourScreenRaw,
  db: { departures: HanjinDbDepartureRow[]; flight: HanjinDbFlight | null; title: string; todayIso: string },
): HanjinScreenCompare {
  const { product, domMismatch, source } = parseHanjintourScreenRawToSpec(raw, { title: db.title, todayIso: db.todayIso })
  const scr = new Map(product.departures.map((d) => [d.date, d]))
  const dates = [...scr.keys()].sort()
  const lo = dates[0] ?? ''
  const hi = dates[dates.length - 1] ?? ''
  const dbIn = db.departures.filter((r) => dates.length > 0 && r.departureDate >= lo && r.departureDate <= hi)
  const dbMap = new Map(dbIn.map((r) => [r.departureDate, r]))
  const all = [...new Set([...scr.keys(), ...dbMap.keys()])].sort()
  const rows: HanjinCompareRow[] = all.map((date) => {
    const s = scr.get(date)
    const d = dbMap.get(date)
    return {
      date,
      inScreen: !!s,
      inDb: !!d,
      adult: cell(s ? v(s.adult) : null, d?.adultPrice ?? null),
      child: cell(s ? v(s.child) : null, d?.childBedPrice ?? null),
      infant: cell(s ? v(s.infant) : null, d?.infantPrice ?? null),
      status: cell(s ? (v(s.status)?.raw ?? null) : null, d?.statusRaw ?? null),
    }
  })
  // 화면 JSON 항공이 없으면 화면 글자의 'KE2117편' 꼴(녹화 화면 표기)을 쓴다
  const domFlight = parseHanjintourScreenFlightNos(raw.pageText)
  const flight = {
    out: cell(flightNo(product, 'out') ?? domFlight.out, db.flight?.out ?? null),
    back: cell(flightNo(product, 'back') ?? domFlight.back, db.flight?.back ?? null),
  }
  const both = rows.filter((r) => r.inScreen && r.inDb).length
  const differences =
    rows.reduce((n, r) => n + [r.adult, r.child, r.infant, r.status].filter((c) => !c.same).length + (r.inScreen && r.inDb ? 0 : 1), 0) +
    (flight.out.same ? 0 : 1) +
    (flight.back.same ? 0 : 1)
  return {
    gdsNo: raw.gdsNo,
    source,
    departureCount: { screen: scr.size, db: dbMap.size, both, screenOnly: scr.size - both, dbOnly: dbMap.size - both },
    rows,
    flight,
    domMismatch: domMismatch.length,
    differences,
  }
}

export function hanjinScreenCompareMarkdown(c: HanjinScreenCompare): string {
  const f = (x: HanjinCompareCell) => `${x.screen ?? '—'} / ${x.db ?? '—'}${x.same ? '' : ' ≠'}`
  const lines = [
    `# 한진 ${c.gdsNo} 화면 vs DB (원문 ${c.source})`,
    '',
    `출발일 수: 화면 ${c.departureCount.screen} · DB(같은 범위) ${c.departureCount.db} · 둘 다 ${c.departureCount.both} · 화면만 ${c.departureCount.screenOnly} · DB만 ${c.departureCount.dbOnly}`,
    `항공: 가는편 ${f(c.flight.out)} · 오는편 ${f(c.flight.back)}`,
    `차이 ${c.differences}건 · 화면 카드≠화면 JSON ${c.domMismatch}건`,
    '',
    '| 출발일 | 성인(화면/DB) | 아동 | 유아 | 상태 |',
    '|---|---|---|---|---|',
    ...c.rows.map((r) => `| ${r.date}${r.inScreen ? '' : ' (DB만)'}${r.inDb ? '' : ' (화면만)'} | ${f(r.adult)} | ${f(r.child)} | ${f(r.infant)} | ${f(r.status)} |`),
  ]
  return lines.join('\n') + '\n'
}
