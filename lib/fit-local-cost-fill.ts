/**
 * 에어텔 추천일정 활동 금액 채우기(서버, 요청 행이 있을 때만) — 사장님 2026-12-08 00:16 「현지 통화 금액은 기존 메모 칸에 넣어」.
 *  - Gemini + Google 검색 그라운딩(googleSearch)으로 확인한 현지 통화 실제 금액만 메모 칸에 `JPY 1500` 형식으로 넣는다.
 *    응답에 그라운딩(검색어·검색 결과)이 없으면 그 상품의 금액은 하나도 넣지 않는다(짐작 0). 환율 계산 0, 출처 저장·표시 0.
 *  - 원화 칸(estimatedCostKrw)은 대상 활동 전부 비운다(기존 원화 추정치 포함). 기존 메모 글은 ` | ` 뒤에 그대로 남긴다.
 *  - 첫 요청에서 그라운딩이 되는지 확인한다: 요청 오류(도구 미지원 등)나 그라운딩 없음이면 그 자리에서 멈추고 보고서에 이유를 남긴다.
 *  - Gemini 간격 없음·동시 2·429/결제/한도 오류 즉시 멈춤. 쓰기 전 상품별 백업(NCloud 비공개), 상품 단위 트랜잭션.
 * REGRESSION-FREEZE[fit-local-cost-note-1208]: 그라운딩 확인 금액만·원화 칸 비움·메모 보존 — manifest
 */
import type { PrismaClient } from '@prisma/client'
import { composeLocalCostNote, isValidLocalCost, type LocalCost } from '@/lib/fit-local-cost'
import { DAY_TEXT_STOP_RE } from '@/lib/register-day-text-gemini'
import { reclaimStaleRun } from '@/lib/scraper-state-stale-reclaim'
import { classifyGeminiError, describeLedgerSkip, ledgerCheck, ledgerRecord, type LedgerCtx, type LedgerDeps } from '@/lib/gemini-call-ledger'

export type CostActivity = { id: string; title: string; category: string; location: string | null; description: string | null; estimatedCostKrw: number | null; estimatedCostNote: string | null }
export type CostProduct = { productId: string; title: string; country: string | null; city: string | null; days: Array<{ dayNumber: number; title: string; activities: CostActivity[] }> }

/** 검색 그라운딩 응답: text(모델 출력)와 grounded(검색어·검색 결과가 실제로 붙었는지) */
export type GroundedGenerate = (prompt: string) => Promise<{ text: string; grounded: boolean }>

export function buildLocalCostPrompt(p: CostProduct): string {
  const acts = p.days.flatMap((d) => d.activities.map((a) => ({ id: a.id, day: d.dayNumber, category: a.category, title: a.title, location: a.location ?? '' })))
  return `You are checking real admission / ticket / menu prices for a travel itinerary in ${[p.city, p.country].filter(Boolean).join(', ')} (product: ${p.title}).
Use Google Search. For each activity, find the CURRENT official price in the LOCAL currency of the place, exactly as written on an official or widely trusted page (official site, operator, menu).
STRICT RULES:
- Only output an amount that a search result states explicitly for that exact place/item. If not found, if it is free, if it varies, or if you are unsure, output null.
- Never estimate, never average, never convert currencies, never use KRW.
- Adult standard price, one person.
- Output ONLY a JSON array, no markdown, no sources: [{"id":"...","currency":"JPY","amount":1500}] with currency as ISO 4217 code and amount as a plain number, or {"id":"...","currency":null,"amount":null}.
Activities:
${JSON.stringify(acts)}`
}

export function parseLocalCostResponse(text: string, ids: readonly string[]): Map<string, LocalCost> {
  const out = new Map<string, LocalCost>()
  const m = /\[[\s\S]*\]/.exec(String(text ?? ''))
  if (!m) return out
  let arr: unknown
  try {
    arr = JSON.parse(m[0])
  } catch {
    return out
  }
  if (!Array.isArray(arr)) return out
  const allowed = new Set(ids)
  for (const r of arr as Array<{ id?: unknown; currency?: unknown; amount?: unknown }>) {
    const id = String(r?.id ?? '')
    const c = { currency: String(r?.currency ?? '').toUpperCase(), amount: Number(r?.amount) }
    if (allowed.has(id) && isValidLocalCost(c)) out.set(id, c)
  }
  return out
}

export type CostRow = { productId: string; status: 'written' | 'no_grounding' | 'no_activities' | 'error' | 'stopped' | 'dry_run' | 'skipped_ledger'; activities: number; confirmed: number; blank: number; krwCleared?: number; reason?: string }
export type CostFillReport = { products: number; ran: number; activities: number; confirmed: number; blank: number; krwCleared: number; stopped: string | null; groundingCheck: 'ok' | 'failed' | 'not_run'; rows: CostRow[] }

type Db = Pick<PrismaClient, 'fitItineraryActivity' | '$transaction'>

/** 프롬프트·검사 규칙을 바꾸면 올린다(장부 무효화). 모델은 gemini-client 가 정하므로 장부에는 'grounded' 표식만 */
export const LOCAL_COST_PROMPT_VERSION = 'v1'

/** 한 상품: 그라운딩 생성 → 대상 활동 전부 원화 칸 비우고, 확인된 금액만 메모 칸에 넣기(트랜잭션) */
export async function fillLocalCostForProduct(db: Db, p: CostProduct, generate: GroundedGenerate, opts: { dryRun?: boolean; backup?: (id: string, data: unknown) => Promise<unknown>; ledger?: LedgerDeps; forceLedger?: boolean } = {}): Promise<CostRow & { costs?: Map<string, LocalCost> }> {
  const acts = p.days.flatMap((d) => d.activities)
  if (!acts.length) return { productId: p.productId, status: 'no_activities', activities: 0, confirmed: 0, blank: 0 }
  let res: { text: string; grounded: boolean }
  // 같은 활동 목록(프롬프트)으로 이미 확인해 쓴 상품은 다시 검색 그라운딩 호출을 하지 않는다(재시작·재요청마다 전체를 다시 부르던 것) — gemini-ledger-1208
  const prompt = buildLocalCostPrompt(p)
  const lctx: LedgerCtx = { kind: 'fit-local-cost', model: 'grounded', promptVersion: LOCAL_COST_PROMPT_VERSION, input: prompt, force: opts.forceLedger }
  if (!opts.dryRun) {
    const d = await ledgerCheck(lctx, opts.ledger)
    if (d.skip) {
      console.log(describeLedgerSkip('fit-local-cost', d))
      return { productId: p.productId, status: 'skipped_ledger', activities: acts.length, confirmed: 0, blank: 0, reason: `ledger:${d.reason}` }
    }
  }
  try {
    res = await generate(prompt)
  } catch (e) {
    if (!opts.dryRun) await ledgerRecord(lctx, classifyGeminiError(e), opts.ledger)
    const msg = e instanceof Error ? e.message : String(e)
    if (DAY_TEXT_STOP_RE.test(msg)) return { productId: p.productId, status: 'stopped', activities: acts.length, confirmed: 0, blank: acts.length, reason: msg.slice(0, 200) }
    return { productId: p.productId, status: 'error', activities: acts.length, confirmed: 0, blank: acts.length, reason: msg.slice(0, 200) }
  }
  const costs = res.grounded ? parseLocalCostResponse(res.text, acts.map((a) => a.id)) : new Map<string, LocalCost>()
  const krwCleared = acts.filter((a) => a.estimatedCostKrw != null).length
  const row: CostRow = { productId: p.productId, status: res.grounded ? 'written' : 'no_grounding', activities: acts.length, confirmed: costs.size, blank: acts.length - costs.size, krwCleared }
  if (opts.dryRun) return { ...row, status: 'dry_run', costs }
  await opts.backup?.(p.productId, acts)
  const updates = acts
    .map((a) => ({ a, note: composeLocalCostNote(costs.get(a.id) ?? null, a.estimatedCostNote) }))
    .filter(({ a, note }) => a.estimatedCostKrw != null || note !== (a.estimatedCostNote ?? null))
  if (updates.length) {
    await db.$transaction(updates.map(({ a, note }) => db.fitItineraryActivity.update({ where: { id: a.id }, data: { estimatedCostKrw: null, estimatedCostNote: note } })))
  }
  // 저장까지 끝난 뒤에 장부에 남긴다(쓰기가 실패하면 다음 실행이 다시 시도할 수 있게). 그라운딩 없음은 짧게만 막는다(rejected)
  await ledgerRecord(lctx, res.grounded ? 'applied' : 'rejected', opts.ledger)
  return { ...row, costs }
}

export async function loadCostProducts(prisma: PrismaClient): Promise<CostProduct[]> {
  const masters = await prisma.fitItineraryMaster.findMany({
    select: {
      productId: true,
      product: { select: { title: true, country: true, primaryDestination: true, destination: true, registrationStatus: true } },
      days: { orderBy: { dayNumber: 'asc' }, select: { dayNumber: true, title: true, activities: { orderBy: { order: 'asc' }, select: { id: true, title: true, category: true, location: true, description: true, estimatedCostKrw: true, estimatedCostNote: true } } } },
    },
    orderBy: { productId: 'asc' },
  })
  return masters
    .filter((m) => m.product && m.product.registrationStatus !== 'rejected')
    .map((m) => ({ productId: m.productId, title: m.product!.title, country: m.product!.country, city: m.product!.primaryDestination ?? m.product!.destination, days: m.days }))
}

/** 여러 상품 — 첫 상품으로 그라운딩 확인(실패면 전체 멈춤), 이후 동시 2·간격 없음·429/결제 멈춤 */
export async function fillLocalCosts(
  db: Db,
  products: readonly CostProduct[],
  generate: GroundedGenerate,
  opts: { concurrency?: number; dryRun?: boolean; backup?: (id: string, data: unknown) => Promise<unknown>; afterWrite?: (id: string) => Promise<unknown>; onProgress?: (r: CostFillReport) => Promise<unknown>; ledger?: LedgerDeps; forceLedger?: boolean } = {},
): Promise<CostFillReport> {
  const rows: CostRow[] = []
  let stopped: string | null = null
  let groundingCheck: CostFillReport['groundingCheck'] = 'not_run'
  const report = (): CostFillReport => ({
    products: products.length,
    ran: rows.length,
    activities: rows.reduce((n, r) => n + r.activities, 0),
    confirmed: rows.reduce((n, r) => n + r.confirmed, 0),
    blank: rows.reduce((n, r) => n + r.blank, 0),
    krwCleared: rows.reduce((n, r) => n + (r.krwCleared ?? 0), 0),
    stopped,
    groundingCheck,
    rows,
  })
  const withActs = products.filter((p) => p.days.some((d) => d.activities.length))
  let next = 0
  const one = async (p: CostProduct) => {
    const r = await fillLocalCostForProduct(db, p, generate, { dryRun: opts.dryRun, backup: opts.backup, ledger: opts.ledger, forceLedger: opts.forceLedger })
    const row: CostRow = { productId: r.productId, status: r.status, activities: r.activities, confirmed: r.confirmed, blank: r.blank, krwCleared: r.krwCleared, reason: r.reason }
    rows.push(row)
    if (row.status === 'stopped') stopped = row.reason ?? 'stopped'
    if (!opts.dryRun && (row.status === 'written' || row.status === 'no_grounding')) await opts.afterWrite?.(p.productId)?.catch(() => undefined)
    await opts.onProgress?.(report())?.catch(() => undefined)
    return row
  }
  // 그라운딩 확인: 첫 상품. 오류·그라운딩 없음이면 멈춘다(이 상품은 원화 칸만 비워짐 — 금액 0)
  // 장부로 건너뛴 상품(이미 확인해 쓴 것)은 호출이 없으니 확인 대상이 아니다 — 처음 실제 호출한 상품이 확인 상품
  while (withActs.length && next < withActs.length && groundingCheck === 'not_run') {
    const first = await one(withActs[next++])
    if (first.status === 'skipped_ledger') continue
    if (first.status === 'written' || first.status === 'dry_run') groundingCheck = 'ok'
    else {
      groundingCheck = 'failed'
      stopped = stopped ?? `grounding_check_failed:${first.status}${first.reason ? `:${first.reason}` : ''}`
      return report()
    }
  }
  const conc = Math.min(3, Math.max(1, opts.concurrency ?? 2))
  const worker = async () => {
    while (!stopped && next < withActs.length) await one(withActs[next++])
  }
  await Promise.all(Array.from({ length: conc }, worker))
  return report()
}

/** 실제 Gemini(SDK) + googleSearch 도구. 그라운딩 여부는 응답 groundingMetadata(검색어·검색 결과)로 본다. 키 값은 읽기만 */
export async function geminiGroundedGenerate(prompt: string): Promise<{ text: string; grounded: boolean }> {
  const { geminiTimeoutOpts, getGenAI, getModelName } = await import('@/lib/gemini-client')
  // SDK 0.24 타입에는 googleSearch 가 없어 그대로 넘긴다(요청 본문에 그대로 실림). 도구 미지원이면 API 가 오류를 돌려준다
  const tools = [{ googleSearch: {} }] as unknown as NonNullable<Parameters<ReturnType<typeof getGenAI>['getGenerativeModel']>[0]['tools']>
  const model = getGenAI().getGenerativeModel({ model: getModelName(), tools, generationConfig: { temperature: 0 } })
  const r = await model.generateContent(prompt, geminiTimeoutOpts())
  const gm = r.response.candidates?.[0]?.groundingMetadata as { webSearchQueries?: string[]; groundingChunks?: unknown[] } | undefined
  const grounded = !!gm && ((gm.webSearchQueries?.length ?? 0) > 0 || (gm.groundingChunks?.length ?? 0) > 0)
  return { text: r.response.text(), grounded }
}

export const LOCAL_COST_FILL_1208 = { requestKey: 'fit-local-cost-fill-1208:request', runKey: 'fit-local-cost-fill-1208:run', prefix: 'fit-local-cost-fill-1208' }

export async function tickLocalCostFill1208(prisma: PrismaClient): Promise<{ ran: false; why: string } | { ran: true; report: CostFillReport; prefix: string }> {
  const K = LOCAL_COST_FILL_1208
  const req = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: K.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  if (!(process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '').trim()) return { ran: false, why: 'no_key' }
  const now = new Date()
  const prev = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: K.runKey } })
  // 새 요청(처음·다시 요청)이면 장부를 건너뛰고 전체를 다시 확인한다. 배포로 죽은 실행을 이어 받는 경우만 장부로 이미 쓴 상품을 건너뛴다(gemini-ledger-1208)
  let freshRequest = true
  if (!prev) {
    try {
      await prisma.scraperSupplierState.create({ data: { supplierKey: K.runKey, lastStartedAt: now } })
    } catch {
      return { ran: false, why: 'already_claimed' }
    }
  } else {
    const c = await prisma.scraperSupplierState.updateMany({
      where: { supplierKey: K.runKey, lastFinishedAt: { not: null }, lastStartedAt: { lt: req.lastStartedAt } },
      data: { lastStartedAt: now, lastFinishedAt: null },
    })
    if (c.count !== 1) {
      if (!(await reclaimStaleRun(prisma, K.runKey, prev, now))) return { ran: false, why: 'already_claimed' }
      freshRequest = false
    }
  }
  const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
  const { rebuildProductPublicDetailPayload } = await import('@/lib/product-public-detail/persist-payload')
  const prefix = `${K.prefix}/${now.toISOString().replace(/[:.]/g, '-')}`
  const put = (key: string, v: unknown) =>
    uploadStorageObjectPrivate({ objectKey: `${prefix}/${key}`, body: Buffer.from(JSON.stringify(v), 'utf8'), contentType: 'application/json; charset=utf-8' })
  try {
    const products = await loadCostProducts(prisma)
    const report = await fillLocalCosts(prisma, products, geminiGroundedGenerate, {
      concurrency: 2,
      forceLedger: freshRequest,
      backup: (id, data) => put(`backup/${id}.json`, data),
      afterWrite: (id) => rebuildProductPublicDetailPayload(id),
      onProgress: (r) => put('report.json', { ...r, finished: false }),
    })
    await put('report.json', { ...report, finished: true })
    return { ran: true, report, prefix }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: K.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
