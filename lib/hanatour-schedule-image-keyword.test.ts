import { describe, expect, it } from 'vitest'
import { applyRegisterScheduleImageKeywordsBySupplier } from '@/lib/register-schedule-image-keywords-apply'

/** 하나투어 등록 경로 — routeText SSOT + 일정 장소 키워드(상품명·제목·설명 미사용) */
const applyHanatourRows = <T extends Parameters<typeof applyRegisterScheduleImageKeywordsBySupplier>[0][number]>(rows: T[], opts: { productDestination?: string | null } = {}) =>
  applyRegisterScheduleImageKeywordsBySupplier(rows, { supplierKey: 'hanatour', productDestination: opts.productDestination ?? null })

describe('applyItineraryPlaceKeywordsToRows — routeText 일차 슬롯', () => {
  const uaeOpts = { productDestination: 'UAE' }

  it('routeText a→g 순서 + 일차 슬롯 — 1일 kw1·귀국(N-1 routeText)', () => {
    const out = applyHanatourRows(
      [
        { day: 1, routeText: 'Incheon - Dubai', imageKeyword: '', imageKeyword2: null },
        {
          day: 2,
          routeText: 'Dubai - Burj Khalifa - Dubai Mall',
          imageKeyword: '',
          imageKeyword2: null,
        },
        { day: 3, routeText: 'Dubai - Incheon', imageKeyword: '', imageKeyword2: null },
      ],
      uaeOpts,
    )
    expect(out[0]!.imageKeyword).toBeTruthy()
    expect(out[0]!.imageKeyword2).toBeNull()
    expect(out[1]!.imageKeyword).toBeTruthy()
    // 귀국 Dubai - Incheon — 당일 방문도시 soft-dup (reconcile이 빈칸으로 지우면 안 됨)
    expect(out[2]!.imageKeyword).toMatch(/Dubai|Burj|Mall/i)
    expect(out[2]!.imageKeyword2).toBeNull()
  })
})
