/**
 * 목록 찾기(Playwright 파이썬) 진단 — 교원 목록 실행이 비었을 때 원인을 보고서에 남기기 위한 값 정리.
 * 남기는 것: 단계 이름·경과 시간(ms)·실패 오류 종류(클래스 이름)·마지막 stderr 한 줄(주소·쿼리·쿠키·헤더·긴 토큰을 지운 것).
 * 값·헤더·쿠키·주소 쿼리는 남기지 않는다.
 */

export type ListingDiagStage = { stage: string; ms: number; at?: string; n?: number; err?: string }
export type ListingDiag = {
  /** 파이썬 시작(요청 보낸 때) ISO */
  startedAt: string
  exitCode: number | null
  /** 오류 표현이 있는 가장 최근 stderr 줄(없으면 마지막 줄), 걸러진 것. 없으면 null */
  stderrTail: string | null
  stages: ListingDiagStage[]
}

const STAGE_RE = /^[a-z][a-z0-9_]{0,39}$/
const ERR_RE = /^[A-Za-z0-9_]{1,40}$/
const MAX_STAGES = 80

const ERROR_LINE_RE = /\b(?:error|exception|traceback|timeout|timed out|fail(?:ed|ure)?|no click|net::|denied|refused)\b/i
/** 오류 줄을 고를 때 되짚어 보는 마지막 줄 수 */
const ERROR_LOOKBACK_LINES = 60

/**
 * stderr 에서 남길 한 줄 고르기 → 주소(쿼리 포함)·쿠키/헤더형 값·긴 토큰을 지우고 200자로 자른다.
 * 마지막 줄이 '슬롯 요약' 같은 정상 로그이면 원인이 안 보이므로, 뒤에서부터 오류·실패 표현이 있는 줄을 먼저 고르고
 * 없을 때만 마지막 비어 있지 않은 줄을 쓴다.
 */
export function sanitizeStderrTail(stderr: string | null | undefined): string | null {
  const lines = String(stderr ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const last = lines[lines.length - 1]
  if (!last) return null
  const recent = lines.slice(-ERROR_LOOKBACK_LINES)
  let pick = last
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    if (ERROR_LINE_RE.test(recent[i]!)) {
      pick = recent[i]!
      break
    }
  }
  let t = pick
  t = t.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)]*/gi, '<url>')
  t = t.replace(/\b(?:cookie|set-cookie|authorization|x-[a-z-]+|token|key|secret|password|session[a-z_]*)\b\s*[:=]\s*[^\s,;]+/gi, '$1=<hidden>')
  t = t.replace(/[?&][A-Za-z0-9_.-]+=[^\s&"']*/g, '?<q>')
  // 숫자가 하나라도 든 24자 이상 덩어리만 토큰으로 본다(로그 머리말 [listing-discover-kyowontour] 같은 글자뿐인 이름은 남긴다)
  t = t.replace(/[A-Za-z0-9+/_=-]{24,}/g, (m) => (/\d/.test(m) ? '<token>' : m))
  t = t.replace(/\s+/g, ' ').trim()
  return t.slice(0, 200)
}

/** 파이썬 stdout JSON 의 diag 배열 → 형식이 맞는 단계만(이름·ms·n·err 만), 시작 시각 + ms 로 절대 시각을 붙인다 */
export function parseListingDiagStages(stdout: string | null | undefined, startedAtMs: number): ListingDiagStage[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(String(stdout ?? '').trim() || '{}')
  } catch {
    return []
  }
  const diag = parsed && typeof parsed === 'object' ? (parsed as { diag?: unknown }).diag : undefined
  if (!Array.isArray(diag)) return []
  const out: ListingDiagStage[] = []
  for (const row of diag.slice(0, MAX_STAGES)) {
    if (!row || typeof row !== 'object') continue
    const r = row as { s?: unknown; ms?: unknown; n?: unknown; err?: unknown }
    if (typeof r.s !== 'string' || !STAGE_RE.test(r.s) || typeof r.ms !== 'number' || !Number.isFinite(r.ms) || r.ms < 0) continue
    const ms = Math.round(r.ms)
    const st: ListingDiagStage = { stage: r.s, ms, at: new Date(startedAtMs + ms).toISOString() }
    if (typeof r.n === 'number' && Number.isFinite(r.n)) st.n = Math.round(r.n)
    if (typeof r.err === 'string' && ERR_RE.test(r.err)) st.err = r.err
    out.push(st)
  }
  return out
}

export function buildListingDiag(input: { stdout: string; stderr: string; exitCode: number | null; startedAtMs: number }): ListingDiag {
  return {
    startedAt: new Date(input.startedAtMs).toISOString(),
    exitCode: input.exitCode,
    stderrTail: sanitizeStderrTail(input.stderr),
    stages: parseListingDiagStages(input.stdout, input.startedAtMs),
  }
}
