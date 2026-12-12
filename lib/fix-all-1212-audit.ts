/**
 * fix-all-1212 전체 검사(해외 상품 전부, DB 읽기만·쓰기 0·공급사 요청 0) — 봉실장 12/12.
 * 항목: 박 · 출발공항 · 선택관광 금액 · 핵심 포인트 · 오스트리아(다국가 제목 대표 나라) · '그 외'(국가 미분류·권역만) · 당일투어 · 국내 · 나라 다른 이름(터키) · 이은 묶음 이름 · 목적지 일정 밖 말(12/12 15:44).
 * 원문에 없어 빈 상품은 코드와 확인한 원문 위치로 따로 적는다. 서버 실행은 요청 행 `fix-all-1212-audit:request` 이 있을 때만(tickFixAll1212Audit).
 * REGRESSION-FREEZE[fix-all-1212-audit]
 */
import { fillEmptyCountry, itineraryAllText, itineraryCountryContradiction, niagaraBorderCountryMismatch, type CityRow } from '@/lib/itinerary-country-contradiction'
import { fixAllItinCtx } from '@/lib/fix-all-1212'
import { blankCells } from '@/lib/register-supplier7-fill'
import { canadaOnlyEvidenceTerm, earlyMatchTitleListedMainCountry, matchProductToOverseasNode } from '@/lib/match-overseas-product'
import { isOneDayLocalTour } from '@/lib/register-ingest-reject-day-tour'
import { detectDomesticKoreaProduct } from '@/lib/register-ingest-reject-domestic-korea'
import { countryMainStayPlan, hkMacauPlan, mainStayCityPlan, optionalPriceMissing, themeTagsFromTitle, type FixAllProduct } from '@/lib/fix-all-1212'
import { keyPointsSourceLocation } from '@/lib/parse2/common/key-points-text'
import { planCountryNameFixes } from '@/lib/country-name-canonical-1212'

export const FIX_ALL_1212_AUDIT = { requestKey: 'fix-all-1212-audit:request', runKey: 'fix-all-1212-audit:run', prefix: 'fix-all-1212-audit' }
export const AUDIT_ITEMS = ['nights', 'departureAirport', 'optionalTourPrice', 'keyPoints', 'austriaMainCountry', 'unclassified', 'dayTour', 'domestic', 'countryContradictsItinerary', 'countryEmpty', 'countryAlias', 'countryGroupName', 'destinationName', 'countryTurkey', 'niagaraBorderCountry', 'canadaTagNoEvidence', 'themeTagMissing', 'cardCityNotCity', 'cardCityNoEvidence', 'hkMacauCountry', 'countryNotMainStay'] as const
export type AuditItem = (typeof AUDIT_ITEMS)[number]

export type AuditRow = { code: string; src: string; item: AuditItem; at: string }
export type AuditReport = { products: number; missing: Record<AuditItem, Record<string, number>>; total: Record<AuditItem, number>; rows: AuditRow[] }

const has = (v: unknown) => typeof v === 'string' && v.trim().length > 0
const PUBLIC = new Set(['registered', 'pending', 'pre_photo_blocked'])

export function auditOverseasProducts(products: FixAllProduct[], opts?: { cities?: readonly CityRow[] }): AuditReport {
  const missing = Object.fromEntries(AUDIT_ITEMS.map((k) => [k, {} as Record<string, number>])) as AuditReport['missing']
  const rows: AuditRow[] = []
  const add = (p: FixAllProduct, item: AuditItem, at: string) => {
    missing[item][p.originSource] = (missing[item][p.originSource] ?? 0) + 1
    rows.push({ code: p.originCode, src: p.originSource, item, at })
  }
  for (const p of products) {
    if (!PUBLIC.has(String(p.registrationStatus ?? ''))) continue
    const dayTour = isOneDayLocalTour({ title: p.title, duration: p.duration ?? null, tripNights: p.tripNights ?? null, tripDays: p.tripDays ?? null })
    if (dayTour) add(p, 'dayTour', 'title·duration·tripNights/tripDays (내리기 규칙 대상)')
    const dom = detectDomesticKoreaProduct({ title: p.title, countryKey: p.countryKey ?? null, travelScope: p.travelScope ?? null, destination: p.destination ?? null, primaryDestination: p.primaryDestination ?? null, originSource: p.originSource, originCode: p.originCode } as never)
    if (dom.domestic) add(p, 'domestic', 'detectDomesticKoreaProduct: ' + dom.reason)
    if (dayTour || dom.domestic) continue
    if (p.tripNights == null) add(p, 'nights', 'title·duration·NCloud 기간·항공·일차 숙박·기내 박 표시')
    if (blankCells(p).departureAirport) add(p, 'departureAirport', 'originalTitle·flightAdminJson·ProductDeparture 출발공항·NCloud 가는편')
    if (optionalPriceMissing(p) || (!has(p.optionalToursStructured) && p.hasOptionalTours === true)) add(p, 'optionalTourPrice', 'optionalToursStructured[] 요금·설명 글')
    if (!has(p.highlightPointsRaw) && !has(p.highlightPoints)) add(p, 'keyPoints', keyPointsSourceLocation(p.originSource))
    const ic = itineraryCountryContradiction(p, fixAllItinCtx(opts?.cities))
    if (!String(p.country ?? '').trim() || !String(p.countryKey ?? '').trim()) {
      const e = fillEmptyCountry(p, fixAllItinCtx(opts?.cities))
      // 여러 나라로 읽히는 상품은 목록으로만 남긴다(목표 0 에서 뺌)
      if (e && e.data === null && e.why === 'multi_country') rows.push({ code: p.originCode, src: p.originSource, item: 'countryEmpty', at: 'multi_country(예외 목록) ' + JSON.stringify(e.countries) })
      else add(p, 'countryEmpty', 'Product.country·countryKey 빈 칸 — 일차 도시 나라 ' + JSON.stringify(e?.countries ?? {}))
    }
    const nb = niagaraBorderCountryMismatch(p, fixAllItinCtx(opts?.cities))
    if (nb) add(p, 'niagaraBorderCountry', '저장 나라 캐나다인데 캐나다를 가리킨 일차 없음(나이아가라 ' + nb.borderDays + '일은 미국·캐나다 양쪽) · 다른 나라 일차 ' + JSON.stringify(nb.days))
    // 캐나다 태그인데 일정 원문에 캐나다 근거 없음(캐나다에만 있는 말 기준 — 나이아가라 단독은 근거 아님, 사장님 12/12 17:00 「캐나다 안 뉴욕 카드」)
    // REGRESSION-FREEZE[niagara-border-1212]
    {
      const itin = itineraryAllText(p.schedule)
      if (itin.trim() && (p.countryTags ?? []).some((t) => t.countryKey === 'canada') && !canadaOnlyEvidenceTerm(itin)) add(p, 'canadaTagNoEvidence', '캐나다 나라 태그 · 일정 원문에 캐나다에만 있는 말 없음')
    }
    // 카드 도시가 도시가 아님(저장 cityKey 빈 칸·나라 이름 항목·사전 도시 아님) — 일정 원문 대표 도시로 고칠 수 있으면 cardCityNotCity, 원문에도 없으면 cardCityNoEvidence
    if ((p.travelScope ?? 'overseas') === 'overseas') {
      const ms = mainStayCityPlan(p)
      if (ms.need && ms.city) add(p, 'cardCityNotCity', 'cityKey ' + (p.cityKey ?? '(빈 칸)') + ' → 일정 대표 도시 ' + ms.city.label + '(' + ms.city.nights + '박)')
      else if (ms.need) add(p, 'cardCityNoEvidence', 'cityKey ' + (p.cityKey ?? '(빈 칸)') + ' · 일정 원문 일차에 묵는 사전 도시 없음')
    }
    // 나라가 묶음 이름이거나 저장 나라에서 묵지 않음(규칙 2·3)
    if ((p.travelScope ?? 'overseas') === 'overseas') {
      const cm = countryMainStayPlan(p)
      if (cm && cm.best !== p.countryKey) add(p, 'countryNotMainStay', (p.countryKey ?? '(빈 칸)') + (cm.decided ? ' → ' + cm.best : ' (판정 보류: 모르는 날이 뒤집을 수 있음)') + ' · ' + cm.evidence)
    }
    // 홍콩·마카오·중국 본토: 저장 나라가 일정 원문에서 가장 많이 묵는 곳과 다름
    if ((p.travelScope ?? 'overseas') === 'overseas') {
      const hm = hkMacauPlan(p)
      if (hm && hm.best !== hm.stored) add(p, 'hkMacauCountry', (p.countryKey ?? '(빈 칸)') + (hm.decided ? ' → ' + hm.best : ' (판정 보류: 모르는 날이 뒤집을 수 있음)') + ' · ' + hm.evidence)
    }
    // 제목 테마어(골프 등)인데 테마 태그 빈 칸 — 테마 메뉴에서 빠짐
    if (Array.isArray(p.sportsThemeTag) && p.sportsThemeTag.length === 0 && themeTagsFromTitle(p).length) add(p, 'themeTagMissing', '제목 테마어 ' + themeTagsFromTitle(p).join(',') + ' · sportsThemeTag 빈 칸')
    if (ic) add(p, 'countryContradictsItinerary', '일정 일차 도시(title·routeText·description) 나라 ' + JSON.stringify(ic.days) + ' vs 저장 ' + ic.wrong.join('+'))
    for (const f of planCountryNameFixes(p)) add(p, f.item, f.evidence)
    if (String(p.country ?? '').trim() === '터키') add(p, 'countryTurkey', "Product.country '터키' — 튀르키예로 통일(사장님 12/12 15:55)")
    const m = matchProductToOverseasNode(p as never)
    if (!m || m.scope === 'group') add(p, 'unclassified', 'matchProductToOverseasNode: ' + (m ? 'group ' + m.groupKey : 'null'))
    if (m && m.countryKey === 'austria') {
      const e = earlyMatchTitleListedMainCountry(p as never)
      if (e && e.countryKey !== 'austria') add(p, 'austriaMainCountry', '제목 첫 나라 ' + e.countryKey)
    }
  }
  const total = Object.fromEntries(AUDIT_ITEMS.map((k) => [k, Object.values(missing[k]).reduce((a, b) => a + b, 0)])) as AuditReport['total']
  return { products: products.length, missing, total, rows }
}

export function renderAuditMd(r: AuditReport, meta: { runAt: string }): string {
  const sups = [...new Set(AUDIT_ITEMS.flatMap((k) => Object.keys(r.missing[k])))].sort()
  const L = [`# fix-all-1212 전체 검사 — ${meta.runAt}`, '', `해외 상품 ${r.products}`, '', '| 항목 | 합계 | ' + sups.join(' | ') + ' |', '|---|---|' + sups.map(() => '---|').join('')]
  for (const k of AUDIT_ITEMS) L.push(`| ${k} | ${r.total[k]} | ` + sups.map((s) => String(r.missing[k][s] ?? 0)).join(' | ') + ' |')
  L.push('', '## 빈 상품(코드·확인한 원문 위치)', '', '| 항목 | 공급사 | 코드 | 원문 위치 |', '|---|---|---|---|')
  for (const x of r.rows) L.push(`| ${x.item} | ${x.src} | ${x.code} | ${x.at.replace(/\|/g, '/')} |`)
  return L.join('\n') + '\n'
}
