/**
 * 한진 서버 1상품 확인표 틀 — 내용 칸 전부(상품·일차 본문·호텔·식사·포함·불포함·선택관광·쇼핑·독실·가이드경비·유의사항)
 * 를 '화면 JSON(API) 값 / 화면 글자 / DB' 세 곳으로 나란히 놓고, 출발일 카드 문구(20·27일 포함)가 눌린 날짜와 같은지 확인한다.
 * 값은 원문 그대로 대조만 한다(덮어쓰기·추정 없음). 가격 요청 없음 — 이미 저장된 화면 원문만 읽는다.
 */
import { hasValue, type Got } from '@/lib/parse2/common/spec'
import { extractHanjintourContent, type HanjinContent, type HanjinContentRaw } from '@/lib/parse2/hanjintour/content'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

const P = '/api/v1/dp/display'
const norm = (s: string) => s.replace(/\s+/g, '')
const cmpNorm = (s: string) => s.replace(/_@@_/g, '').replace(/\s+/g, '')
const stripTags = (h: string) => h.replace(/<[^>]+>/g, ' ')

/** DB 에 저장된 내용 칸(Product/ItineraryDay 열) — 없으면 null(아직 안 채움) */
export type HanjinDbContent = {
  includedText?: string | null
  excludedText?: string | null
  shoppingCount?: number | null
  hotelSummaryRaw?: string | null
  optionalToursStructured?: unknown | null
  mandatoryLocalFee?: string | null
  days?: { day: number; body: string | null; hotel: string | null; breakfast: string | null; lunch: string | null; dinner: string | null }[]
}

export type ContentVerdict = 'same' | 'diff' | 'reason' | 'db_empty'
export type ContentCell = {
  field: string
  /** 화면 JSON 에서 읽은 값(문자열화). 값 없으면 null */
  api: string | null
  apiReason: string | null
  /** 그 값이 화면 글자(pageText·pageHtml 글자)에 그대로 있는가. 값 없으면 null */
  inScreenText: boolean | null
  /** 화면이 '없음'으로 보여 주는 칸(선택관광·쇼핑)의 화면 표기 */
  screenWord: string | null
  db: string | null
  verdict: ContentVerdict
  note?: string
}

export type CardDateCheck = {
  clickedIso: string | null
  cardDateIso: string | null
  same: boolean
  focus: boolean
  cardTextHead: string
}

export type HanjinContentCompare = {
  gdsNo: string
  cells: ContentCell[]
  singleRoomMisplaced: { inIncluded: boolean; inExcluded: boolean }
  cardDates: CardDateCheck[]
  /** 20·27일 카드가 눌렸는지(없으면 not_clicked) */
  focusDays: Record<'20' | '27', 'ok' | 'mismatch' | 'not_clicked'>
  fail: number
}

export function hanjintourContentRawFromScreen(raw: HanjintourScreenRaw): HanjinContentRaw {
  const ok = raw.network.filter((n) => n.status === 200 && n.json != null)
  const last = (suffix: string) => [...ok].reverse().find((n) => n.path === `${P}/${suffix}`)?.json ?? null
  const ed = ok.filter((n) => n.path === `${P}/event-detail`)
  return {
    eventDetail: (ed.length ? ed[ed.length - 1]!.json : null) ?? null,
    schedule: last('schedule'),
    needItem: last('need-item-and-caution'),
    scheduleDetail: last('schedule-detail'),
  }
}

const gv = <T>(g: Got<T>): { v: T | null; r: string | null } =>
  hasValue(g) ? { v: g.value, r: null } : { v: null, r: `${g.reason}${g.detail ? `: ${g.detail}` : ''}` }

function mk(field: string, g: Got<unknown>, screen: string, toText: (v: never) => string | null, db: string | null | undefined, screenWord?: (v: unknown) => string | null): ContentCell {
  const { v, r } = gv(g)
  const api = v == null ? null : toText(v as never)
  const inScreenText = api == null ? null : norm(screen).includes(norm(api)) || api.split('\n').every((l) => !l.trim() || norm(screen).includes(norm(l)))
  const word = v != null && screenWord ? screenWord(v) : null
  let verdict: ContentVerdict
  if (api == null && !word) verdict = 'reason'
  else if (db == null) verdict = 'db_empty'
  else verdict = cmpNorm(db) === cmpNorm(api ?? word ?? '') ? 'same' : 'diff'
  return { field, api: api ?? word, apiReason: r, inScreenText, screenWord: word, db: db ?? null, verdict }
}

const joinLines = (l: string[]) => l.join('\n')

/** 화면 글자에서 '라벨 / 라벨 / 값' 3줄 꼴(예: 쇼핑\n쇼핑\n없음)의 값 */
export function screenSummaryWord(pageText: string, label: string): string | null {
  const m = pageText.replace(/\r/g, '').match(new RegExp(`(?:^|\\n)${label}\\n${label}\\n([^\\n]+)`, 'u'))
  return m ? m[1]!.trim() : null
}

export function buildHanjinContentCompare(raw: HanjintourScreenRaw, db?: HanjinDbContent | null, focus: { day20?: string; day27?: string } = {}): HanjinContentCompare {
  void focus
  const c: HanjinContent = extractHanjintourContent(hanjintourContentRawFromScreen(raw))
  const pageText = raw.pageText ?? ''
  const screen = `${pageText}\n${stripTags(raw.pageHtml ?? '')}`
  const cells: ContentCell[] = []
  cells.push(mk('포함사항', c.included, screen, joinLines as never, db?.includedText))
  cells.push(mk('불포함사항', c.excluded, screen, joinLines as never, db?.excludedText))
  cells.push(mk('추가요금 안내(독실·선택관광 문구)', c.extraChargeNotes, screen, joinLines as never, null))
  cells.push(
    mk('독실(1인실) 사용료(추가요금 칸)', c.singleRoom, screen, ((v: { amount: number }) => `${v.amount.toLocaleString('en-US')}원`) as never, db?.mandatoryLocalFee === undefined ? null : db.mandatoryLocalFee),
  )
  cells.push(mk('가이드 경비(원문 통화)', c.guideFee, screen, ((v: { adult: string | null; child: string | null; infant: string | null }) => [v.adult, v.child, v.infant === '0' ? null : v.infant].filter(Boolean).join('\n')) as never, null))
  cells.push(
    mk('선택관광(이름·금액·통화)', c.optionalTours, screen, ((v: { name: string; price: number | null; currency: string | null }[]) => (v.length ? v.map((o) => `${o.name} ${o.price ?? ''} ${o.currency ?? ''}`.trim()).join('\n') : null)) as never, db?.optionalToursStructured == null ? null : JSON.stringify(db.optionalToursStructured), (v) =>
      Array.isArray(v) && v.length === 0 ? screenSummaryWord(pageText, '선택관광') : null,
    ),
  )
  cells.push(
    mk('쇼핑(횟수·항목·장소)', c.shopping, screen, ((v: { count: number; items: string[]; places: string[] }) => (v.count > 0 ? `${v.count}회 ${v.items.join(',')} ${v.places.join(',')}` : null)) as never, db?.shoppingCount == null ? null : String(db.shoppingCount), (v) =>
      (v as { count: number }).count === 0 ? screenSummaryWord(pageText, '쇼핑') : null,
    ),
  )
  cells.push(mk('호텔 등급(상품 단위 글자)', c.hotelGrade, screen, ((v: string) => v) as never, db?.hotelSummaryRaw))
  cells.push(mk('식사 요약(상품 단위)', c.mealSummary, screen, ((v: string) => v) as never, null))
  cells.push(mk('유의사항(추가안내)', c.notices.additionalGuide, screen, joinLines as never, null))
  cells.push(mk('유의사항(핵심 포인트 비고)', c.notices.coreNote, screen, joinLines as never, null))
  cells.push(mk('필수정보(비자·준비물·비고)', c.notices.needItem, screen, ((v: { visa: string | null; supply: string | null; note: string | null }) => [v.visa, v.supply, v.note].filter(Boolean).join('\n')) as never, null))
  const dbDay = new Map((db?.days ?? []).map((d) => [d.day, d]))
  for (const d of c.days) {
    const x = dbDay.get(d.day)
    cells.push(mk(`${d.day}일차 본문`, d.body, screen, ((v: string) => v.replace(/_@@_/g, '').trim()) as never, x?.body))
    cells.push(mk(`${d.day}일차 방문지`, d.spots, screen, ((v: string[]) => v.join('\n')) as never, null))
    cells.push(
      mk(`${d.day}일차 호텔(이름·등급·주소)`, d.hotels, screen, ((v: { nameKr: string | null; nameEn: string | null; city: string | null }[]) => v.map((h) => h.nameKr ?? h.nameEn ?? '').filter(Boolean).join(' / ')) as never, x?.hotel),
    )
    // 호텔 주소는 한진 원문에 없다 — 표에 칸을 두고 사유를 남긴다
    cells.push({ field: `${d.day}일차 호텔 주소`, api: null, apiReason: 'NOT_IN_RAW: 한진 일정 원문에 주소 필드 없음', inScreenText: null, screenWord: null, db: null, verdict: 'reason' })
    cells.push(mk(`${d.day}일차 조식`, d.breakfast, screen, ((v: string) => v) as never, x?.breakfast))
    cells.push(mk(`${d.day}일차 중식`, d.lunch, screen, ((v: string) => v) as never, x?.lunch))
    cells.push(mk(`${d.day}일차 석식`, d.dinner, screen, ((v: string) => v) as never, x?.dinner))
  }
  const cardDates = cardDateChecks(raw)
  const focusDays = { '20': focusState(cardDates, '20'), '27': focusState(cardDates, '27') } as HanjinContentCompare['focusDays']
  const fail =
    cells.filter((x) => x.verdict === 'diff' || (x.api != null && x.inScreenText === false) || (x.apiReason?.startsWith('RAW_') ?? false)).length +
    cardDates.filter((x) => !x.same).length +
    (c.singleRoomMisplaced.inIncluded ? 1 : 0) +
    (c.singleRoomMisplaced.inExcluded ? 1 : 0)
  return { gdsNo: raw.gdsNo, cells, singleRoomMisplaced: c.singleRoomMisplaced, cardDates, focusDays, fail }
}

/** 카드 글자 맨 앞 '26.12.13 (일)' 꼴 출발일 → ISO */
export function cardDepartureIso(cardText: string): string | null {
  const m = cardText.match(/(\d{2})\.(\d{2})\.(\d{2})\s*\(/u)
  return m ? `20${m[1]}-${m[2]}-${m[3]}` : null
}

export function cardDateChecks(raw: HanjintourScreenRaw): CardDateCheck[] {
  const out: CardDateCheck[] = []
  for (const m of raw.months) {
    for (const k of m.clicks) {
      const card = k.cards[0]
      const text = card?.raw_card_text ?? k.listAfterText ?? ''
      const iso = cardDepartureIso(card?.raw_card_text ?? '')
      const day = k.iso?.slice(8, 10) ?? ''
      out.push({
        clickedIso: k.iso,
        cardDateIso: iso,
        same: !!k.iso && iso === k.iso,
        focus: day === '20' || day === '27',
        cardTextHead: text.slice(0, 60),
      })
    }
  }
  return out
}

function focusState(cd: CardDateCheck[], day: '20' | '27'): 'ok' | 'mismatch' | 'not_clicked' {
  const hit = cd.filter((x) => x.clickedIso?.slice(8, 10) === day)
  if (!hit.length) return 'not_clicked'
  return hit.every((x) => x.same) ? 'ok' : 'mismatch'
}

export function hanjinContentCompareMarkdown(c: HanjinContentCompare): string {
  const cut = (s: string | null, n = 70) => (s == null ? '—' : s.replace(/\n/g, ' ⏎ ').slice(0, n))
  const lines = [
    `# 한진 ${c.gdsNo} 내용 칸 확인표 (API / 화면 글자 / DB)`,
    '',
    `실패 ${c.fail}건 · 독실 오배치: 포함 ${c.singleRoomMisplaced.inIncluded ? '있음' : '없음'} · 불포함 ${c.singleRoomMisplaced.inExcluded ? '있음' : '없음'}`,
    `카드 날짜 확인: 20일 ${c.focusDays['20']} · 27일 ${c.focusDays['27']}`,
    '',
    '| 칸 | API 값 | 화면 글자에 있음 | DB | 판정 | 사유 |',
    '|---|---|---|---|---|---|',
    ...c.cells.map((x) => `| ${x.field} | ${cut(x.api)} | ${x.inScreenText == null ? (x.screenWord ? `화면 표기 "${x.screenWord}"` : '—') : x.inScreenText ? '예' : '아니오'} | ${cut(x.db)} | ${x.verdict} | ${cut(x.apiReason, 80)} |`),
    '',
    '| 눌린 날짜 | 카드 출발일 | 일치 | 20·27 | 카드 글자 앞부분 |',
    '|---|---|---|---|---|',
    ...c.cardDates.map((x) => `| ${x.clickedIso ?? '—'} | ${x.cardDateIso ?? '—'} | ${x.same ? '예' : '아니오'} | ${x.focus ? '●' : ''} | ${cut(x.cardTextHead, 50)} |`),
  ]
  return lines.join('\n') + '\n'
}
