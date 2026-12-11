/**
 * 표기 의무 없는 사진만 (Openverse 공개 API, 키 없음).
 * 허용 라이선스: cc0·pdm(퍼블릭 도메인 마크)만. CC BY 등 표기 필요 라이선스는 요청에서부터 빼고, 응답에서도 다시 거른다.
 * 간격·지터는 호출부(photo-autofill-acquire)가 둔다. 키·응답 본문은 기록하지 않는다.
 * REGRESSION-FREEZE[photo-openverse-cc0-1127]: Openverse 는 cc0·pdm 만 후보 — manifest
 * REGRESSION-FREEZE[r03-25-26-source-1128]: 사장님 2026-11-28 20:13 R03-25 — Wikimedia/Wikipedia 는 요청에서 빼고(공식 파라미터 excluded_source)
 * 응답 source·provider·url 이 wikimedia·wikipedia·upload.wikimedia.org 이면 다시 거른다. Wikimedia 검색 fallback 없음 — manifest
 */
import type { AutofillCandidate } from '@/lib/photo-autofill-gate'
import { COMMONS_USER_AGENT } from '@/lib/photo-autofill-cc0'
import { isWikimediaOrWikipediaOrigin } from '@/lib/photo-autofill-blocked-origin'
import { queryHasHangul } from '@/lib/photo-query-language-1205'
import { sharedPhotoApiGate, stripSecretParams, type PhotoApiGate } from '@/lib/photo-api-gate'

export const OPENVERSE_API = 'https://api.openverse.org/v1/images/'
/** 공식 OpenAPI(GET /v1/images/, https://api.openverse.org/v1/) excluded_source:
 * "A comma separated list of data sources to exclude from the search.
 * Valid values are `source_name`s from the stats endpoint: https://api.openverse.org/v1/images/stats/."
 * 2026-11-28 확인: stats 에 source_name `wikimedia` 있음. source 와 excluded_source 는 함께 쓸 수 없음.
 */
export const OPENVERSE_EXCLUDED_SOURCE = 'wikimedia'
const ALLOWED = new Set(['cc0', 'pdm'])

type OvTag = { name?: string }
type OvRow = {
  id?: string
  title?: string | null
  url?: string | null
  creator?: string | null
  license?: string | null
  foreign_landing_url?: string | null
  width?: number | null
  height?: number | null
  tags?: OvTag[] | null
  source?: string | null
  provider?: string | null
}

export function openverseRowsToCandidates(data: unknown): AutofillCandidate[] {
  const rows = (data as { results?: OvRow[] })?.results
  if (!Array.isArray(rows)) return []
  const out: AutofillCandidate[] = []
  for (const r of rows) {
    const license = String(r?.license ?? '').trim().toLowerCase()
    if (!ALLOWED.has(license)) continue
    const url = String(r?.url ?? '').trim()
    if (!/^https:\/\//i.test(url)) continue
    // R03-25: 요청 excluded_source=wikimedia 외에 응답도 재필터(공식 필드 source·provider, 주소)
    if (isWikimediaOrWikipediaOrigin(r?.source, r?.provider, url, r?.foreign_landing_url)) continue
    const width = Math.floor(Number(r?.width) || 0)
    const height = Math.floor(Number(r?.height) || 0)
    if (width <= 0) continue
    const tags = (r?.tags ?? []).map((t) => String(t?.name ?? '').trim()).filter(Boolean).slice(0, 20)
    const title = String(r?.title ?? '').trim()
    const id = String(r?.id ?? url)
    out.push({
      id: `ov-${id}`.slice(0, 80),
      source: 'CC0',
      url,
      width,
      height,
      photographer: String(r?.creator ?? '').trim() || 'Openverse',
      originalLink: String(r?.foreign_landing_url ?? '').trim() || `https://openverse.org/image/${id}`,
      altText: title,
      title,
      description: license === 'pdm' ? 'Public Domain Mark' : 'CC0',
      tags,
    })
  }
  return out
}

/**
 * REGRESSION-FREEZE[free-src-1128]: Openverse 호출 관문 — 토큰(OPENVERSE_CLIENT_ID/SECRET)이 있으면 Bearer, 없으면 익명.
 * 익명 한도(응답 헤더 실측 11/28): anon_burst 100/min, anon_sustained 1000/day. 헤더 x-ratelimit-available-* 가 0 이하이면
 * burst 는 1분, sustained 는 1시간 부르지 않는다. 429 면 1시간. 멈춘 동안은 [](다음 출처로 넘어가지 않고 빈 결과). 호출마다 한 줄(키·토큰 없음) — manifest
 */
export const OPENVERSE_CLIENT_ID_ENV = 'OPENVERSE_CLIENT_ID'
export const OPENVERSE_CLIENT_SECRET_ENV = 'OPENVERSE_CLIENT_SECRET'
const OV_TOKEN_URL = 'https://api.openverse.org/v1/auth_tokens/token/'
type OvState = { stoppedUntil: number; token?: { value: string; exp: number } }
const og = globalThis as unknown as { __btOpenverse?: OvState }
function ovState(): OvState {
  return (og.__btOpenverse ??= { stoppedUntil: 0 })
}
export function isOpenverseStopped(now: number = Date.now()): boolean {
  return now < ovState().stoppedUntil
}
/** 테스트용 */
export function __resetOpenverseForTest(): void {
  og.__btOpenverse = { stoppedUntil: 0 }
}
export function openverseStopMsFromHeaders(get: (name: string) => string | null | undefined, status: number): number {
  let ms = status === 429 ? 60 * 60 * 1000 : 0
  for (const [name, wait] of [
    ['x-ratelimit-available-anon_burst', 60 * 1000],
    ['x-ratelimit-available-anon_sustained', 60 * 60 * 1000],
    ['x-ratelimit-available-enhanced_burst', 60 * 1000],
    ['x-ratelimit-available-enhanced_sustained', 60 * 60 * 1000],
  ] as const) {
    const v = Number(get(name) ?? NaN)
    if (Number.isFinite(v) && v <= 0) ms = Math.max(ms, wait)
  }
  return ms
}

async function openverseBearer(env: Record<string, string | undefined>, fetchImpl: typeof fetch, now: number, gate: PhotoApiGate): Promise<string | null> {
  const id = (env[OPENVERSE_CLIENT_ID_ENV] ?? '').trim()
  const secret = (env[OPENVERSE_CLIENT_SECRET_ENV] ?? '').trim()
  if (!id || !secret) return null
  const st = ovState()
  if (st.token && st.token.exp - 60_000 > now) return st.token.value
  try {
    // 토큰 발급도 공통 관문(같은 Openverse 상한·간격)을 지난다. 응답(토큰)은 보관하지 않는다(cacheKey 없음).
    const res = await gate.fetchJson('openverse', {
      url: OV_TOKEN_URL,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': COMMONS_USER_AGENT },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
      },
      cacheKey: null,
      transport: fetchImpl,
    })
    if (!res.ok) return null
    const j = res.body as { access_token?: string; expires_in?: number }
    if (!j.access_token) return null
    st.token = { value: j.access_token, exp: now + Math.max(60, Number(j.expires_in) || 3600) * 1000 }
    return st.token.value
  } catch {
    return null
  }
}

export async function searchOpenverseCc0(
  query: string,
  perPage: number,
  fetchImpl: typeof fetch = fetch,
  deps: { env?: Record<string, string | undefined>; now?: () => number; gate?: PhotoApiGate } = {},
): Promise<AutofillCandidate[]> {
  const q = query.trim()
  if (!q) return []
  // REGRESSION-FREEZE[photo-query-en-native-1205]: 한글 검색어는 보내지 않는다 — manifest
  if (queryHasHangul(q)) return []
  const now = deps.now ?? Date.now
  if (isOpenverseStopped(now())) return []
  const gate = deps.gate ?? sharedPhotoApiGate()
  if (gate.blockedReason('openverse')) return []
  const u = new URL(OPENVERSE_API)
  u.searchParams.set('q', q)
  u.searchParams.set('license', 'cc0,pdm')
  u.searchParams.set('excluded_source', OPENVERSE_EXCLUDED_SOURCE)
  u.searchParams.set('page_size', String(Math.max(1, Math.min(20, perPage))))
  u.searchParams.set('mature', 'false')
  // REGRESSION-FREEZE[photo-api-gate-1211]: 검색은 보관 결과 먼저, 없을 때만 공통 관문으로(worker 만·동시 1·5초·상한·재시도 0) — manifest
  const cacheKey = stripSecretParams(u.toString())
  const bearer = gate.blockedReason('openverse') ? null : await openverseBearer(deps.env ?? process.env, fetchImpl, now(), gate)
  const res = await gate.fetchJson('openverse', {
    url: u.toString(),
    init: { headers: { 'User-Agent': COMMONS_USER_AGENT, Accept: 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) } },
    cacheKey,
    label: q,
    transport: fetchImpl,
  })
  // 관문이 거절(상한·멈춤·web)하면 다음 출처로 넘어가도록 빈 결과
  if (!res.ok && res.reason !== 'http' && res.status == null) return []
  const get = (n: string) => res.headers?.get?.(n) ?? null
  const status = res.status ?? 0
  const stopMs = openverseStopMsFromHeaders(get, status)
  if (stopMs > 0) ovState().stoppedUntil = Math.max(ovState().stoppedUntil, now() + stopMs)
  console.log(
    JSON.stringify({
      kind: 'openverse-call',
      status,
      cached: res.ok ? res.cached : false,
      auth: bearer ? 'token' : 'anon',
      burstLeft: get('x-ratelimit-available-anon_burst') ?? get('x-ratelimit-available-enhanced_burst'),
      dayLeft: get('x-ratelimit-available-anon_sustained') ?? get('x-ratelimit-available-enhanced_sustained'),
    }),
  )
  if (!res.ok) throw new Error(`openverse_http_${status}`)
  return openverseRowsToCandidates(res.body)
}

/** Openverse(cc0·pdm, wikimedia 제외)만. R03-25: Wikimedia Commons 검색·fallback 없음. 오류는 throw → 호출부는 그 출처를 _error 로 남긴다(재시도 0, 12/11). */
export async function searchNoAttributionCc0(
  query: string,
  perPage: number,
  fetchImpl: typeof fetch = fetch,
  deps: { gate?: PhotoApiGate } = {},
): Promise<AutofillCandidate[]> {
  return searchOpenverseCc0(query, perPage, fetchImpl, deps)
}
