import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { DetailBodyParseSnapshot } from '../lib/detail-body-parser-types'
import type { RegisterScheduleDay } from '../lib/register-llm-schema-hanatour'
import { applyRegisterScheduleImageKeywordsBySupplier } from '../lib/register-schedule-image-keywords-apply'

/** 하나투어 등록 경로(live) — routeText SSOT + 일정 장소 키워드. 상품명·제목·설명·LLM 키워드·schedule_section 본문은 읽지 않는다. */
const applyItineraryPlaceKeywordsToRows = <T extends Parameters<typeof applyRegisterScheduleImageKeywordsBySupplier>[0][number]>(rows: T[], opts: { productDestination?: string | null; [k: string]: unknown } = {}) =>
  applyRegisterScheduleImageKeywordsBySupplier(rows, { supplierKey: 'hanatour', productDestination: (opts.productDestination as string | null | undefined) ?? null })
import { polishHanatourScheduleRowsPreferDetailBody } from '../lib/parse-and-register-hanatour-schedule'

function mkScheduleRow(overrides: Partial<RegisterScheduleDay> = {}): RegisterScheduleDay {
  return {
    day: 4,
    title: '야리가다케',
    description: '야리가다케 등산 후 신호다카 온천',
    routeText: '야리가다케 - 신호다카 - 히라유',
    imageKeyword: 'Yarigatake',
    imageKeyword2: 'Shinhotaka Onsen',
    ...overrides,
  }
}

function mkDetailBody(scheduleText: string): DetailBodyParseSnapshot {
  return {
    normalizedRaw: scheduleText,
    sections: [{ type: 'schedule_section', text: scheduleText }],
    review: { required: [], warning: [], info: [] },
    sectionReview: {},
    flightStructured: {
      airlineName: null,
      outbound: {
        departureAirport: null,
        departureAirportCode: null,
        departureDate: null,
        departureTime: null,
        arrivalAirport: null,
        arrivalAirportCode: null,
        arrivalDate: null,
        arrivalTime: null,
        flightNo: null,
        durationText: null,
      },
      inbound: {
        departureAirport: null,
        departureAirportCode: null,
        departureDate: null,
        departureTime: null,
        arrivalAirport: null,
        arrivalAirportCode: null,
        arrivalDate: null,
        arrivalTime: null,
        flightNo: null,
        durationText: null,
      },
      rawFlightLines: [],
      reviewNeeded: false,
      reviewReasons: [],
    },
    hotelStructured: { rows: [], reviewNeeded: false, reviewReasons: [] },
    optionalToursStructured: {
      rows: [],
      optionalTourCountText: '',
      reviewNeeded: false,
      reviewReasons: [],
    },
    shoppingStructured: {
      rows: [],
      shoppingCountText: '',
      reviewNeeded: false,
      reviewReasons: [],
    },
    includedExcludedStructured: {
      includedItems: [],
      excludedItems: [],
      noteText: '',
      reviewNeeded: false,
      reviewReasons: [],
    },
    raw: {
      hotelPasteRaw: null,
      optionalToursPasteRaw: null,
      shoppingPasteRaw: null,
      flightRaw: null,
    },
  }
}

describe('polishHanatourScheduleRowsPreferDetailBody — 키워드는 만들지도 보존하지도 않는다', () => {
  const longDay4Body =
    '야리가다케 등산 후 신호다카 온천에서 휴식합니다. 알프스 산맥의 아름다운 풍경을 하루 종일 감상합니다.'

  it('detail body chunk>=36 — LLM 키워드(옛 보존 규칙 삭제)는 비우고 일정 장소는 등록 단계에서 채운다', () => {
    const row = mkScheduleRow()
    const detailBody = mkDetailBody(`4일차\n${longDay4Body}`)
    const out = polishHanatourScheduleRowsPreferDetailBody([row], detailBody)
    assert.equal(out[0]!.imageKeyword, '')
    assert.equal(out[0]!.imageKeyword2, null)
  })

  it('detail body 없음(chunk<36)도 같다', () => {
    const row = mkScheduleRow()
    const out = polishHanatourScheduleRowsPreferDetailBody([row], null)
    assert.equal(out[0]!.imageKeyword, '')
    assert.equal(out[0]!.imageKeyword2, null)
  })

  it('polish 뒤 등록 경로 — routeText 장소(야리가다케·신호다카)에서 키워드가 채워진다', () => {
    const row = mkScheduleRow()
    const detailBody = mkDetailBody(`4일차\n${longDay4Body}`)
    const polished = polishHanatourScheduleRowsPreferDetailBody([row], detailBody)
    const out = applyItineraryPlaceKeywordsToRows(polished, { productDestination: 'Japan' })
    assert.ok(String(out[0]!.imageKeyword ?? '').length > 0)
    assert.match(`${out[0]!.imageKeyword} ${out[0]!.imageKeyword2}`, /Yari|Shinhotaka/i)
  })
})
