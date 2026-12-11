/**
 * 02:00 정기 수집 안의 출발공항 채우기(한진) — 사장님 2026-12-11 20:30 「빈 칸 87개는 02:00 정기 수집 때 채워」.
 * 한진 가격 sweep(lib/hanjintour-price-sweep.ts)은 상품마다 상세 화면을 이미 열고, 그 화면이 받은 event-detail(가는편 출발공항 dpfcDprtArptCd)이
 * 화면 원문(raw.network)에 들어 있다. 그 원문을 **추가 요청 없이** 같은 채우기 함수(planDepartureAirport → processDepartureAirportProduct)에 넘긴다.
 *  - 출발공항 칸이 빈 상품에만, 원문에 공항이 적혀 있을 때만(인천 짐작 0). 쓰기 전 NCloud 백업(`departure-airport-fill-1211/0200-<날짜>/backup/`), 트랜잭션 안 재확인·행 수 1 확인.
 *  - 실패해도 가격 수집은 영향 0(삼킴). 공급사 요청·삭제·제목·가격 변경 0.
 * REGRESSION-FREEZE[departure-airport-fill-1211]: manifest
 */
import type { PrismaClient } from '@prisma/client'
import { liveDepartureAirportFillDeps } from '@/lib/departure-airport-fill-1211-tick'
import { processDepartureAirportProduct, type DepFillResult } from '@/lib/departure-airport-fill-1211'
import { SUPPLIER7_ADAPTERS } from '@/lib/register-supplier7-raw'
import { normalizeSupplier7Raw } from '@/lib/register-supplier7-raw'
import type { Supplier7 } from '@/lib/register-supplier7-fill'

const INLINE_KEY = 'inline:window-raw'

/** 방금 받은 화면 원문(rawJson)으로 그 상품의 빈 출발공항 칸을 채운다. 결과를 돌려주고 예외는 던지지 않는다 */
export async function fillDepartureAirportFromWindowRaw(
  prisma: PrismaClient,
  ref: { id: string; originSource: Supplier7; originCode: string },
  rawJson: unknown,
  now: Date = new Date(),
): Promise<DepFillResult | null> {
  try {
    const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
    const prefix = `departure-airport-fill-1211/0200-${new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10)}`
    const put = (key: string, v: unknown) =>
      uploadStorageObjectPrivate({ objectKey: `${prefix}/${key}`, body: Buffer.from(JSON.stringify(v), 'utf8'), contentType: 'application/json; charset=utf-8' })
    const base = liveDepartureAirportFillDeps(prisma, put)
    const deps = {
      ...base,
      hasAdapter: (s: Supplier7) => SUPPLIER7_ADAPTERS.has(s),
      listRaw: async () => new Map<string, string[]>(),
      readRaw: async () => rawJson,
      normalizeRaw: normalizeSupplier7Raw,
    }
    return await processDepartureAirportProduct(deps, ref, new Map([[ref.originSource, new Map([[ref.originCode, [INLINE_KEY]]])]]))
  } catch (e) {
    console.warn('[departure-airport-fill-1211:0200] skip', e instanceof Error ? e.name : 'error')
    return null
  }
}
