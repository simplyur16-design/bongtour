/**
 * 출발공항 충돌 5개 → 항공편 기준 인천(사장님 2026-12-11 22:18 「항공편 기준 인천으로 해」).
 * 제목은 [부산출발]/[대구출발]인데 저장된 항공 구간(rawMeta.structuredSignals.routeRaw) 가는편 출발이 인천인 5개만.
 *  - 쓰는 칸: departureAirportLabel = 'incheon', localDepartureTag = [](지방출발 태그 제거 — 태그는 공항 값과 같게). 다른 칸·스키마·DELETE 0.
 *  - 쓰기 전 확인: 5개 모두 지금 라벨이 정해 둔 지방 값이고 태그가 그 값 하나이며, 가는편 항공 구간 출발이 인천이어야 한다. 하나라도 아니면 쓰지 않는다.
 *  - 쓰기 전 상품별 NCloud 비공개 백업(`departure-airport-incheon5-1211/<run시각>/backup/<id>.json`). 백업 실패면 쓰지 않는다.
 *  - 한 트랜잭션 안에서 5개를 쓰고 쓴 행 수가 5가 아니면 전부 되돌린다.
 *  - 공급사 요청 0(이 모듈에는 네트워크 호출이 없다 — deps 로 DB·NCloud 만).
 *  - 요청 행 `departure-airport-incheon5-1211:request` 가 있을 때만 한 번 돈다(배포만으로는 안 돈다).
 * REGRESSION-FREEZE[departure-airport-incheon5-1211]: manifest
 */
import { airportOfKoreanText } from '@/lib/parse2/common/departure-raw'

export const DEPARTURE_AIRPORT_INCHEON5_1211 = {
  requestKey: 'departure-airport-incheon5-1211:request',
  runKey: 'departure-airport-incheon5-1211:run',
  prefix: 'departure-airport-incheon5-1211',
  /** id → 지금 저장된 지방 값(이 값일 때만 바꾼다) */
  targets: {
    cmv4sdabp06g9vfapaxt5xes7: 'busan',
    cmv8ak6vy03oe1wlkynwtbmy5: 'busan',
    cmvazeeu216jg1wlklmou4xk1: 'daegu',
    cmvgp909g002ql2zdv56srtsj: 'daegu',
    cmvgwf544029jaicvnz54ok19: 'busan',
  } as Readonly<Record<string, string>>,
} as const

export type Incheon5Row = { id: string; departureAirportLabel: string | null; localDepartureTag: string[]; rawMeta: string | null }

/** 저장 항공 구간의 가는편(첫 구간, 화살표 앞) 출발 공항. 모르면 null */
export function outboundAirportFromRouteRaw(routeRaw: string | null | undefined): { airport: string | null; evidence: string | null } {
  const route = String(routeRaw ?? '').trim()
  if (!route) return { airport: null, evidence: null }
  const first = route.split('/')[0]!.trim()
  const dep = first.split(/→|->|=>|▶/)[0]!.trim()
  return { airport: dep ? airportOfKoreanText(dep) : null, evidence: first }
}

export function routeRawOf(rawMeta: string | null): string | null {
  if (!rawMeta) return null
  try {
    const j = JSON.parse(rawMeta) as { structuredSignals?: { routeRaw?: unknown } }
    return typeof j?.structuredSignals?.routeRaw === 'string' ? j.structuredSignals.routeRaw : null
  } catch {
    return null
  }
}

export type Incheon5Check = { id: string; ok: boolean; why: string; before: { label: string | null; tag: string[] }; evidence: string | null }

/** 쓰기 전 확인(순수) — 5개 모두 ok 여야 쓴다 */
export function checkIncheon5(rows: readonly Incheon5Row[]): { ok: boolean; checks: Incheon5Check[] } {
  const want = DEPARTURE_AIRPORT_INCHEON5_1211.targets
  const byId = new Map(rows.map((r) => [r.id, r]))
  const checks: Incheon5Check[] = Object.keys(want).map((id) => {
    const r = byId.get(id)
    if (!r) return { id, ok: false, why: 'not_found', before: { label: null, tag: [] }, evidence: null }
    const before = { label: r.departureAirportLabel, tag: [...(r.localDepartureTag ?? [])] }
    const { airport, evidence } = outboundAirportFromRouteRaw(routeRawOf(r.rawMeta))
    if (airport !== 'incheon') return { id, ok: false, why: `flight_not_incheon:${airport ?? 'unknown'}`, before, evidence }
    if (r.departureAirportLabel !== want[id]) return { id, ok: false, why: `label_changed:${r.departureAirportLabel ?? ''}`, before, evidence }
    if (before.tag.length !== 1 || before.tag[0] !== want[id]) return { id, ok: false, why: `tag_changed:${before.tag.join('+')}`, before, evidence }
    return { id, ok: true, why: 'ok', before, evidence }
  })
  return { ok: checks.length === 5 && checks.every((c) => c.ok), checks }
}

export type Incheon5Deps = {
  load(ids: string[]): Promise<Incheon5Row[]>
  backup(id: string, data: unknown): Promise<void>
  /** 한 트랜잭션: id·지금 라벨 조건으로 5개 쓰기, 쓴 행 수 합이 5가 아니면 throw 로 전부 되돌림. 쓴 행 수 */
  writeAll(items: Array<{ id: string; fromLabel: string }>): Promise<number>
  put(key: string, v: unknown): Promise<void>
}

export type Incheon5Result =
  | { written: 0; status: 'check_failed' | 'backup_failed' | 'rolled_back'; checks: Incheon5Check[]; error?: string }
  | { written: 5; status: 'written'; checks: Incheon5Check[]; after: Incheon5Row[] }

export async function runIncheon5(deps: Incheon5Deps): Promise<Incheon5Result> {
  const ids = Object.keys(DEPARTURE_AIRPORT_INCHEON5_1211.targets)
  const rows = await deps.load(ids)
  const { ok, checks } = checkIncheon5(rows)
  if (!ok) return { written: 0, status: 'check_failed', checks }
  try {
    for (const r of rows) await deps.backup(r.id, { id: r.id, departureAirportLabel: r.departureAirportLabel, localDepartureTag: r.localDepartureTag })
  } catch (e) {
    return { written: 0, status: 'backup_failed', checks, error: e instanceof Error ? e.message : String(e) }
  }
  try {
    const n = await deps.writeAll(ids.map((id) => ({ id, fromLabel: DEPARTURE_AIRPORT_INCHEON5_1211.targets[id]! })))
    if (n !== 5) return { written: 0, status: 'rolled_back', checks, error: `count:${n}` }
  } catch (e) {
    return { written: 0, status: 'rolled_back', checks, error: e instanceof Error ? e.message : String(e) }
  }
  const after = await deps.load(ids)
  return { written: 5, status: 'written', checks, after }
}
