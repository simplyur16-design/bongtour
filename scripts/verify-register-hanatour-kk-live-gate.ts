/**
 * 하나투어 코타키나발루 AYP295 — 선택관광 chcStsng + imageKeyword live gate.
 * REGRESSION-FREEZE[hanatour-register-kk-live-gate]: manifest
 *
 * npx tsx scripts/verify-register-hanatour-kk-live-gate.ts
 */
import assert from 'node:assert/strict'
import './seq-gap-noop-for-live-gate'
import { augmentHanatourParsedWithDetailCollect } from '@/lib/hanatour-register-detail-collect'
import { buildRegisterAdminPreviewCardData } from '@/lib/register-admin-preview-card-build'
import { applyRegisterScheduleImageKeywordsForPreview } from '@/lib/register-schedule-image-keywords-preview'
import { parseOptionalTourNamesFromStructuredJson } from '@/lib/register-schedule-llm-image-keyword-fallback'
import { registerFlightCollectLooksComplete } from '@/lib/register-detail-collect-flight-apply'
import { extractEnglishPoiFromLabel, mapKoreanPoiSegment } from '@/lib/pexels-keyword'
import type { RegisterParsed } from '@/lib/register-llm-schema-hanatour'

const URL =
  'https://www.hanatour.com/trp/pkg/CHPC0PKG0200M200?pkgCd=AYP295260628AKY&prePage=major-products'

function countJsonRows(raw: string | null | undefined): number {
  if (!raw?.trim()) return 0
  try {
    const arr = JSON.parse(raw) as unknown
    return Array.isArray(arr) ? arr.length : 0
  } catch {
    return 0
  }
}

async function main() {
  const base: RegisterParsed = {
    originUrl: URL,
    hasOptionalTour: false,
    includedItems: ['[교통] 왕복항공권'],
    excludedItems: ['[식사] 식사비'],
    schedule: [
      {
        day: 1,
        title: '인천 - 국제공항',
        description: '인천 출발 코타키나발루 도착',
        routeText: '인천 - 코타키나발루',
        imageKeyword: 'Kota Kinabalu',
      },
      {
        day: 2,
        title: '아일랜드 투어 및 선셋 반딧불 투어',
        description: '스노클링과 반딧불 투어',
        routeText: '코타키나발루 - 아일랜드 투어 - 선셋 반딧불 투어',
        imageKeyword: 'Kota Kinabalu',
      },
      {
        day: 3,
        title: '전 일정 자유 시간',
        description: '전 일정 자유 시간으로 시내를 자유롭게 관광할 수 있습니다',
        routeText: '코타키나발루',
        imageKeyword: 'Kota Kinabalu',
      },
      {
        day: 4,
        title: '시내 관광 및 KK 스타라운지',
        description: '이슬람 사원 등 시내 관광',
        routeText: '코타키나발루 - 시내 관광 - KK 스타라운지',
        imageKeyword: 'Kota Kinabalu City Mosque',
      },
      {
        day: 5,
        title: '인천 국제공항 도착',
        description: '코타키나발루 출발 인천 도착',
        routeText: '코타키나발루 - 인천',
        imageKeyword: 'Kota Kinabalu',
      },
    ],
  } as RegisterParsed

  const parsed = await augmentHanatourParsedWithDetailCollect(base, { originUrl: URL })
  assert.ok(registerFlightCollectLooksComplete(parsed), 'hanatour flight: airline·편명·시간')
  assert.match(parsed.outboundFlightNo ?? '', /AK1624/i, 'hanatour outbound flight no')
  assert.match(parsed.inboundFlightNo ?? '', /AK1623/i, 'hanatour inbound flight no')
  const optN = countJsonRows(parsed.optionalToursStructured)
  assert.ok(optN >= 20, `hanatour optional rows >= 20 (got ${optN})`)
  assert.equal(parsed.hasOptionalTour, true)

  const scheduleInput = (base.schedule?.length ? base.schedule : parsed.schedule) ?? []
  const schedule = applyRegisterScheduleImageKeywordsForPreview(scheduleInput, {
    supplierKey: 'hanatour',
    productDestination: '말레이시아 코타키나발루',
    productTitle: parsed.title ?? '',
    optionalTourNames: parseOptionalTourNamesFromStructuredJson(parsed.optionalToursStructured),
  })
  const d3 = schedule.find((d) => d.day === 3)
  const d5 = schedule.find((d) => d.day === 5)
  const d2 = schedule.find((d) => d.day === 2)
  const d4 = schedule.find((d) => d.day === 4)
  // 사장님 12/7 00:57 기준(봉실장 13:09): 자유일 키워드는 선택관광 이름이 아니라 그날 일정 원문의 도시·나라에서만 만든다.
  // 이전 기대값: 선택관광 예시 키워드가 비어 있지 않음(Mantanani Island 등) → 지금: 선택관광 이름 미사용.
  // 도시만 있는 자유일은 여행 전체 중복 방지(공통 dedupe)로 빈 칸이 될 수 있고, 빈 칸은 사진 단계가 그날 도시로 채운다(city_landmark 후보).
  // 그래서 '비어 있지 않음' 대신 '비어 있거나 그날 도시(Kinabalu) 기반'이어야 한다.
  const d3kw = d3?.imageKeyword ?? ''
  assert.ok(d3kw === '' || /Kinabalu/i.test(d3kw), `day3 free-day keyword must be empty or city-based, got: ${d3kw}`)
  const optionalNames = parseOptionalTourNamesFromStructuredJson(parsed.optionalToursStructured)
  for (const name of optionalNames) {
    const mapped = extractEnglishPoiFromLabel(name) || mapKoreanPoiSegment(name)
    const kws = `${d3?.imageKeyword ?? ''} ${d3?.imageKeyword2 ?? ''}`.toLowerCase()
    assert.ok(!kws.includes(name.toLowerCase()), `day3 keyword must not contain optional tour name: ${name}`)
    if (mapped && !/kinabalu\s*$/i.test(mapped.trim()) && mapped.trim().toLowerCase() !== 'kota kinabalu') {
      assert.ok(!kws.includes(mapped.toLowerCase()), `day3 keyword must not use optional tour keyword: ${mapped}`)
    }
  }
  assert.ok((d5?.imageKeyword ?? '').length > 0, 'day5 return visit city')
  assert.match(d5?.imageKeyword ?? '', /Kinabalu/i, 'return day keeps Kota Kinabalu')
  assert.notEqual(d5?.imageKeyword, d4?.imageKeyword, 'return visit city is not the previous landmark')
  assert.ok((d2?.imageKeyword ?? '').length > 0, 'day2 kw1')
  assert.ok((d2?.imageKeyword2 ?? '').length > 0, 'day2 kw2')

  const card = buildRegisterAdminPreviewCardData({
    parsed: { ...parsed, schedule },
    productDraft: { title: parsed.title ?? '', duration: parsed.duration ?? '', priceFrom: 0 },
    schedule,
    originalBodyText: '',
    fieldIssues: [],
  })
  assert.ok(card.optionalTours.length >= 20, `preview optional rows >= 20 (got ${card.optionalTours.length})`)
  assert.ok(card.optionalTours.some((o) => /KK 스타 라운지/i.test(o.name)), 'KK 스타 라운지 in preview')

  console.log('OK hanatour AYP295 KK live gate', {
    airlineName: parsed.airlineName,
    outboundFlightNo: parsed.outboundFlightNo,
    inboundFlightNo: parsed.inboundFlightNo,
    optionalRows: optN,
    previewOptional: card.optionalTours.length,
    day2: { kw1: d2?.imageKeyword, kw2: d2?.imageKeyword2 },
    day3kw: d3?.imageKeyword,
  })
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
