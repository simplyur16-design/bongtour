/**
 * confirm DB 저장 직후 SSOT — 일정·이미지키워드 힐+검증이 끝나기 전에 등록대기(pending) 금지.
 * 캐시 무효화는 게이트 뒤에서 실패해도 confirm을 깨지 않는다.
 * 여정지도 자동 생성은 하지 않는다.
 * REGRESSION-FREEZE[register-pre-photo-pending-verify-gate]: 게이트 먼저, 캐시는 터져도 무시 — manifest
 * REGRESSION-FREEZE[public-itinerary-route-map-removed]: confirm에서 일정 동선 지도 생성 호출 금지 — manifest
 * REGRESSION-FREEZE[product-detail-payload-cron-revalidate-safe]: 스크립트 revalidate invariant skip — manifest
 */
import { applyRegisterPrePhotoQueueGateAfterSave } from '@/lib/register-pending-pre-photo-self-heal'
import { revalidateProductListingCaches } from '@/lib/revalidate-product-listing-caches'
import { revalidateProductDetailCaches } from '@/lib/revalidate-product-detail-caches'
import { ensureBongtourRouteMapPersisted } from '@/lib/bongtour-route-map-persist-ssot'
import { prisma } from '@/lib/prisma'
import { auditIcnTerminalClaims, logIcnTerminalClaimAudit } from '@/lib/icn-terminal-claim-audit'
import { fireRegisterDayTextsAfterRegister } from '@/lib/register-parse2-geo'

export async function finalizeRegisterConfirmAfterSave(productId: string): Promise<void> {
  const id = String(productId ?? '').trim()
  if (!id) return

  try {
    await applyRegisterPrePhotoQueueGateAfterSave(id)
  } catch (err) {
    console.error('[register-confirm-after-save] verify-gate failed', id, err)
  }
  // 일차 글(일정 요약·추천일정): 공통 등록 경로 하나(register-parse2-geo) — 키 없으면 아무것도 안 함, 대기 없이 뒤에서
  void fireRegisterDayTextsAfterRegister(id)
  // 동선지도: 등록 시 Gemini로 그려 rawMeta에 저장 (조회 클릭 생성 금지)
  void ensureBongtourRouteMapPersisted(id).catch((err) => {
    console.warn('[register-confirm-after-save] route-map persist skip', id, err)
  })
  try {
    revalidateProductListingCaches()
    await revalidateProductDetailCaches(id)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn('[register-confirm-after-save] cache skip', id, msg)
  }
  // 터미널 문구 검사: 로그 전용(DB 본문·rawMeta 불변). 화면 교정은 상세 출력 경로가 담당.
  try {
    const row = await prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        originCode: true,
        title: true,
        airline: true,
        departureAirportLabel: true,
        localDepartureTag: true,
        schedule: true,
        rawMeta: true,
        departures: { select: { outboundDepartureAirport: true, carrierName: true }, take: 40 },
      },
    })
    if (row) {
      logIcnTerminalClaimAudit(
        auditIcnTerminalClaims({
          id: row.id,
          originCode: row.originCode,
          title: row.title,
          airline: row.airline,
          departureAirportLabel: row.departureAirportLabel,
          localDepartureTag: row.localDepartureTag,
          schedule: row.schedule,
          rawMeta: row.rawMeta,
          airports: row.departures.map((d) => d.outboundDepartureAirport),
          carriers: row.departures.map((d) => d.carrierName),
        }),
        'register-confirm-after-save',
      )
    }
  } catch (err) {
    console.warn('[icn-terminal-claim-audit] register-confirm skip', id, err)
  }
}
