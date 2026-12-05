import { describe, expect, it } from 'vitest'
import type { ResultItem } from '@/components/products/ProductResultsList'
import { COUNTRY_EVIDENCE_CASES } from '@/lib/overseas-country-evidence-cases.fixture'
import { computeGeoTextCountryKeys, dropCompoundWithoutCountryTextEvidence } from '@/lib/overseas-country-text-evidence'
import { filterOverseasHubCatalogByUrl } from '@/lib/overseas-hub-client-catalog-filter'
import { itineraryVisitHaystack, splitItineraryCityTokens } from '@/lib/overseas-itinerary-visit-text'

function evidence(slug: string): string[] {
  const c = COUNTRY_EVIDENCE_CASES[slug]!
  const visit = itineraryVisitHaystack(c.days.map(([day, city]) => ({ day, city })))
  return computeGeoTextCountryKeys(
    { title: c.title, originSource: 'x', primaryDestination: c.pd, destinationRaw: c.draw, primaryRegion: null },
    c.tags,
    visit,
  )
}

function catalogItem(slug: string): ResultItem {
  const c = COUNTRY_EVIDENCE_CASES[slug]!
  return {
    id: slug,
    slug,
    title: c.title,
    originSource: 'x',
    productType: null,
    countryTags: c.tags.map((k) => ({ countryKey: k, nodeKey: k })),
    cityTags: [],
    geoTextCountryKeys: evidence(slug),
  } as ResultItem
}

describe('itineraryVisitHaystack — 환승·경유 칸 제외', () => {
  it('splits route text and strips clock prefixes', () => {
    expect(splitItineraryCityTokens('09:55 인천 · 18:00 마드리드')).toEqual(['인천', '마드리드'])
    expect(splitItineraryCityTokens('이스탄불 - 마르세유 - 엑상프로방스')).toEqual(['이스탄불', '마르세유', '엑상프로방스'])
  })
  it('drops first/last day, day-2 leading cell and day N-1 trailing cell', () => {
    const days = [
      { day: 1, city: '인천 - 이스탄불' },
      { day: 2, city: '이스탄불 - 마르세유' },
      { day: 3, city: '엑상프로방스' },
      { day: 4, city: '시에나 - 이스탄불' },
      { day: 5, city: '이스탄불 - 인천' },
    ]
    const h = itineraryVisitHaystack(days)
    expect(h).toContain('마르세유')
    expect(h).toContain('엑상프로방스')
    expect(h).toContain('시에나')
    expect(h).not.toContain('이스탄불')
  })
  it('keeps a hub city that also has real sightseeing days', () => {
    const days = [
      { day: 1, city: '인천 - 이스탄불' },
      { day: 2, city: '이스탄불' },
      { day: 3, city: '이스탄불 - 카파도키아' },
      { day: 4, city: '카파도키아 - 인천' },
    ]
    expect(itineraryVisitHaystack(days)).toContain('이스탄불')
  })
  it('too-short or empty itinerary gives no evidence text', () => {
    expect(itineraryVisitHaystack([])).toBe('')
    expect(itineraryVisitHaystack([{ day: 1, city: 'a' }, { day: 2, city: 'b' }])).toBe('')
  })
})

describe('실제 판정 케이스 (일정 도시 근거)', () => {
  it('yb-0008 산티아고 순례길: 제목은 포르투갈이지만 스페인 12일 → 스페인 유지', () => {
    expect(evidence('pkg-yb-0008')).toEqual(expect.arrayContaining(['spain', 'portugal']))
  })
  it('hn-0026 쿠알라룸푸르: 태국·네덜란드·칠레 태그는 근거 없음 → 말레이시아만', () => {
    expect(evidence('pkg-hn-0026')).toEqual(['malaysia'])
  })
  it('UAE 환승 4건 + yb-0145: UAE는 근거에서 제외', () => {
    for (const s of ['pkg-ky-0006', 'pkg-lt-0103', 'pkg-vg-0012', 'pkg-yb-0034', 'pkg-yb-0145']) {
      expect(evidence(s)).not.toContain('united-arab-emirates')
    }
    expect(evidence('pkg-ky-0006')).toContain('greece')
    expect(evidence('pkg-lt-0103')).toContain('greece')
    expect(evidence('pkg-vg-0012')).toContain('tunisia')
    expect(evidence('pkg-yb-0034')).toContain('egypt')
  })
  it('yb-0145·yb-0160: 로마의 「스페인 계단」은 스페인 방문이 아님', () => {
    expect(evidence('pkg-yb-0145')).not.toContain('spain')
    expect(evidence('pkg-yb-0160')).not.toContain('spain')
    expect(evidence('pkg-yb-0160')).toEqual(expect.arrayContaining(['france', 'italy', 'switzerland']))
  })
  it('nl-0038: 밀라노는 입출국 허브 → 이탈리아 근거 없음, 스위스만', () => {
    expect(evidence('pkg-nl-0038')).toEqual(['switzerland'])
  })
  it('yb-0039: 하이델베르크·칼스루에 방문 → 독일 유지', () => {
    expect(evidence('pkg-yb-0039')).toEqual(expect.arrayContaining(['switzerland', 'germany']))
  })
})

describe('나라 페이지 목록 (클라이언트 필터가 서버 근거 필드로 판정)', () => {
  const all = Object.keys(COUNTRY_EVIDENCE_CASES).map(catalogItem)
  const ids = (q: string) =>
    filterOverseasHubCatalogByUrl(all, new URLSearchParams(q)).map((i) => i.id)
  it('스페인 페이지에 yb-0008 유지, 로마 스페인 계단 상품은 빠짐', () => {
    const out = ids('scope=overseas&region=europe-me&country=spain&menuGroup=spain-portugal')
    expect(out).toContain('pkg-yb-0008')
    expect(out).not.toContain('pkg-yb-0145')
    expect(out).not.toContain('pkg-yb-0160')
  })
  it('두바이·아부다비 페이지에서 환승 UAE 상품은 빠짐(결과가 비면 원본 유지 규칙)', () => {
    const kept = dropCompoundWithoutCountryTextEvidence(all, ['united-arab-emirates'])
    expect(kept.map((i) => i.id)).toEqual(all.map((i) => i.id)) // 전부 근거 없음 → 빈 페이지 방지로 원본 유지
    const mixed = [
      ...all,
      { id: 'dubai-real', countryTags: [{ countryKey: 'united-arab-emirates' }], geoTextCountryKeys: ['united-arab-emirates'] },
    ]
    expect(dropCompoundWithoutCountryTextEvidence(mixed, ['united-arab-emirates']).map((i) => i.id)).toEqual([
      'dubai-real',
    ])
  })
  it('태국 페이지에서 hn-0026 빠짐, 독일 페이지에 yb-0039 유지, 이탈리아 페이지에서 nl-0038 빠짐', () => {
    const th = [catalogItem('pkg-hn-0026'), { ...catalogItem('pkg-yb-0145'), id: 'thai-real', countryTags: [{ countryKey: 'thailand' }] } as ResultItem]
    expect(dropCompoundWithoutCountryTextEvidence(th, ['thailand']).map((i) => i.id)).toEqual(['thai-real'])
    expect(dropCompoundWithoutCountryTextEvidence(all, ['germany']).map((i) => i.id)).toContain('pkg-yb-0039')
    const it = [catalogItem('pkg-nl-0038'), catalogItem('pkg-yb-0160')]
    expect(dropCompoundWithoutCountryTextEvidence(it, ['italy']).map((i) => i.id)).toEqual(['pkg-yb-0160'])
  })
})
