/**
 * 출발공항 칸 채우기 — 서버(Railway worker) 작업. 사장님 2026-12-11 19:24 「출발공항 칸 먼저 채우고 추천 기준으로 묶음과 디자인 다시 해」(1단계).
 *  - 대상: 7곳(하나·한진·노랑풍선·모두·참좋은·교원·롯데) 공개 해외 상품 중 출발공항이 빈 상품
 *    (빈 칸 정의는 7곳 채우기와 같다: localDepartureTag·departureAirportLabel·출발일 행 가는편 출발공항이 모두 비어 있음 — blankCells).
 *  - 값: 이미 저장된 원문만(DB 의 제목·항공 구조·출발일 행·일정 원문, 한진은 NCloud 저장 원문의 가는편 출발공항).
 *    등록과 같은 새 파서 함수(buildRegisterParse2Geo → departureFieldsFromParse2, planDepartureAirport)를 쓴다.
 *    원문에 한국 공항 표기가 없으면(기본 규칙) 인천으로 짐작해 쓰지 않고 빈 칸으로 남겨 표에 사유를 적는다.
 *  - 쓰는 칸: departureAirportLabel(빈 칸일 때만), localDepartureTag(지방출발로 읽혔고 빈 칸일 때만). 제목·가격·다른 칸·스키마·DELETE 0.
 *  - 공급사 요청 0(이 모듈에는 네트워크 호출이 없다 — deps 로 DB·NCloud 만).
 *  - 쓰기 전 상품별 NCloud 백업 → 트랜잭션 안에서 다시 읽어 빈 칸 확인 + 쓴 행 수 1 확인(아니면 되돌림) → 쓴 뒤 다시 읽어 확인.
 *  - 다시 돌려도 이미 채운 상품은 빈 칸이 아니라 건너뛴다(멱등).
 * REGRESSION-FREEZE[departure-airport-fill-1211]: 빈 칸만·원문만·인천 짐작 0·공급사 요청 0·백업 후 쓰기·삭제 0 — manifest
 */
import { blankCells, planDepartureAirport, SUPPLIER7, SUPPLIER7_LABEL, type FillProduct, type FillReason, type RawContent, type Supplier7 } from '@/lib/register-supplier7-fill'

export const DEPARTURE_AIRPORT_FILL_1211 = {
  requestKey: 'departure-airport-fill-1211:request',
  runKey: 'departure-airport-fill-1211:run',
  prefix: 'departure-airport-fill-1211',
} as const

export type DepFillWriteData = { departureAirportLabel: string; localDepartureTag?: string[] }

export type DepFillDeps = {
  /** 7곳 공개(등록·노출 중) 해외 상품 목록 */
  listProducts(): Promise<Array<{ id: string; originSource: string; originCode: string }>>
  loadProduct(id: string): Promise<FillProduct | null>
  /** 공급사별 NCloud 원문 목록: 상품 코드 → 키(오래된 것 먼저) */
  listRaw(supplier: Supplier7): Promise<Map<string, string[]>>
  readRaw(key: string): Promise<unknown | null>
  hasAdapter(supplier: Supplier7): boolean
  normalizeRaw(supplier: Supplier7, code: string, json: unknown): RawContent | null
  backup(productId: string, data: unknown): Promise<void>
  /** 트랜잭션: 다시 읽어 출발공항이 여전히 빈 칸일 때만 쓰고, 쓴 행 수가 1이 아니면 되돌린다. 쓴 행 수(0 또는 1) */
  write(productId: string, data: DepFillWriteData): Promise<number>
  now(): Date
}

export type DepFillStatus = 'written' | 'not_blank' | 'blank_kept' | 'dry_run' | 'backup_failed' | 'write_skipped' | 'verify_mismatch' | 'error'
export type DepFillResult = {
  id: string
  src: string
  code: string
  status: DepFillStatus
  airport?: string
  tag?: string[]
  /** 근거(새 파서 basis: 어느 원문 칸의 어떤 글자) */
  basis?: string
  reason?: FillReason
  usedNcloudRaw?: boolean
  error?: string
}

const isSupplier7 = (s: string): s is Supplier7 => (SUPPLIER7 as readonly string[]).includes(s)
const has = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0

export async function processDepartureAirportProduct(
  deps: DepFillDeps,
  ref: { id: string; originSource: string; originCode: string },
  rawIndex: Map<Supplier7, Map<string, string[]>>,
  opts: { dryRun?: boolean } = {},
): Promise<DepFillResult | null> {
  if (!isSupplier7(ref.originSource)) return null
  const sup = ref.originSource
  const p = await deps.loadProduct(ref.id)
  if (!p || p.travelScope !== 'overseas') return null
  const base = { id: p.id, src: sup, code: p.originCode }
  if (!blankCells(p).departureAirport) return { ...base, status: 'not_blank' }
  let plan = planDepartureAirport(p)
  let usedNcloudRaw = false
  // DB 원문으로 못 정하면 NCloud 저장 원문(변환기가 있는 공급사)을 본다 — 이미 저장된 것만, 최근 3개까지
  if (!plan.patch && deps.hasAdapter(sup)) {
    const keys = rawIndex.get(sup)?.get(p.originCode) ?? []
    for (const k of [...keys].reverse().slice(0, 3)) {
      const j = await deps.readRaw(k).catch(() => null)
      const raw = j == null ? null : deps.normalizeRaw(sup, p.originCode, j)
      if (!raw || !has(raw.product.outboundDepartureAirport)) continue
      const again = planDepartureAirport(p, raw)
      if (again.patch) {
        plan = again
        usedNcloudRaw = true
      }
      break
    }
  }
  if (!plan.patch?.departureAirportLabel) return { ...base, status: 'blank_kept', reason: plan.reason, ...(plan.basis ? { basis: plan.basis } : {}) }
  const data: DepFillWriteData = {
    departureAirportLabel: plan.patch.departureAirportLabel,
    ...(plan.patch.localDepartureTag?.length ? { localDepartureTag: [...plan.patch.localDepartureTag] } : {}),
  }
  const found = { airport: data.departureAirportLabel, tag: data.localDepartureTag ?? [], ...(plan.basis ? { basis: plan.basis } : {}), usedNcloudRaw }
  if (opts.dryRun) return { ...base, status: 'dry_run', ...found }
  try {
    await deps.backup(p.id, {
      id: p.id,
      originSource: p.originSource,
      originCode: p.originCode,
      registrationStatus: p.registrationStatus,
      departureAirportLabel: p.departureAirportLabel ?? null,
      localDepartureTag: p.localDepartureTag ?? [],
      backedUpAt: deps.now().toISOString(),
    })
  } catch (e) {
    return { ...base, status: 'backup_failed', ...found, error: String(e instanceof Error ? e.message : e).slice(0, 200) }
  }
  const n = await deps.write(p.id, data)
  if (n !== 1) return { ...base, status: 'write_skipped', ...found, error: 'not_blank_at_write_or_count_mismatch' }
  const post = await deps.loadProduct(p.id)
  const ok = !!post && post.departureAirportLabel === data.departureAirportLabel && (!data.localDepartureTag || JSON.stringify(post.localDepartureTag ?? []) === JSON.stringify(data.localDepartureTag))
  return { ...base, status: ok ? 'written' : 'verify_mismatch', ...found, ...(ok ? {} : { error: 'reload_value_differs' }) }
}

export type DepFillTable = {
  total: number
  byStatus: Record<string, number>
  /** 공급사 → 공항 → 채운(또는 dry-run 채울) 수 */
  filled: Record<string, Record<string, number>>
  /** 공급사 → 사유 → 빈 칸으로 남은 수 */
  kept: Record<string, Record<string, number>>
  /** 공급사 새 요청이 있어야 알 수 있는 수(원문에 한국 공항 표기 없음) */
  needsSupplierRequest: number
}

export function buildDepFillTable(results: DepFillResult[]): DepFillTable {
  const t: DepFillTable = { total: results.length, byStatus: {}, filled: {}, kept: {}, needsSupplierRequest: 0 }
  for (const r of results) {
    t.byStatus[r.status] = (t.byStatus[r.status] ?? 0) + 1
    if ((r.status === 'written' || r.status === 'dry_run') && r.airport) {
      const m = (t.filled[r.src] ??= {})
      m[r.airport] = (m[r.airport] ?? 0) + 1
    }
    if (r.status === 'blank_kept') {
      const m = (t.kept[r.src] ??= {})
      const k = r.reason ?? 'NOT_IN_RAW'
      m[k] = (m[k] ?? 0) + 1
      t.needsSupplierRequest++
    }
  }
  return t
}

export function renderDepFillTableMd(t: DepFillTable, meta: { runAt: string; dryRun?: boolean }): string {
  const lines = [`# 출발공항 칸 채우기 ${meta.dryRun ? '(dry-run)' : ''} — ${meta.runAt}`, '', `대상 ${t.total} · ${Object.entries(t.byStatus).map(([k, v]) => `${k} ${v}`).join(' · ')}`, '', '| 공급사 | 채움(공항별) | 빈 칸 유지(사유별) |', '|---|---|---|']
  for (const s of SUPPLIER7) {
    const f = t.filled[s] ?? {}
    const k = t.kept[s] ?? {}
    if (!Object.keys(f).length && !Object.keys(k).length) continue
    lines.push(`| ${SUPPLIER7_LABEL[s]} | ${Object.entries(f).map(([a, n]) => `${a} ${n}`).join(', ') || '-'} | ${Object.entries(k).map(([a, n]) => `${a} ${n}`).join(', ') || '-'} |`)
  }
  lines.push('', `공급사 새 요청이 있어야 알 수 있는 상품: ${t.needsSupplierRequest} (이번 작업은 요청하지 않음)`)
  return lines.join('\n') + '\n'
}

export async function runDepartureAirportFill(
  deps: DepFillDeps,
  opts: { dryRun?: boolean; onProgress?: (done: number, total: number) => Promise<unknown> } = {},
): Promise<{ results: DepFillResult[]; table: DepFillTable; errors: number }> {
  const refs = await deps.listProducts()
  const rawIndex = new Map<Supplier7, Map<string, string[]>>()
  for (const s of SUPPLIER7) if (deps.hasAdapter(s)) rawIndex.set(s, await deps.listRaw(s).catch(() => new Map()))
  const results: DepFillResult[] = []
  let errors = 0
  for (const ref of refs) {
    try {
      const r = await processDepartureAirportProduct(deps, ref, rawIndex, { dryRun: opts.dryRun })
      if (r) results.push(r)
    } catch (e) {
      errors++
      results.push({ id: ref.id, src: ref.originSource, code: ref.originCode, status: 'error', error: String(e instanceof Error ? e.message : e).slice(0, 200) })
    }
    if (opts.onProgress && results.length % 50 === 0) await opts.onProgress(results.length, refs.length).catch(() => undefined)
  }
  return { results, table: buildDepFillTable(results), errors }
}
