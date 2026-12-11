/** REGRESSION-FREEZE[ybtour-register-taiwan-live-gate] (실서버 → 녹화 재생 대체)
 *
 * ybtour 대만 CIP1107 — tour-detail 선택관광·shopInfo 쇼핑 + 미리보기 gate, 저장 원문(fixture) 재생판.
 * 기존 scripts/verify-register-ybtour-taiwan-live-gate.ts 와 입력·단언이 같다(공급사 실서버 호출만 fixture 재생으로 바꿈).
 * 사장님 2026-12-06 21:23 「실서버 호출은 저장 원문 테스트로 바꿔」, 봉실장 21:38 (a) 단언 유지.
 * fixture: scripts/fixtures/ybtour-cip1107-taiwan-gate/exchanges.json (scripts/record-ybtour-taiwan-gate-fixture.ts 로 1회 녹화)
 *
 * npx tsx scripts/verify-register-ybtour-taiwan-fixture-gate.ts
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { augmentYbtourParsedWithDetailCollect } from '@/lib/ybtour-register-detail-collect'
import { buildRegisterAdminPreviewCardData } from '@/lib/register-admin-preview-card-build'
import { registerFlightCollectLooksComplete } from '@/lib/register-detail-collect-flight-apply'
import type { RegisterParsed } from '@/lib/register-llm-schema-ybtour'
import { createReplayFetch, type SupplierFixtureFile } from '@/lib/test-support/supplier-fetch-recording'

export const YBTOUR_TAIWAN_GATE_URL =
  'https://prdt.ybtour.co.kr/product/detailPackage?menu=PKG&dspSid=AADC003&evCd=CIP1107-260624ZE00'
export const YBTOUR_TAIWAN_GATE_FIXTURE = path.join(
  process.cwd(),
  'scripts/fixtures/ybtour-cip1107-taiwan-gate/exchanges.json',
)

function countJsonRows(raw: string | null | undefined): number {
  if (!raw?.trim()) return 0
  try {
    const arr = JSON.parse(raw) as unknown
    return Array.isArray(arr) ? arr.length : 0
  } catch {
    return 0
  }
}

export function ybtourTaiwanGateBase(): RegisterParsed {
  return {
    originUrl: YBTOUR_TAIWAN_GATE_URL,
    title: '대만 3일 #천등날리기 #핵심관광지 #ZE #인천출발',
    hasOptionalTour: false,
    hasShopping: false,
    shoppingVisitCount: 0,
    shoppingSummaryText: '쇼핑 없음',
    includedItems: ['왕복 항공료'],
    excludedItems: ['가이드/기사 경비'],
    detailBodyStructured: {
      normalizedRaw: '선택관광 없음\n쇼핑 없음',
    },
  } as RegisterParsed
}

/** 기존 live gate 와 같은 단언 (A1~A13, PR 본문 대응표) */
export async function runYbtourTaiwanGateAssertions() {
  const parsed = await augmentYbtourParsedWithDetailCollect(ybtourTaiwanGateBase(), { originUrl: YBTOUR_TAIWAN_GATE_URL })
  assert.ok(registerFlightCollectLooksComplete(parsed), 'ybtour flight: airline·편명·시간') // A1
  assert.ok(parsed.airlineName?.trim(), 'ybtour airline name') // A2
  assert.ok(parsed.outboundFlightNo?.trim(), 'ybtour outbound flight no') // A3
  assert.ok(parsed.inboundFlightNo?.trim(), 'ybtour inbound flight no') // A4
  const optN = countJsonRows(parsed.optionalToursStructured)
  const shopN = countJsonRows(parsed.shoppingStops)
  assert.ok(optN >= 2, `ybtour optional rows >= 2 (got ${optN})`) // A5
  assert.ok(shopN >= 2, `ybtour shopping rows >= 2 (got ${shopN})`) // A6
  assert.equal(parsed.hasOptionalTour, true) // A7
  assert.ok((parsed.shoppingVisitCount ?? 0) >= 2, `shopping visit count >= 2 (got ${parsed.shoppingVisitCount})`) // A8

  const card = buildRegisterAdminPreviewCardData({
    parsed,
    productDraft: { title: parsed.title ?? '', duration: parsed.duration ?? '', priceFrom: 0 },
    schedule: parsed.schedule ?? [],
    originalBodyText: '',
    fieldIssues: [],
  })
  assert.ok(card.optionalTours.length >= 2, `preview optional >= 2 (got ${card.optionalTours.length})`) // A9
  assert.ok(card.shoppingItems.length >= 2, `preview shopping >= 2 (got ${card.shoppingItems.length})`) // A10
  assert.ok(card.optionalTours.some((o) => /101|빌딩/i.test(o.name)), '101 빌딩 optional in preview') // A11
  assert.ok(card.shoppingItems.some((s) => /파인애플|과자/i.test(s.itemName)), '파인애플 shopping in preview') // A12
  return { parsed, card, optN, shopN }
}

async function main() {
  const fixture = JSON.parse(readFileSync(YBTOUR_TAIWAN_GATE_FIXTURE, 'utf8')) as SupplierFixtureFile
  assert.ok(fixture.exchanges.length > 0, 'fixture exchanges') // A13: 원문이 있어야 함(빈 fixture 로 통과 금지)
  const original = globalThis.fetch
  const replay = createReplayFetch(fixture, original.bind(globalThis))
  globalThis.fetch = replay.fetch
  try {
    const { parsed, card, optN, shopN } = await runYbtourTaiwanGateAssertions()
    assert.ok(replay.served().length > 0, 'replay served supplier responses') // A13
    console.log('OK ybtour CIP1107 Taiwan fixture gate', {
      airlineName: parsed.airlineName,
      outboundFlightNo: parsed.outboundFlightNo,
      inboundFlightNo: parsed.inboundFlightNo,
      optionalRows: optN,
      shoppingRows: shopN,
      previewOptional: card.optionalTours.length,
      previewShopping: card.shoppingItems.length,
      servedFromFixture: replay.served().length,
    })
  } finally {
    globalThis.fetch = original
  }
}

if (process.argv[1] && /verify-register-ybtour-taiwan-fixture-gate/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
