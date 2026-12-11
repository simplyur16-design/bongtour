import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { similarShelfAirportDisplay } from '@/app/components/detail/SimilarItineraryDetailShelf'

const src = (p: string) => readFileSync(p, 'utf8')

describe('여행사별 비교 디자인(similar-compare-design-1211)', () => {
  it('출발공항 표기 — 지방은 지방출발로 따로 보인다', () => {
    expect(similarShelfAirportDisplay('incheon')).toEqual({ label: '인천 출발', regional: false })
    expect(similarShelfAirportDisplay('daegu')).toEqual({ label: '대구 출발', regional: true })
    expect(similarShelfAirportDisplay('busan+daegu')).toEqual({ label: '부산(김해)·대구 출발', regional: true })
    expect(similarShelfAirportDisplay(null)).toBeNull()
  })

  it('버튼·모달 없이 펼친 표 — 주간 선택·여행사·박일·출발공항·가격·링크', () => {
    const s = src('app/components/detail/SimilarItineraryDetailShelf.tsx')
    expect(s).not.toContain('role="dialog"')
    expect(s).not.toContain('similar-itinerary-dialog-title')
    for (const t of ['data-similar-week', '출발 주간', '여행사', '박일', '출발공항', '1인 가격', 'card.href', 'weekPrices']) {
      expect(s).toContain(t)
    }
  })

  it('일정 위에 놓인다(묻히지 않게)', () => {
    const pkg = src('components/itinerary/ItineraryViewPackageMain.tsx')
    expect(pkg.indexOf('<SimilarItineraryDetailShelf')).toBeGreaterThan(0)
    expect(pkg.indexOf('<SimilarItineraryDetailShelf')).toBeLessThan(pkg.indexOf('package-day-tabs-bar'))
    for (const f of [
      'app/components/travel/verygood/VerygoodTravelProductDetail.tsx',
      'app/components/travel/verygood/VerygoodMobileProductDetail.tsx',
      'app/components/travel/ybtour/YbtourTravelProductDetail.tsx',
      'app/components/travel/ybtour/YbtourMobileProductDetail.tsx',
    ]) {
      const s = src(f)
      const at = s.indexOf('<SimilarItineraryDetailShelf')
      expect(at, f).toBeGreaterThan(0)
      expect(at, f).toBeLessThan(s.indexOf('일정 요약</h2>'))
    }
  })

  it('주간 가격은 이미 고른 저장 출발가를 주간으로 나눌 뿐(새 조회·외부 요청 없음)', () => {
    const lib = src('lib/similar-itinerary-detail-shelf.ts')
    expect(lib).toContain('const ws = compareWeekStartYmd(ymd)')
    expect(lib).toContain('weekPrices: [...byWeek.entries()]')
  })
})
