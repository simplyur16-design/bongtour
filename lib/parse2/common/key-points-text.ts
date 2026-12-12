/**
 * parse2 공통 — 상품 핵심 포인트를 DB에 저장된 원문 글(rawMeta.structuredSignals)에서 읽는다(fix-all-1212, 봉실장 12/12 「원문에 있는 핵심 포인트는 전부」).
 * 글자 그대로 줄만 잘라 담는다(요약·LLM·추정 없음). 원문 위치를 함께 돌려준다.
 * - 하나투어: mustKnowItems[] 중 title 에 '핵심포인트'·'핵심 포인트' → body
 * - 노랑풍선: detailBodySections[].text·detailBodyNormalizedRaw 의 '여행포인트' 뒤 표시(√·✿·•·-·※·▶·★) 줄
 * - 모두투어: detailBodySections[].text·detailBodyNormalizedRaw 의 '상품 핵심 포인트' 탭 머리 다음, 첫 탭 내용(다음 탭 머리·'포함/불포함 사항' 전까지)
 * - 참좋은: flightStructured.rawFlightLines 의 '핵심 포인트' 뒤 '핵심 N'·'N일차' 전까지
 * REGRESSION-FREEZE[key-points-stored-text-1212]
 */
export type KeyPointsFromText = { text: string; at: string }

const MARK = /^[√✿•·\-※▶★☆◆◇■□●○✔✓◎♥❤]/u

export function keyPointsYbtour(body: string): string | null {
  const lines = body.split(/\r?\n/)
  const i = lines.findIndex((l) => /^여행\s*포인트/u.test(l.trim()))
  if (i < 0) return null
  const out: string[] = []
  const head = lines[i]!.trim().replace(/^여행\s*포인트\s*/u, '').trim()
  if (head) out.push(head)
  for (let j = i + 1; j < lines.length; j += 1) {
    const l = lines[j]!.trim()
    if (!l) continue
    if (!MARK.test(l)) break
    out.push(l)
  }
  return out.length ? out.join('\n') : null
}

export function keyPointsModetour(body: string): string | null {
  const lines = body.split(/\r?\n/).map((l) => l.trim())
  const i = lines.findIndex((l) => l === '상품 핵심 포인트')
  if (i < 0) return null
  const tabs: string[] = []
  let j = i + 1
  for (; j < lines.length && tabs.length < 12; j += 1) {
    if (tabs.length && lines[j] === tabs[0]) break
    if (lines[j]) tabs.push(lines[j]!)
  }
  if (j >= lines.length || !tabs.length) return null
  const out: string[] = []
  for (let k = j + 1; k < lines.length; k += 1) {
    const l = lines[k]!
    if (l === '포함/불포함 사항' || tabs.slice(1).includes(l)) break
    if (l) out.push(l)
  }
  return out.length ? out.join('\n') : null
}

export function keyPointsVerygood(text: string): string | null {
  const s = text.replace(/\s+/g, ' ')
  const m = /핵심\s*포인트\s*(.+?)(?=\s핵심\s*\d+\s|\s\d+\s*일차\s|$)/u.exec(s)
  if (!m) return null
  const v = m[1]!.trim()
  return v.length >= 4 ? v : null
}

export function keyPointsHanatour(ss: Record<string, unknown>): string | null {
  const items = Array.isArray(ss.mustKnowItems) ? (ss.mustKnowItems as Array<Record<string, unknown>>) : []
  for (const it of items) {
    if (typeof it?.title === 'string' && /핵심\s*포인트/u.test(it.title) && typeof it.body === 'string' && it.body.trim()) return it.body.trim()
  }
  return null
}

const bodyOf = (ss: Record<string, unknown>) =>
  [
    ...(Array.isArray(ss.detailBodySections) ? (ss.detailBodySections as Array<Record<string, unknown>>).map((x) => (typeof x?.text === 'string' ? x.text : '')) : []),
    typeof ss.detailBodyNormalizedRaw === 'string' ? ss.detailBodyNormalizedRaw : '',
  ]

/** 공급사별 저장 원문에서 핵심 포인트 — 없으면 null(원문 위치는 keyPointsSourceLocation) */
export function keyPointsFromStoredSignals(supplier: string, ss: Record<string, unknown> | null | undefined): KeyPointsFromText | null {
  if (!ss) return null
  if (supplier === 'hanatour') {
    const v = keyPointsHanatour(ss)
    return v ? { text: v, at: 'rawMeta.structuredSignals.mustKnowItems[title~핵심포인트].body' } : null
  }
  if (supplier === 'ybtour' || supplier === 'modetour') {
    for (const b of bodyOf(ss)) {
      const v = supplier === 'ybtour' ? keyPointsYbtour(b) : keyPointsModetour(b)
      if (v) return { text: v, at: `rawMeta.structuredSignals.detailBody(${supplier === 'ybtour' ? '여행포인트' : '상품 핵심 포인트'})` }
    }
    return null
  }
  if (supplier === 'verygoodtour') {
    const fs = (ss.flightStructured ?? {}) as { rawFlightLines?: unknown }
    const t = Array.isArray(fs.rawFlightLines) ? fs.rawFlightLines.join('\n') : ''
    const v = t ? keyPointsVerygood(t) : null
    return v ? { text: v, at: 'rawMeta.structuredSignals.flightStructured.rawFlightLines(핵심 포인트)' } : null
  }
  return null
}

/** '원문에 없음'일 때 확인한 원문 위치 */
export function keyPointsSourceLocation(supplier: string): string {
  switch (supplier) {
    case 'hanatour': return 'rawMeta.structuredSignals.mustKnowItems[].title·body'
    case 'ybtour': return "rawMeta.structuredSignals.detailBodySections[].text·detailBodyNormalizedRaw('여행포인트') + NCloud 원문"
    case 'modetour': return "rawMeta.structuredSignals.detailBodySections[].text·detailBodyNormalizedRaw('상품 핵심 포인트') + NCloud keyPoint"
    case 'verygoodtour': return "rawMeta.structuredSignals.flightStructured.rawFlightLines('추천 포인트'·'POINT N'·'핵심 포인트')"
    case 'hanjintour': return 'NCloud event-detail.gdsCorePntKyftCntn'
    case 'kyowontour': return 'NCloud 탭1 goodsEvtTab_1 point[] (저장 원문 없는 상품은 02:00 상세 1회)'
    case 'lottetour': return 'DB 저장 원문 칸 없음(rawMeta 에 포인트 글 없음) + NCloud 상세'
    default: return 'rawMeta'
  }
}
