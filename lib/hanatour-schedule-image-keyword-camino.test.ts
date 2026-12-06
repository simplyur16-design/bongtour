import { describe, expect, it } from 'vitest'
import { applyRegisterScheduleImageKeywordsBySupplier } from '@/lib/register-schedule-image-keywords-apply'
import { splitRouteTextPlaceSegments } from '@/lib/register-schedule-llm-image-keyword-fallback'

/** 하나투어 등록 경로 — routeText SSOT + 일정 장소 키워드(상품명·제목·설명 미사용) */
const applyHanatourRows = <T extends Parameters<typeof applyRegisterScheduleImageKeywordsBySupplier>[0][number]>(rows: T[], opts: { productDestination?: string | null } = {}) =>
  applyRegisterScheduleImageKeywordsBySupplier(rows, { supplierKey: 'hanatour', productDestination: opts.productDestination ?? null })

describe('splitRouteTextPlaceSegments', () => {
  it('splits comma and hyphen separators', () => {
    expect(splitRouteTextPlaceSegments('마드리드, 루고')).toEqual(['마드리드', '루고'])
    expect(splitRouteTextPlaceSegments('루고 - 사리아 - 포르토마린')).toEqual([
      '루고',
      '사리아',
      '포르토마린',
    ])
  })
})

describe('applyItineraryPlaceKeywordsToRows — 스페인 순례(Camino)', () => {
  const spainOpts = { productDestination: '스페인' }

  it('쉼표·하이픈 한글 routeText에서 Madrid/Lugo/Sarria/Portomarin 추론', () => {
    const rows = [
      {
        day: 1,
        title: '인천 출발',
        description: '인천국제공항 출발',
        routeText: '인천',
        imageKeyword: '',
        imageKeyword2: null,
      },
      {
        day: 2,
        title: '마드리드·루고',
        description: '마드리드 도착 후 루고 이동',
        routeText: '마드리드, 루고',
        imageKeyword: '',
        imageKeyword2: null,
      },
      {
        day: 3,
        title: '순례 도보',
        description: '사리아 구간 트레킹',
        routeText: '루고 - 사리아 - 포르토마린',
        imageKeyword: '',
        imageKeyword2: null,
      },
      {
        day: 4,
        title: '순례 도보',
        description: '팔라스 데 레이 방향',
        routeText: '루고 - 포르토마린 - 팔레스데레이',
        imageKeyword: '',
        imageKeyword2: null,
      },
    ]
    const out = applyHanatourRows(rows, spainOpts)
    // 옛 단독 함수(hanatour-schedule-image-keyword.ts, 삭제)는 live 경로에서 route-text SSOT가 먼저 채운 값에 덮여 쓰이지 않았다.
    // 삭제 전 main에서 같은 입력의 live 경로 출력과 이 값이 같음을 확인(PR 본문 매핑표).
    expect(out.map((r) => [r.day, r.imageKeyword, r.imageKeyword2])).toEqual([
      [1, 'Madrid', null],
      [2, 'Prado Museum Madrid', 'Royal Palace Madrid'],
      [3, 'Santiago de Compostela Cathedral', 'Camino de Santiago pilgrimage path'],
      [4, 'Lugo', null],
    ])
    expect(out[3]!.imageKeyword).not.toBe('Spain')
  })
})
