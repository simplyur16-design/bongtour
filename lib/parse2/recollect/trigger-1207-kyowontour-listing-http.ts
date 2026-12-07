/**
 * 교원이지 목록 HTTP 확인(봉실장 12/7 09:56 승인 1회) — 요청 행 `parse2-recollect-1207-kyowontour-listing-http:request` 가 생기면 5분 안에(워커 크론) 한 번 시작한다.
 * 실행 행 `…:run` 선점은 평생 1번. 이 실행이 쓰는 DB 는 `…:run` 행(시작·끝 표시)뿐. 상품·출발·가격 칸 쓰기 0.
 * 하는 일: 브라우저 없이 HTTP GET 으로 목록 화면(기존 목록 찾기 scripts/listing_discover_kyowontour/main.py:39 HOME — 거기서 메가메뉴로 나라 목록에 들어간다) HTML 을 딱 1번 받고,
 *  원문(사진 주소 지움)을 NCloud 비공개에 저장한 뒤, 안에 든 스크립트·설정에서 나라 목록 JSON 주소 후보를 찾아 결과 파일에 적는다.
 * 스크립트 JS 파일·사진·다른 화면은 받지 않는다(주소만 기록). 가드: 요청 상한 1, 고정 UA, 재시도 없음, 403/429/5xx/빈 응답/연결 실패 즉시 정지.
 */
import type { PrismaClient } from '@prisma/client'
import { RecollectHardStopError, createRecollectGuard, describeRecollectFetchError, type RecollectStopDetail, type RecollectStopInfo } from '@/lib/parse2/recollect/guard'
import { isRecollect1206OwnerContext, markRecollect1206Active, runAsRecollect1206Owner, waitRecollect1206End } from '@/lib/parse2/recollect/active-1206'
import { stripKyowonImages } from '@/lib/parse2/recollect/run-1207-kyowontour-content'
import { extractKyowontourListingTourCodes } from '@/lib/register-listing-discover-kyowontour'

export const RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_ID = 'parse2-recollect-1207-kyowontour-listing-http'

export const RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP = {
  runId: RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_ID,
  requestKey: `${RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_ID}:request`,
  runKey: `${RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_ID}:run`,
  reportKey: `${RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_ID}/report.json`,
  rawKey: `${RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_ID}/listing-home.json`,
  /** 기존 목록 찾기 시작 화면(scripts/listing_discover_kyowontour/main.py:39 HOME, lib/register-listing-discover-kyowontour.ts buildKyowontourListUrl) */
  url: 'https://www.kyowontour.com/',
}

/** 승인은 HTML 1번뿐 — 두 번째 요청은 가드가 http_cap 으로 막는다 */
export const KYOWONTOUR_LISTING_HTTP_CAP = 1
export const KYOWONTOUR_LISTING_HTTP_GAP = { kyowontour: { minMs: 5_000, maxMs: 8_000 } } as const
const FETCH_TIMEOUT_MS = 25_000

export type KyowonEndpointCandidate = { url: string; from: 'inline_script' | 'attribute'; context: string }
export type KyowonListingProbe = {
  htmlLength: number
  /** 받지 않은 외부 스크립트 주소(다음 승인 때 볼 후보) */
  scriptSrcs: string[]
  inlineScriptCount: number
  /** 인라인 스크립트·data 속성 안의 요청 주소처럼 보이는 문자열(목록·나라·상품 관련 단어가 있는 것 먼저) */
  endpointCandidates: KyowonEndpointCandidate[]
  /** 메뉴·목록 링크(글자·주소) — 나라 목록 화면 주소 후보 */
  menuLinks: { text: string; href: string }[]
  /** 이 HTML 에 이미 상품 코드가 있는지 */
  tourCodeCount: number
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
const RELEVANT_RE = /goods|list|search|nation|country|area|city|menu|category|ctg|evt|tour|pkg|product|ajax|api/i
const IMG_EXT_RE = /\.(?:jpe?g|png|gif|webp|bmp|svg|ico|css|woff2?|ttf)(?:\?|$)/i

function absolutize(raw: string, base: string): string | null {
  const t = decode(raw.trim())
  if (!t || t.startsWith('#') || /^(?:javascript|mailto|tel|data):/i.test(t)) return null
  try {
    return new URL(t, base).toString()
  } catch {
    return null
  }
}

/** 요청 주소처럼 보이는 문자열: '/a/b', '/a/b.do', 'https://…kyowontour…/…' (확장자가 사진·글꼴·css 인 것 제외) */
const URLISH_RE = /["'`]((?:https?:)?\/\/[^"'`\s]*kyowontour[^"'`\s]*|\/[A-Za-z][A-Za-z0-9_\-]*(?:\/[A-Za-z0-9_\-.]+)+(?:\?[^"'`\s]*)?|\/[A-Za-z][A-Za-z0-9_\-]*\.(?:do|json|action|ajax)(?:\?[^"'`\s]*)?)["'`]/g

export function probeKyowontourListingHtml(html: string, baseUrl: string): KyowonListingProbe {
  const scriptSrcs: string[] = []
  const srcRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi
  let m: RegExpExecArray | null
  while ((m = srcRe.exec(html))) {
    const u = absolutize(m[1]!, baseUrl)
    if (u && !scriptSrcs.includes(u)) scriptSrcs.push(u)
  }
  const inline: string[] = []
  const inRe = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi
  while ((m = inRe.exec(html))) if (m[1]!.trim()) inline.push(m[1]!)
  const cands = new Map<string, KyowonEndpointCandidate>()
  const scan = (text: string, from: KyowonEndpointCandidate['from']) => {
    URLISH_RE.lastIndex = 0
    let k: RegExpExecArray | null
    while ((k = URLISH_RE.exec(text))) {
      const u = absolutize(k[1]!, baseUrl)
      if (!u || IMG_EXT_RE.test(u) || cands.has(u)) continue
      cands.set(u, { url: u, from, context: squash(text.slice(Math.max(0, k.index - 60), k.index + k[0].length + 60)).slice(0, 200) })
    }
  }
  for (const s of inline) scan(s, 'inline_script')
  const attrRe = /\bdata-[a-z0-9_-]*(?:url|api|href|action|src)[a-z0-9_-]*\s*=\s*("[^"]*"|'[^']*')/gi
  while ((m = attrRe.exec(html))) scan(m[1]!, 'attribute')
  const endpointCandidates = [...cands.values()].sort((a, b) => Number(RELEVANT_RE.test(b.url)) - Number(RELEVANT_RE.test(a.url))).slice(0, 300)
  const menuLinks: { text: string; href: string }[] = []
  const seenHref = new Set<string>()
  const aRe = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  while ((m = aRe.exec(html))) {
    const u = absolutize(m[1]!, baseUrl)
    if (!u || IMG_EXT_RE.test(u) || seenHref.has(u)) continue
    if (!/kyowontour/i.test(new URL(u).hostname)) continue
    seenHref.add(u)
    const text = squash(decode(m[2]!.replace(/<[^>]+>/g, ' '))).slice(0, 60)
    menuLinks.push({ text, href: u })
    if (menuLinks.length >= 400) break
  }
  return {
    htmlLength: html.length,
    scriptSrcs: scriptSrcs.slice(0, 200),
    inlineScriptCount: inline.length,
    endpointCandidates,
    menuLinks,
    tourCodeCount: extractKyowontourListingTourCodes(html).length,
  }
}

export type KyowonListingHttpStop = { reason: string; url: string; detail?: RecollectStopDetail; info?: RecollectStopInfo }
export type KyowonListingHttpReport = {
  runId: string
  startedAt: string
  finishedAt: string
  url: string
  status: number | null
  httpCalls: number
  dbProductWrites: 0
  supplierImageFetches: 0
  rawKey: string | null
  imageUrlsStripped: number
  stop: KyowonListingHttpStop | null
  probe: KyowonListingProbe | null
}

export type KyowonListingHttpOps = {
  now: () => Date
  putPrivateJson(objectKey: string, value: unknown): Promise<void>
  httpCalls: () => number
}

/** HTML 1번 받고 저장·분석. 전역 fetch 가 가드로 바뀐 동안 부른다. */
export async function runKyowonListingHttp(ops: KyowonListingHttpOps, run = RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP): Promise<KyowonListingHttpReport> {
  const startedAt = ops.now().toISOString()
  const base = { runId: run.runId, startedAt, url: run.url, dbProductWrites: 0 as const, supplierImageFetches: 0 as const }
  const done = async (r: Omit<KyowonListingHttpReport, keyof typeof base | 'finishedAt' | 'httpCalls'>): Promise<KyowonListingHttpReport> => {
    const report: KyowonListingHttpReport = { ...base, ...r, finishedAt: ops.now().toISOString(), httpCalls: ops.httpCalls() }
    await ops.putPrivateJson(run.reportKey, report)
    return report
  }
  let res: Response
  try {
    res = await fetch(run.url, { headers: { Accept: 'text/html,application/xhtml+xml' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  } catch (e) {
    const stop: KyowonListingHttpStop =
      e instanceof RecollectHardStopError
        ? { reason: e.reason, url: run.url, ...(e.detail ? { detail: e.detail } : {}), ...(e.info ? { info: e.info } : {}) }
        : { reason: 'network_error', url: run.url, detail: describeRecollectFetchError(e) }
    return done({ status: null, rawKey: null, imageUrlsStripped: 0, stop, probe: null })
  }
  if (!res.ok) return done({ status: res.status, rawKey: null, imageUrlsStripped: 0, stop: { reason: `http_${res.status}`, url: run.url }, probe: null })
  const html = await res.text()
  const stripped = stripKyowonImages({ url: run.url, status: res.status, html })
  const cleanHtml = String((stripped.raw as { html: string }).html)
  await ops.putPrivateJson(run.rawKey, { url: run.url, status: res.status, at: ops.now().toISOString(), html: cleanHtml })
  return done({ status: res.status, rawKey: run.rawKey, imageUrlsStripped: stripped.count, stop: null, probe: probeKyowontourListingHtml(cleanHtml, run.url) })
}

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>
export type KyowonListingHttpTickResult = { ran: false; why: 'not_requested' | 'already_claimed' } | { ran: true; report: KyowonListingHttpReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1207KyowontourListingHttp(
  db: StateClient,
  makeOps: (httpCalls: () => number) => KyowonListingHttpOps,
  deps?: { fetchImpl?: typeof fetch; swapGlobalFetch?: boolean; sleep?: (ms: number) => Promise<void>; random?: () => number },
  run = RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP,
): Promise<KyowonListingHttpTickResult> {
  const req = await db.scraperSupplierState.findUnique({ where: { supplierKey: run.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  if (await db.scraperSupplierState.findUnique({ where: { supplierKey: run.runKey } })) return { ran: false, why: 'already_claimed' }
  try {
    await db.scraperSupplierState.create({ data: { supplierKey: run.runKey, lastStartedAt: new Date() } })
  } catch (e) {
    if (isUniqueViolation(e)) return { ran: false, why: 'already_claimed' }
    throw e
  }
  const original = deps?.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const guard = createRecollectGuard({
    fetchImpl: original,
    isOwner: isRecollect1206OwnerContext,
    waitNonOwner: waitRecollect1206End,
    stopScope: 'supplier',
    httpCap: KYOWONTOUR_LISTING_HTTP_CAP,
    gapBySupplier: KYOWONTOUR_LISTING_HTTP_GAP,
    ...(deps?.sleep ? { sleep: deps.sleep } : {}),
    ...(deps?.random ? { random: deps.random } : {}),
  })
  const endActive = markRecollect1206Active()
  const swap = deps?.swapGlobalFetch !== false
  const prevGlobal = globalThis.fetch
  if (swap) globalThis.fetch = guard.fetch
  try {
    const report = await runAsRecollect1206Owner(() => runKyowonListingHttp(makeOps(() => guard.callCount()), run))
    return { ran: true, report }
  } finally {
    if (swap) globalThis.fetch = prevGlobal
    endActive()
    await db.scraperSupplierState.update({ where: { supplierKey: run.runKey }, data: { lastFinishedAt: new Date() } })
  }
}

/** 실제 연결: 저장은 NCloud 비공개(사진 아님, JSON 원문만) */
export function createLiveKyowonListingHttpOps(httpCalls: () => number): KyowonListingHttpOps {
  return {
    now: () => new Date(),
    async putPrivateJson(objectKey, value) {
      const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
      await uploadStorageObjectPrivate({ objectKey, body: Buffer.from(JSON.stringify(value), 'utf8'), contentType: 'application/json; charset=utf-8' })
    },
    httpCalls,
  }
}
