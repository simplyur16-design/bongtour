/**
 * 국내 상품 저장 게이트 — 공급사 등록 흐름(하나·모두·노랑·참좋은·롯데·교원·내일)·한진·파싱 등록 API가
 * Product create/update 직전에 부른다. 판정은 lib/register-ingest-reject-domestic-korea.ts 한 곳(detectDomesticKoreaProduct).
 * REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 국내 상품은 저장 자체를 하지 않는다(사장님 2026-12-01 21:43) — manifest
 */
import { NextResponse } from 'next/server'
import {
  detectDomesticKoreaProductWriteData,
  REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON,
  type DomesticKoreaDecision,
  type DomesticKoreaProductSignals,
} from '@/lib/register-ingest-reject-domestic-korea'

export const REGISTER_DOMESTIC_KOREA_SAVE_BLOCK_CODE = 'DOMESTIC_KOREA_REJECTED' as const

/** 국내면 판정 결과, 해외면 null */
export function registerDomesticKoreaSaveBlock(
  data: Record<string, unknown>,
  extra?: Pick<DomesticKoreaProductSignals, 'flightLegs' | 'routeSegments' | 'originCode'>,
): DomesticKoreaDecision | null {
  const d = detectDomesticKoreaProductWriteData(data, extra)
  if (!d.domestic) return null
  console.error(
    '[register-domestic-korea-save-gate]',
    REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON,
    d.reason,
    String(data.originSource ?? ''),
    String(extra?.originCode ?? data.originCode ?? ''),
    String(data.title ?? '').slice(0, 80),
  )
  return d
}

/** 등록 흐름용: 국내면 422 응답(error=domestic_korea_rejected → 수집 루프가 domestic 스킵으로 센다), 해외면 null */
export function registerDomesticKoreaSaveGateResponse(
  data: Record<string, unknown>,
  extra?: Pick<DomesticKoreaProductSignals, 'flightLegs' | 'routeSegments' | 'originCode'>,
): NextResponse | null {
  const d = registerDomesticKoreaSaveBlock(data, extra)
  if (!d) return null
  return NextResponse.json(
    {
      success: false,
      code: REGISTER_DOMESTIC_KOREA_SAVE_BLOCK_CODE,
      error: REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON,
      domesticReason: d.reason,
    },
    { status: 422 },
  )
}
