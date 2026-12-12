/**
 * 목록 카드 사진 채우기 ②~④ 외부 무료 사진(Pixabay → Openverse → Wikimedia) — 사장님 12/7 사진 순서, 봉실장 12/12 23:55·12/13 00:40.
 * 대상: 목록 화면과 같은 코드로 만든 카드 중 대표사진이 없는 카드의 도시(저장 사진 ①로도 못 채운 것)만.
 * - 검색은 공통 관문(lib/photo-api-gate.ts: API 마다 동시 1·최소 5초·보관 결과 먼저·403/429/시간초과 즉시 멈춤·재시도 0)을 지나는 기존 검색 함수만 쓴다.
 * - 사진 받기도 호스트마다 동시 1·최소 5초(DOWNLOAD_MIN_INTERVAL_MS, 줄이는 옵션 없음)·받은 것 먼저·403/429/시간초과면 그 호스트 즉시 멈춤·재시도 0.
 * - 표기 의무 없는 라이선스만(Pixabay Content License · CC0 · Public Domain). Pexels 는 2026-12-21 전까지 쓰지 않는다(이 작업에는 Pexels 경로 없음). 공급사 사진 0.
 * - 사진 원본 제목·꼬리표가 카드 도시(또는 그 도시 명소)를 말해야(sourceTitleVerdict, 목록 검사와 같은 기준), 같은 사진(내용 지문) 아님, 누가 봐도 흐린 사진 아님.
 * - 사진 라이브러리(PhotoPool)에 쓰기 전 그 도시의 기존 PhotoPool 행을 NCloud 비공개 백업. 상품 DB 쓰기 0.
 * - 내용(눈) 확인은 결과 표(새 사진 주소 전부)를 보고 사람이 한다 — 맞지 않는 사진은 내용 불일치 목록에 넣으면 목록에서 빠진다.
 * 서버 실행은 요청 행 'list-cover-external-fill-1213:request' 이 있을 때만(lib/list-cover-external-fill-1213-tick.ts). 배포만으로는 돌지 않는다.
 */
import { CARD_CITY_EN, isAiMarkerText, isAiPhotoUrl, sameImageHash, sourceTitleVerdict, sourceTitleWords } from '@/lib/overseas-list-card-checks'

export const LIST_COVER_EXTERNAL_FILL_1213 = { requestKey: 'list-cover-external-fill-1213:request', runKey: 'list-cover-external-fill-1213:run', prefix: 'list-cover-external-fill-1213' }
/** 사진 받기 호스트별 최소 간격 — 고정값 */
export const DOWNLOAD_MIN_INTERVAL_MS = 5000
export const DOWNLOAD_TIMEOUT_MS = 20_000
/** 라플라시안 표준편차가 이보다 작으면 누가 봐도 흐린 사진(화질 검사 하나) */
export const BLUR_MIN_LAPLACIAN_STDEV = 4
/** 제공처마다 받아 볼 후보 수 상한(요청을 쌓지 않는다) */
export const MAX_DOWNLOADS_PER_PROVIDER = 3
export const PROVIDERS = ['Pixabay', 'Openverse', 'Wikimedia'] as const
export type ExtProvider = (typeof PROVIDERS)[number]

export type ExtCandidate = { provider: ExtProvider; id: string; url: string; pageUrl: string | null; title: string; license: string; /** 제공처가 단 꼬리표(Pixabay tags · Openverse tags) */ tags?: readonly string[]; /** 제공처가 준 설명·대체 글 */ description?: string | null }
export type Analyzed = { hash: string; blurScore: number; webp: Buffer }
export type ExtFillDeps = {
  emptyCities(): Promise<{ city: string; cards: string[] }[]>
  search(provider: ExtProvider, query: string): Promise<ExtCandidate[]>
  download(url: string): Promise<{ ok: true; bytes: Buffer } | { ok: false; why: string }>
  analyze(bytes: Buffer): Promise<Analyzed | null>
  knownHashes(): Promise<string[]>
  backupPool(city: string): Promise<void>
  savePhoto(input: { city: string; cityEn: string; c: ExtCandidate; a: Analyzed }): Promise<{ filePath: string }>
}
export type ExtFillRow = { city: string; cards: string[]; result: 'filled' | 'empty'; provider: ExtProvider | null; filePath: string | null; sourceUrl: string | null; title: string | null; reasons: string[] }

const NO_ATTRIBUTION = /^(pixabay content license|cc0|cc0 1\.0|public domain|public domain mark|pdm)$/i

/** 표기 의무 없는 라이선스만 · Pexels·Unsplash 출처 0 */
export function candidateLicenseOk(c: ExtCandidate): boolean {
  if (/pexels|unsplash/i.test(c.url + ' ' + (c.pageUrl ?? ''))) return false
  return NO_ATTRIBUTION.test(c.license.trim())
}

/** AI 생성 사진(사장님 기준: AI·Gemini 사진 금지) — 제목·꼬리표·설명·주소 어디에든 AI 표시가 있으면 제외 */
export function candidateIsAi(c: ExtCandidate): boolean {
  return [c.title, c.description, c.id, ...(c.tags ?? [])].some(isAiMarkerText) || isAiPhotoUrl(c.url) || isAiPhotoUrl(c.pageUrl) || /ai-generated|ai-art|\/ai[-_]/i.test(c.url + ' ' + (c.pageUrl ?? ''))
}

/** 사진 원본 제목(제목 글 + 원본 페이지 주소의 제목 낱말)이 카드 도시를 말하는지 */
export function candidateCityVerdict(c: ExtCandidate, city: string): 'ok' | 'sourceOtherPlace' | 'sourceNoPlace' {
  const text = [c.title, sourceTitleWords(c.pageUrl)].filter(Boolean).join(' ').trim()
  if (!text) return 'sourceNoPlace'
  return sourceTitleVerdict(text, city)
}

export function cityQueryOf(city: string): { cityEn: string; query: string } | null {
  const en = CARD_CITY_EN[city]?.[0]
  if (!en) return null
  const cityEn = en.replace(/\b[a-z]/g, (x) => x.toUpperCase())
  return { cityEn, query: cityEn }
}

export async function runListCoverExternalFill(deps: ExtFillDeps): Promise<{ rows: ExtFillRow[]; filled: Record<ExtProvider, number>; empty: number }> {
  const known = await deps.knownHashes()
  const rows: ExtFillRow[] = []
  const filled: Record<ExtProvider, number> = { Pixabay: 0, Openverse: 0, Wikimedia: 0 }
  const backedUp = new Set<string>()
  for (const { city, cards } of await deps.emptyCities()) {
    const row: ExtFillRow = { city, cards, result: 'empty', provider: null, filePath: null, sourceUrl: null, title: null, reasons: [] }
    rows.push(row)
    const q = cityQueryOf(city)
    if (!q) { row.reasons.push('영어 도시 이름 없음'); continue }
    providers: for (const provider of PROVIDERS) {
      const cands = await deps.search(provider, q.query)
      if (!cands.length) { row.reasons.push(provider + ' 결과 없음(또는 멈춤)'); continue }
      let tried = 0
      for (const c of cands) {
        if (!candidateLicenseOk(c)) { row.reasons.push(provider + ' 라이선스'); continue }
        if (candidateIsAi(c)) { row.reasons.push(provider + ' AI 생성'); continue }
        const v = candidateCityVerdict(c, city)
        if (v !== 'ok') { row.reasons.push(provider + ' 제목 ' + v); continue }
        if (tried >= MAX_DOWNLOADS_PER_PROVIDER) break
        tried++
        const d = await deps.download(c.url)
        if (!d.ok) { row.reasons.push(provider + ' 받기 ' + d.why); continue }
        const a = await deps.analyze(d.bytes)
        if (!a) { row.reasons.push(provider + ' 읽기 실패'); continue }
        if (a.blurScore < BLUR_MIN_LAPLACIAN_STDEV) { row.reasons.push(provider + ' 흐림'); continue }
        if (known.some((h) => sameImageHash(h, a.hash))) { row.reasons.push(provider + ' 같은 사진'); continue }
        if (!backedUp.has(city)) { await deps.backupPool(city); backedUp.add(city) }
        const s = await deps.savePhoto({ city, cityEn: q.cityEn, c, a })
        known.push(a.hash)
        Object.assign(row, { result: 'filled', provider, filePath: s.filePath, sourceUrl: c.pageUrl ?? c.url, title: c.title })
        filled[provider]++
        break providers
      }
    }
  }
  return { rows, filled, empty: rows.filter((r) => r.result === 'empty').length }
}

/** 사진 받기 — 호스트별 동시 1·최소 5초·받은 것 먼저·403/429/시간초과면 그 호스트 멈춤·재시도 0 */
export function createHostDownloader(deps: { fetchImpl?: typeof fetch; now?: () => number; sleep?: (ms: number) => Promise<void> } = {}) {
  const f = deps.fetchImpl ?? fetch
  const now = deps.now ?? (() => Date.now())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const last = new Map<string, number>()
  const chain = new Map<string, Promise<unknown>>()
  const stopped = new Set<string>()
  const cache = new Map<string, Buffer>()
  async function one(url: string, host: string): Promise<{ ok: true; bytes: Buffer } | { ok: false; why: string }> {
    if (stopped.has(host)) return { ok: false, why: 'host_stopped' }
    const wait = (last.get(host) ?? -Infinity) + DOWNLOAD_MIN_INTERVAL_MS - now()
    if (wait > 0) await sleep(wait)
    last.set(host, now())
    let res: Response
    try {
      res = await f(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
    } catch {
      stopped.add(host)
      return { ok: false, why: 'timeout_or_network' }
    }
    if (res.status === 403 || res.status === 429) { stopped.add(host); return { ok: false, why: 'http_' + res.status } }
    if (!res.ok) return { ok: false, why: 'http_' + res.status }
    const bytes = Buffer.from(await res.arrayBuffer())
    cache.set(url, bytes)
    return { ok: true, bytes }
  }
  return {
    stopped,
    async download(url: string) {
      const hit = cache.get(url)
      if (hit) return { ok: true as const, bytes: hit }
      let host: string
      try { host = new URL(url).host } catch { return { ok: false as const, why: 'bad_url' } }
      if (!/^https:$/.test(new URL(url).protocol)) return { ok: false as const, why: 'bad_url' }
      const p = (chain.get(host) ?? Promise.resolve()).then(() => one(url, host))
      chain.set(host, p.catch(() => undefined))
      return p
    },
  }
}

/** sharp: 가로 최대 1280·대표 200KB 이하 WebP, dHash(목록 중복 검사와 같은 방식), 라플라시안 표준편차(흐림) */
export async function analyzeImageBytes(bytes: Buffer): Promise<Analyzed | null> {
  try {
    const sharp = (await import('sharp')).default
    const px = await sharp(bytes).grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer()
    let hash = ''
    for (let y = 0; y < 8; y++) {
      let nib = 0
      for (let x = 0; x < 8; x++) {
        nib = (nib << 1) | (px[y * 9 + x]! > px[y * 9 + x + 1]! ? 1 : 0)
        if (x === 3 || x === 7) { hash += nib.toString(16); nib = 0 }
      }
    }
    const lap = await sharp(bytes).grayscale().resize({ width: 512, withoutEnlargement: true }).convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], offset: 128 }).stats()
    const blurScore = lap.channels[0]?.stdev ?? 0
    let webp: Buffer | null = null
    for (const quality of [80, 68, 56, 45]) {
      webp = await sharp(bytes).rotate().resize({ width: 1280, withoutEnlargement: true }).webp({ quality }).toBuffer()
      if (webp.length <= 200_000) break
    }
    return webp ? { hash, blurScore, webp } : null
  } catch {
    return null
  }
}

export function renderExtFillMd(r: { rows: ExtFillRow[]; filled: Record<ExtProvider, number>; empty: number }, runAt: string): string {
  const l = ['# 목록 카드 외부 사진 채우기 ' + runAt, '', '채움 Pixabay ' + r.filled.Pixabay + ' · Openverse ' + r.filled.Openverse + ' · Wikimedia ' + r.filled.Wikimedia + ' · 빈 도시 ' + r.empty, '', '| 도시 | 카드 | 결과 | 제공처 | 새 사진 | 원본 | 남은 이유 |', '|---|---|---|---|---|---|---|']
  for (const x of r.rows) l.push('| ' + [x.city, x.cards.join(', '), x.result, x.provider ?? '', x.filePath ?? '', x.sourceUrl ?? '', x.result === 'empty' ? [...new Set(x.reasons)].join(' · ') : ''].join(' | ') + ' |')
  return l.join('\n')
}
