/**
 * 자유관광일 판정 — 옛 lib/hanatour-schedule-image-keyword.ts:166-174 isHanatourScheduleFreeLeisureDay 와 같은 조건.
 * 제목·설명은 '자유일인가' 판정에만 쓴다. 키워드 재료로는 쓰지 않는다.
 *
 * 사장님 12/7 00:57 기준(봉실장 13:09): 사진 키워드는 일정 원문의 일차별 장소에서만 만든다.
 * 옛 코드의 '선택관광 이름으로 자유일 예시 키워드 만들기'(옛 :176-213 scoreHanatourOptionalTourNameForExampleKeyword ·
 * pickHanatourFreeDayExampleImageKeyword, :753-762 · :1768-1782 적용부)는 사장님 12/7 00:57 기준으로 버렸다.
 * 자유일 키워드는 그날 일정 원문 장소, 없으면 그날 도시·나라(keywords.ts R6)만 쓴다.
 *
 * REGRESSION-FREEZE[hanatour-register-kk-live-gate]: isFreeLeisureDayText — 선택관광 이름 사용 경로 없음(mustNotInclude) — manifest
 */

/** 옛 :166-174 */
export function isFreeLeisureDayText(haystack: string): boolean {
  const h = String(haystack ?? '').slice(0, 8_000)
  if (!h.trim()) return false
  if (!/전\s*일정\s*자유|자유\s*시간|자유\s*일정|자유일정|free\s*time|at\s+leisure/i.test(h)) return false
  if (/자유(?:롭게|롭게)?\s*관광|자유\s*관광/u.test(h)) return true
  if (/(방문|탐방|투어|체험|국립|공원|사원|유적|박물관|폭포|섬)/u.test(h)) return false
  if (/관광/u.test(h)) return false
  return true
}
