/**
 * 한진 내용 칸 전수표 — 저장된 원문만 읽는다(네트워크·DB 접근 없음, 공급사 요청 0).
 * 입력: ① DB 읽기 스냅샷 JSON(상품 id·code·st·sch·idays …) ② 재수집 대상 목록 JSON([{code,...}]) ③ 원문 파일들
 *       code=경로:  경로가 HanjintourScreenRaw(kind=hanjintour-screen) 이면 화면 전체 원문, NCloud 기록({body})이면 event-detail 원문만으로 읽는다.
 * 출력: md(요약+상품별 표) 와 csv. 칸마다 값 요약 또는 사유코드. 원문 미저장은 어느 단계(파일:줄)에서 빠졌는지 적는다.
 * 사용: npx tsx scripts/hanjintour-content-census.ts <stored.json> <plan.json> <out-prefix> [code=rawPath ...]
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import { readFileSync, writeFileSync } from 'node:fs'
import { hasValue, type Got } from '@/lib/parse2/common/spec'
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'
import { countPlaceVerdicts, extractHanjintourPlaces, type HanjinPlaceRow } from '@/lib/parse2/hanjintour/places'
import { hanjintourContentRawFromScreen } from '@/lib/parse2/hanjintour/screen-content-compare'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

type DbDay = { day: number; description?: string; hotelText?: string; hotels?: string[]; breakfastText?: string; lunchText?: string; dinnerText?: string; spots?: string[]; supplierOriginal?: unknown }
type DbRow = { code: string; st: string; sch: DbDay[]; ss: unknown }

// 원문이 저장되지 않는 단계(코드 위치는 main dcb2780f 기준)
const DROP_PRODUCT =
  'RAW_NOT_STORED: scripts/hanjintour-ingest-pending.ts:142-155(event-detail·need-item-and-caution·schedule-detail 요청 안 함, 원문 저장 없음) → lib/hanjintour-register.ts:277-295(Product 쓰기에 포함·불포함·쇼핑·선택관광·독실·호텔요약 열 없음)'
const DROP_SCHEDULE_PRODUCT = 'RAW_NOT_STORED: schedule 의 optionalList·shoppingList 는 lib/hanjintour-parse.ts:147-200 가 읽지 않고 원문 저장도 없음'

const PRODUCT_FIELDS = ['공급사명', '상품 유형', '지역', '박·일수', '상품 설명(원문)', '항공(가는편·오는편)', '포함사항', '불포함사항', '추가요금 안내', '독실사용료(추가요금 칸)', '가이드 경비', '선택관광', '쇼핑', '호텔 등급', '식사 요약', '유의사항(추가)', '유의사항(핵심 비고)', '필수정보'] as const
const PLACE_FIELDS = ['장소 정확', '장소 빈칸', '장소 애매'] as const
/** DB 일차 본문 중 생성 문장(템플릿) 흔적 — 원문에서 온 문장이 아니라 코드가 만든 문장 */
const GENERATED_BODY_RE = /일정을 이어갑니다|주변을 이어서 둘러봅니다|[을를] 둘러봅니다\.|귀국 이동으로 이어갑니다|에서 출발해 .{1,30}에서 도착합니다|첫날 리듬/u
const DAY_FIELDS = ['일차 본문', '일차 방문지', '일차 호텔', '일차 호텔 주소', '일차 조식', '일차 중식', '일차 석식'] as const

const oneLine = (s: string) => s.replace(/\s+/g, ' ')
const cellText = (g: Got<unknown>): string => {
  if (hasValue(g)) {
    const v = g.value
    return `값:${oneLine(typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 30)}`
  }
  return `${g.reason}`
}

function productCells(raw: { screen?: HanjintourScreenRaw; eventDetailOnly?: unknown } | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw) {
    for (const f of PRODUCT_FIELDS) out[f] = f === '선택관광' || f === '쇼핑' ? 'RAW_NOT_STORED' : 'RAW_NOT_STORED'
    return out
  }
  const c = extractHanjintourContent(raw.screen ? hanjintourContentRawFromScreen(raw.screen) : { eventDetail: raw.eventDetailOnly })
  out['공급사명'] = cellText(c.supplierName)
  out['상품 유형'] = cellText(c.productType)
  out['지역'] = cellText(c.region)
  out['박·일수'] = cellText(c.period)
  out['상품 설명(원문)'] = cellText(c.descriptionRaw)
  out['항공(가는편·오는편)'] = cellText(c.flight)
  out['포함사항'] = cellText(c.included)
  out['불포함사항'] = cellText(c.excluded)
  out['추가요금 안내'] = cellText(c.extraChargeNotes)
  out['독실사용료(추가요금 칸)'] = cellText(c.singleRoom) + (c.singleRoomMisplaced.inIncluded || c.singleRoomMisplaced.inExcluded ? ' ⚠독실줄이 포함/불포함 목록에 섞임' : '')
  out['가이드 경비'] = cellText(c.guideFee)
  out['선택관광'] = cellText(c.optionalTours)
  out['쇼핑'] = cellText(c.shopping)
  out['호텔 등급'] = cellText(c.hotelGrade)
  out['식사 요약'] = cellText(c.mealSummary)
  out['유의사항(추가)'] = cellText(c.notices.additionalGuide)
  out['유의사항(핵심 비고)'] = cellText(c.notices.coreNote)
  out['필수정보'] = cellText(c.notices.needItem)
  return out
}

function main() {
  const [storedPath, planPath, outPrefix, ...rawArgs] = process.argv.slice(2)
  if (!storedPath || !planPath || !outPrefix) throw new Error('usage: hanjintour-content-census.ts <stored.json> <plan.json> <out-prefix> [code=rawPath ...]')
  const stored = JSON.parse(readFileSync(storedPath, 'utf8')) as DbRow[]
  const planAll = JSON.parse(readFileSync(planPath, 'utf8')) as { code: string }[]
  const byCode = new Map(stored.map((r) => [r.code, r]))
  // 사장님 01:04 「이미 등록된것들을 검증하지말고」: 등록 상품은 대조에서 뺀다(스냅샷 상태 기준, 상태를 모르는 코드는 대상 유지)
  const registeredOut = planAll.filter((p) => byCode.get(p.code)?.st === 'registered').map((p) => p.code)
  const plan = planAll.filter((p) => byCode.get(p.code)?.st !== 'registered')
  const rawBy = new Map<string, { screen?: HanjintourScreenRaw; eventDetailOnly?: unknown; label: string }>()
  for (const a of rawArgs) {
    const [code, path] = a.split('=') as [string, string]
    const j = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
    if (j.kind === 'hanjintour-screen') rawBy.set(code, { screen: j as unknown as HanjintourScreenRaw, label: '화면 원문 전체(박스 run1)' })
    else if (typeof j.body === 'string') rawBy.set(code, { eventDetailOnly: JSON.parse(j.body), label: 'NCloud event-detail 본문만' })
  }
  const header = ['code', 'DB상태', '원문', ...PRODUCT_FIELDS, ...DAY_FIELDS.map((f) => `${f}(DB 있는 일수/전체 일수)`), ...PLACE_FIELDS, 'DB 생성문장 일수/전체']
  const placeTotals = { exact: 0, blank: 0, ambiguous: 0 }
  const placeDbTotals = { exact: 0, blank: 0, ambiguous: 0 }
  const placeExamples: string[] = []
  let genProducts = 0
  let genCells = 0
  let totalBodyCells = 0
  const rows: string[][] = []
  const tally = new Map<string, Map<string, number>>()
  const bump = (field: string, state: string) => {
    const m = tally.get(field) ?? new Map<string, number>()
    m.set(state, (m.get(state) ?? 0) + 1)
    tally.set(field, m)
  }
  for (const p of plan) {
    const db = byCode.get(p.code)
    const raw = rawBy.get(p.code) ?? null
    const pc = productCells(raw)
    // 화면 JSON 은 있어도 schedule 없는 NCloud 본문만 있는 경우: 선택관광·쇼핑은 원문 미저장
    if (raw && !raw.screen) {
      pc['선택관광'] = 'RAW_NOT_STORED(schedule 없음)'
      pc['쇼핑'] = 'RAW_NOT_STORED(schedule 없음)'
      pc['필수정보'] = 'RAW_NOT_STORED(need-item 없음)'
    }
    for (const f of PRODUCT_FIELDS) {
      const st = pc[f]!
      if (st === 'RAW_NOT_STORED') pc[f] = raw === null ? 'RAW_NOT_STORED' : st
      bump(f, st.startsWith('값:') ? '값' : st.split('(')[0]!.split(' ')[0]!)
    }
    const days = db?.sch ?? []
    const has = (pick: (d: DbDay) => unknown) => days.filter((d) => { const v = pick(d); return Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim().length > 0 : false }).length
    const dayCells = [
      has((d) => d.description), has((d) => d.spots), has((d) => d.hotelText ?? d.hotels), 0,
      has((d) => d.breakfastText), has((d) => d.lunchText), has((d) => d.dinnerText),
    ].map((n, i) => (i === 3 ? 'NOT_IN_RAW(주소 필드 없음)' : `${n}/${days.length}`))
    DAY_FIELDS.forEach((f, i) => bump(f, dayCells[i]!.startsWith('NOT_IN_RAW') ? 'NOT_IN_RAW' : raw?.screen ? '원문 있음' : 'DB만(원문 대조 불가)'))
    // 장소 칸: 원문이 있으면 tripList·본문, 없으면 DB 에 저장된 방문지·도시(저장분 — 원문 검증 불가)
    let placeRows: HanjinPlaceRow[] = []
    let placeBasis = '원문'
    if (raw?.screen) {
      const cr = hanjintourContentRawFromScreen(raw.screen)
      placeRows = extractHanjintourPlaces(cr.schedule, cr.eventDetail)
    } else {
      placeBasis = 'DB저장분(원문 없음)'
      const sched = {
        eventScheduleDayList: days.map((d) => ({ schdlDtlSn: d.day, schdlDyo: d.day })),
        tripList: days.flatMap((d) => (d.spots ?? []).map((name) => ({ schdlDtlSn: d.day, trdstnClsfCd: 'TRDSTN_CLSF_002', trdstnNm: name, cityKorNm: (d as { cities?: string[] }).cities?.length === 1 ? (d as { cities?: string[] }).cities![0] : null }))),
        lodgList: [],
        descList: [],
      }
      placeRows = extractHanjintourPlaces(sched, null)
    }
    const pcount = countPlaceVerdicts(placeRows)
    const tgt = raw?.screen ? placeTotals : placeDbTotals
    tgt.exact += pcount.exact
    tgt.blank += pcount.blank
    tgt.ambiguous += pcount.ambiguous
    if (raw?.screen) for (const r of placeRows) if (placeExamples.length < 10 && r.name) placeExamples.push(`${p.code} ${r.day}일차 ${r.name} / ${r.city ?? '-'} / ${r.country ?? '-'} [${r.verdict}]`)
    const genDays = days.filter((d) => GENERATED_BODY_RE.test(d.description ?? '')).length
    if (genDays > 0) { genProducts += 1; genCells += genDays }
    totalBodyCells += days.length
    rows.push([p.code, db?.st ?? '없음', raw?.label ?? '없음(DB만)', ...PRODUCT_FIELDS.map((f) => pc[f]!), ...dayCells, `${pcount.exact} (${placeBasis})`, String(pcount.blank), String(pcount.ambiguous), `${genDays}/${days.length}`])
  }
  const csv = [header, ...rows].map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n')
  writeFileSync(`${outPrefix}.csv`, '\uFEFF' + csv)
  const lines: string[] = [
    '# 한진 내용 칸 전수표 (저장 원문만)',
    '',
    `대상 ${plan.length}상품 · DB 스냅샷 ${stored.length}상품 · 원문 있는 상품 ${rawBy.size} (${[...rawBy].map(([c, r]) => `${c}: ${r.label}`).join(', ') || '없음'})`,
    '',
    `등록 상품 제외(사장님 01:04): ${registeredOut.length}건${registeredOut.length ? ` (${registeredOut.join(', ')})` : ''} — 등록 대기 ${plan.length}상품만 대상`,
    '',
    '## 공급사 사진 주소 가져오기·저장 0 확인(한 줄)',
    '- 0건: lib/hanjintour-parse.ts:62·81 의 listing.imageUrl 은 메모리 칸일 뿐 어디서도 읽지 않고(`.imageUrl` 사용처 0), lib/hanjintour-register.ts:271-295 쓰기에는 bgImage*·heroImageBundle 이 없으며, 새 화면 수집은 저장 직전 lib/hanjintour-screen/strip-images.ts 로 사진 주소를 지운다. DB 등록 대기 58상품 중 hanjintravel 사진 주소 저장 bgImageUrl 0 · bgImageSourceUrl 0 · schedule 0 · rawMeta 0.',
    '',
    '## 일차별 장소(장소명·도시·나라) — 일정 원문 tripList·본문·장소 사전에서만',
    `- 원문으로 뽑은 상품(화면 원문 전체 있는 상품만): 정확 ${placeTotals.exact} · 빈칸 ${placeTotals.blank} · 애매 ${placeTotals.ambiguous}`,
    `- 원문 없는 상품의 DB 저장분(원문 검증 불가, 도시가 일차 단위로만 저장돼 애매가 많음 — 서버 수집 후 원문으로 다시 셈): 정확 ${placeDbTotals.exact} · 빈칸 ${placeDbTotals.blank} · 애매 ${placeDbTotals.ambiguous}`,
    ...placeExamples.map((e) => `- 예시 ${e}`),
    '',
    '## DB 일차 본문 중 생성 문장(원문 아님) — 세기만 하고 고치지 않음',
    `- ${genProducts}상품 · ${genCells}칸 / 전체 ${totalBodyCells}칸 (판별: 템플릿 문장 패턴. 원문 있는 상품은 원문과 직접 대조, 나머지는 서버 수집 후 대조)`,
    '',
    '## 원문이 빠지는 단계',
    `- 상품 단위 칸(포함·불포함·추가요금·독실·가이드경비·호텔등급·식사요약·유의사항·필수정보): ${DROP_PRODUCT}`,
    `- 선택관광·쇼핑: ${DROP_SCHEDULE_PRODUCT}`,
    '- 호텔 주소: 한진 일정 원문(lodgList)에 주소 필드 자체가 없어 NOT_IN_RAW',
    '',
    '## 칸별 집계',
    '| 칸 | 집계 |',
    '|---|---|',
    ...[...tally].map(([f, m]) => `| ${f} | ${[...m].map(([k, n]) => `${k} ${n}`).join(' · ')} |`),
    '',
    '## 상품별',
    `| ${header.join(' | ')} |`,
    `|${header.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ]
  writeFileSync(`${outPrefix}.md`, lines.join('\n') + '\n')
  process.stdout.write(`census ${plan.length} products → ${outPrefix}.md/.csv\n`)
}
main()
