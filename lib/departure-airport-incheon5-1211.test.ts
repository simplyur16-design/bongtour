/**
 * 출발공항 충돌 5개 → 항공편 기준 인천(사장님 2026-12-11 22:18 「항공편 기준 인천으로 해」).
 * 아래 항공 구간은 2026-12-11 DB SELECT 로 읽은 실제 rawMeta.structuredSignals.routeRaw 값이다.
 */
import { describe, expect, it } from 'vitest'
import { checkIncheon5, outboundAirportFromRouteRaw, runIncheon5, DEPARTURE_AIRPORT_INCHEON5_1211, type Incheon5Row } from '@/lib/departure-airport-incheon5-1211'

const REAL: Array<[string, string, string]> = [
  ['cmv4sdabp06g9vfapaxt5xes7', 'busan', 'OZ222 인천 → 뉴욕 / OZ221 뉴욕 → 인천'],
  ['cmv8ak6vy03oe1wlkynwtbmy5', 'busan', 'SK988 인천 → 레이캬비크 / SK987 레이캬비크 → 인천'],
  ['cmvazeeu216jg1wlklmou4xk1', 'daegu', 'KE0963 인천 국제공항 → 부다페스트 리스트 페렌츠 국제공항 / KE0964 부다페스트 리스트 페렌츠 국제공항 → 인천 국제공항'],
  ['cmvgp909g002ql2zdv56srtsj', 'daegu', 'KE0937 인천 국제공항 → 빈 국제공항 / KE0938 빈 국제공항 → 인천 국제공항'],
  ['cmvgwf544029jaicvnz54ok19', 'busan', '인천 → 파리 / 파리 → 인천'],
]
const rows = (): Incheon5Row[] =>
  REAL.map(([id, lab, route]) => ({ id, departureAirportLabel: lab, localDepartureTag: [lab], rawMeta: JSON.stringify({ structuredSignals: { routeRaw: route } }) }))

function fakeDeps(start: Incheon5Row[], opts: { failBackup?: boolean; writeCount?: number } = {}) {
  let db = start.map((r) => ({ ...r }))
  const backups: string[] = []
  return {
    backups,
    get db() {
      return db
    },
    deps: {
      load: async (ids: string[]) => db.filter((r) => ids.includes(r.id)),
      backup: async (id: string) => {
        if (opts.failBackup) throw new Error('ncloud_down')
        backups.push(id)
      },
      writeAll: async (items: Array<{ id: string; fromLabel: string }>) => {
        const next = db.map((r) => {
          const it = items.find((x) => x.id === r.id && x.fromLabel === r.departureAirportLabel)
          return it ? { ...r, departureAirportLabel: 'incheon', localDepartureTag: [] } : r
        })
        const n = opts.writeCount ?? next.filter((r, i) => r !== db[i]).length
        if (n !== 5) throw new Error(`departure_airport_incheon5_count_mismatch:${n}`)
        db = next
        return n
      },
      put: async () => {},
    },
  }
}

describe('출발공항 충돌 5개 → 인천', () => {
  it('대상은 정확히 5개', () => {
    expect(Object.keys(DEPARTURE_AIRPORT_INCHEON5_1211.targets)).toHaveLength(5)
  })

  it.each(REAL)('%s — 저장 항공 구간 가는편 출발 = 인천', (_id, _lab, route) => {
    expect(outboundAirportFromRouteRaw(route).airport).toBe('incheon')
  })

  it('가는편이 인천이 아니거나 모르면 그 상품은 통과 못 함(전체 안 씀)', () => {
    expect(outboundAirportFromRouteRaw('BX141 김해 → 다낭 / BX142 다낭 → 김해').airport).toBe('busan')
    expect(outboundAirportFromRouteRaw('').airport).toBeNull()
    const r = rows()
    r[0] = { ...r[0]!, rawMeta: JSON.stringify({ structuredSignals: { routeRaw: 'BX141 김해 → 뉴욕' } }) }
    expect(checkIncheon5(r).ok).toBe(false)
  })

  it('라벨·태그가 이미 바뀌었으면 쓰지 않음', () => {
    const r = rows()
    r[2] = { ...r[2]!, departureAirportLabel: 'incheon', localDepartureTag: [] }
    const c = checkIncheon5(r)
    expect(c.ok).toBe(false)
    expect(c.checks.find((x) => x.id === r[2]!.id)!.why).toMatch(/label_changed/)
  })

  it('백업 후 5개 쓰기 → 라벨 인천·태그 없음', async () => {
    const f = fakeDeps(rows())
    const res = await runIncheon5(f.deps)
    expect(res.status).toBe('written')
    expect(res.written).toBe(5)
    expect(f.backups).toHaveLength(5)
    for (const r of f.db) {
      expect(r.departureAirportLabel).toBe('incheon')
      expect(r.localDepartureTag).toEqual([])
    }
  })

  it('백업 실패면 쓰지 않음', async () => {
    const f = fakeDeps(rows(), { failBackup: true })
    const res = await runIncheon5(f.deps)
    expect(res.status).toBe('backup_failed')
    expect(f.db.every((r) => r.departureAirportLabel !== 'incheon')).toBe(true)
  })

  it('쓴 행 수가 5가 아니면 되돌림', async () => {
    const f = fakeDeps(rows(), { writeCount: 4 })
    const res = await runIncheon5(f.deps)
    expect(res.status).toBe('rolled_back')
    expect(f.db.every((r) => r.departureAirportLabel !== 'incheon')).toBe(true)
  })

  it('모듈에 네트워크 호출 없음', async () => {
    const { readFileSync } = await import('node:fs')
    const s = readFileSync('lib/departure-airport-incheon5-1211.ts', 'utf8')
    expect(s).not.toMatch(/fetch\(|playwright|axios/)
  })
})
