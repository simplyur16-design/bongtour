/**
 * 02:00 정기 창 — 교원 핵심 포인트 원문 수집(저장 원문이 없는 교원 상품만). fix-all-1212 사장님 지시(봉실장 전달).
 * 규칙(코드로 보장, 테스트 lib/kyowontour-keypoints-0200.test.ts):
 *  - 대상: 교원 해외 상품 중 핵심 포인트 칸이 비고 NCloud 저장 원문(kyowontour/<code>/*.json)이 없는 것만.
 *  - 상품당 상세 1번: 상세 화면 1번(hidden 필드 tourId·masterCode 읽기) + 탭1(goodsEvtTab_1) 1번. 재시도 0.
 *    교원 탭 API 는 hidden 필드가 있어야 불릴 수 있고 hidden 필드는 상세 화면에만 있어 요청은 상품당 2번이다. 두 번 모두 예산에서 뺀다.
 *  - 예산: 기존 교원 하룻밤 몫(REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER=15) 중 오늘 밤 등록대기 수집이 쓰고 남은 만큼만.
 *    15/105 상한에 더하지 않는다(남은 몫 안에서만 쓴다).
 *  - 동시 1, 요청 사이 최소 5초(간격을 줄이는 옵션 없음). 403/429/타임아웃/네트워크 오류 → 바로 멈춤.
 *  - 받은 탭1 원문은 NCloud 비공개 kyowontour/<code>/<ts>.json 에만 저장(DB 쓰기 0). 칸 채우기는 공통 경로(fix-all-1212·supplier7 채우기 작업)가 한다.
 * REGRESSION-FREEZE[kyowontour-keypoints-0200-1212]: manifest
 */

export const KYOWON_KEYPOINTS_0200_MIN_GAP_MS = 5_000
export const KYOWON_KEYPOINTS_0200_REQUESTS_PER_PRODUCT = 2

export type KyowonKpCandidate = { code: string; originUrl: string }
export type KyowonHidden = { tourCode: string; menuCode: string; tourId: string; masterCode: string; masterId: string }

export type KyowonKp0200Deps = {
  /** 기존 교원 하룻밤 몫에서 오늘 밤 남은 요청 수(0 이면 아무것도 안 함) */
  remainingBudget: () => Promise<number>
  listCandidates: () => Promise<KyowonKpCandidate[]>
  fetchDetailHtml: (url: string) => Promise<{ status: number; html: string }>
  extractHidden: (html: string) => KyowonHidden | null
  fetchTab1: (hidden: KyowonHidden, referer: string) => Promise<{ status: number; detail: unknown }>
  putRaw: (code: string, json: unknown) => Promise<void>
  sleep: (ms: number) => Promise<void>
  now: () => number
}

export type KyowonKp0200Result = {
  budget: number
  candidates: number
  requests: number
  saved: string[]
  skipped: Array<{ code: string; why: string }>
  stop: { code: string; reason: string } | null
}

export async function runKyowonKeyPoints0200(deps: KyowonKp0200Deps): Promise<KyowonKp0200Result> {
  const budget = Math.max(0, Math.floor(await deps.remainingBudget()))
  const out: KyowonKp0200Result = { budget, candidates: 0, requests: 0, saved: [], skipped: [], stop: null }
  if (budget < KYOWON_KEYPOINTS_0200_REQUESTS_PER_PRODUCT) return out
  const cands = await deps.listCandidates()
  out.candidates = cands.length
  let last = 0
  const gap = async () => {
    if (last > 0) {
      const wait = KYOWON_KEYPOINTS_0200_MIN_GAP_MS - (deps.now() - last)
      if (wait > 0) await deps.sleep(wait)
    }
    last = deps.now()
    out.requests += 1
  }
  const blocked = (s: number) => s === 403 || s === 429
  for (const c of cands) {
    if (out.requests + KYOWON_KEYPOINTS_0200_REQUESTS_PER_PRODUCT > budget) break
    let html: { status: number; html: string }
    try {
      await gap()
      html = await deps.fetchDetailHtml(c.originUrl)
    } catch (e) {
      out.stop = { code: c.code, reason: 'detail_error:' + (e instanceof Error ? e.message : String(e)).slice(0, 80) }
      break
    }
    if (blocked(html.status)) { out.stop = { code: c.code, reason: 'detail_' + html.status }; break }
    if (html.status !== 200) { out.skipped.push({ code: c.code, why: 'detail_' + html.status }); continue }
    const hidden = deps.extractHidden(html.html)
    if (!hidden) { out.skipped.push({ code: c.code, why: 'no_hidden' }); continue }
    let tab: { status: number; detail: unknown }
    try {
      await gap()
      tab = await deps.fetchTab1(hidden, c.originUrl)
    } catch (e) {
      out.stop = { code: c.code, reason: 'tab1_error:' + (e instanceof Error ? e.message : String(e)).slice(0, 80) }
      break
    }
    if (blocked(tab.status)) { out.stop = { code: c.code, reason: 'tab1_' + tab.status }; break }
    if (tab.status !== 200 || tab.detail == null) { out.skipped.push({ code: c.code, why: 'tab1_' + tab.status }); continue }
    await deps.putRaw(c.code, { tourCode: c.code, slot: 'k7-kp-0200', hidden, tabs: { core: tab.detail, schedule: null, reservation: null, optShop: null } })
    out.saved.push(c.code)
  }
  return out
}

/** 운영 연결 — 02:00 창 안(lib/price-window-0200-extras.ts 'kyowontour-keypoints')에서만 부른다. */
export async function runKyowonKeyPoints0200Live(prisma: import('@prisma/client').PrismaClient): Promise<KyowonKp0200Result> {
  const { REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER } = await import('@/lib/register-pre-photo-ingest-geo-slots')
  const { countRegisterPrePhotoIngestCreatedTonight } = await import('@/lib/register-pre-photo-ingest-night-progress')
  const { registerPrePhotoIngestNightWindowId } = await import('@/lib/register-pre-photo-ingest-night-window')
  const tab = await import('@/lib/kyowontour-tour-event-tab-data')
  const os = await import('@/lib/object-storage')
  return runKyowonKeyPoints0200({
    async remainingBudget() {
      const windowId = registerPrePhotoIngestNightWindowId(new Date())
      if (!windowId) return 0
      const created = await countRegisterPrePhotoIngestCreatedTonight(windowId)
      return Math.max(0, REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER - (created['kyowontour'] ?? 0))
    },
    async listCandidates() {
      const rows = await prisma.product.findMany({
        where: {
          originSource: 'kyowontour',
          travelScope: 'overseas',
          registrationStatus: { in: ['registered', 'pending', 'pre_photo_blocked'] },
          AND: [{ OR: [{ highlightPointsRaw: null }, { highlightPointsRaw: '' }] }, { OR: [{ highlightPoints: null }, { highlightPoints: '' }] }],
        },
        select: { originCode: true, originUrl: true },
        orderBy: { updatedAt: 'desc' },
      })
      const { objects } = await os.listStorageObjectKeysRecursive({ prefix: 'kyowontour/' })
      const have = new Set(objects.map((o) => o.objectKey.split('/')[1]).filter(Boolean))
      return rows
        .filter((r) => r.originCode && r.originUrl && /^https:\/\/www\.kyowontour\.com\//.test(r.originUrl) && !have.has(r.originCode))
        .map((r) => ({ code: r.originCode!, originUrl: r.originUrl! }))
    },
    async fetchDetailHtml(url) {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' }, signal: AbortSignal.timeout(25_000) })
      return { status: res.status, html: res.status === 200 ? await res.text() : '' }
    },
    extractHidden: (html) => tab.extractKyowontourHiddenFieldsFromDetailHtml(html),
    async fetchTab1(hidden, referer) {
      const { status, data } = await tab.fetchKyowontourTourEventTabData(hidden, [tab.KYOWONTOUR_TAB_CORE_ID], { refererUrl: referer })
      return { status, detail: tab.extractTabDetailFromTabData(data, tab.KYOWONTOUR_TAB_CORE_ID) }
    },
    async putRaw(code, json) {
      const ts = new Date().toISOString().replace(/[:.]/g, '-')
      await os.uploadStorageObjectPrivate({ objectKey: 'kyowontour/' + code + '/' + ts + '.json', body: Buffer.from(JSON.stringify(json), 'utf8'), contentType: 'application/json' })
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
  })
}
