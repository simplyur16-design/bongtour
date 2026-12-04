/**
 * 지역분류 재발 방지 — 분류 데이터·로직이 서로 어긋나 같은 지역이 둘로 쪼개지거나(오키나와 / 오키나와 본섬),
 * 메뉴에 없는 이름의 섹션이 생기거나, 별칭이 겹치는 일을 빌드·테스트 단계에서 잡는다. (DB·네트워크 불필요)
 * 사장님 12/04 11:23 「메가메뉴 지금 몇번을 수정하니」: 수정 이력은 pending-heal/../region-tree/region-1204.md 참고.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createOverseasBrowseGeoResolver } from '@/lib/overseas-browse-geo-fields'
import {
  isMegaMenuRegionCityGroupTabId,
  megaMenuGroupToDisplayLabel,
  resolveOverseasHubMegaSubgroupDisplayLabel,
  resolveOverseasMegaMenuSubgroupLabelFromCountryRow,
} from '@/lib/overseas-mega-region-city-group'
import { OVERSEAS_LOCATION_TREE_DATA } from '@/lib/overseas-location-tree.data'
import { MEGA_MENU_TAB_DEFINITIONS } from '@/lib/mega-menu-regions.data'
import type { OverseasProductMatchInput } from '@/lib/match-overseas-product'

function input(over: Partial<OverseasProductMatchInput> & { title: string }): OverseasProductMatchInput {
  return {
    originSource: 'hanatour',
    primaryDestination: null,
    destinationRaw: null,
    destination: null,
    primaryRegion: null,
    country: null,
    city: null,
    countryKey: null,
    continentKey: null,
    cityKey: null,
    nodeKey: null,
    countryTags: [],
    cityTags: [],
    ...over,
  }
}

/** 실제 사고 재현: 같은 (cityKey·countryKey·nodeKey·primaryDestination)인데 제목·태그가 다른 상품들 */
const OKINAWA: OverseasProductMatchInput[] = [
  input({
    title: '오키나와 4일 #TW좌석확보 #4인이상출발 #갓성비추천 #비치리조트',
    primaryDestination: '오키나와',
    destinationRaw: '오키나와',
    destination: '오키나와',
    country: '일본',
    city: '오키나와 본섬',
    countryKey: 'japan',
    continentKey: 'northeast-asia',
    cityKey: 'okinawa-main',
    nodeKey: 'okinawa-main',
    countryTags: [{ countryKey: 'japan', nodeKey: 'okinawa-main' }],
    cityTags: [{ cityKey: 'okinawa-main' }, { cityKey: 'naha' }],
  }),
  input({
    title: '[최저가도전] 오키나와 3일 (핫플카페/나하숙박/필수코스)',
    originSource: 'modetour',
    primaryDestination: '오키나와',
    destinationRaw: '부산, 오키나와, 우미카지테라스, 슈리성',
    destination: '오키나와',
    country: '일본',
    city: '오키나와 본섬',
    countryKey: 'japan',
    continentKey: 'northeast-asia',
    cityKey: 'okinawa-main',
    nodeKey: 'okinawa-main',
    countryTags: [{ countryKey: 'japan', nodeKey: 'okinawa-main' }],
    cityTags: [{ cityKey: 'okinawa-main' }],
  }),
  input({
    title: '오키나와 자유 4일 #나하↔차탄 왕복',
    primaryDestination: '오키나와',
    destinationRaw: '오키나와',
    destination: '오키나와',
    country: '일본',
    city: '오키나와 본섬',
    countryKey: 'japan',
    continentKey: 'northeast-asia',
    cityKey: 'okinawa-main',
    nodeKey: 'okinawa-main',
    countryTags: [{ countryKey: 'japan', nodeKey: 'okinawa-main' }],
    cityTags: [{ cityKey: 'okinawa-main' }, { cityKey: 'miyakojima' }, { cityKey: 'ishigaki' }, { cityKey: 'naha' }],
  }),
]

const SYDNEY: OverseasProductMatchInput[] = [
  input({
    title: '시드니 7일 #세미패키지 #자유일정 포함',
    originSource: 'ybtour',
    primaryDestination: '호주/뉴질랜드',
    destinationRaw: '호주/뉴질랜드',
    destination: '호주/뉴질랜드',
    country: '호주',
    city: '시드니',
    countryKey: 'australia',
    continentKey: 'oceania',
    cityKey: 'sydney',
    nodeKey: 'sydney',
    countryTags: [{ countryKey: 'australia', nodeKey: 'sydney' }],
    cityTags: [{ cityKey: 'sydney' }],
  }),
  input({
    title: '시드니/뉴캐슬/포트스테판 7일 #사막투어',
    originSource: 'ybtour',
    primaryDestination: '호주/뉴질랜드',
    destinationRaw: '호주/뉴질랜드',
    destination: '호주/뉴질랜드',
    country: '호주',
    city: '시드니',
    countryKey: 'australia',
    continentKey: 'oceania',
    cityKey: 'sydney',
    nodeKey: 'sydney',
    countryTags: [{ countryKey: 'australia', nodeKey: 'sydney' }],
    cityTags: [{ cityKey: 'sydney' }],
  }),
]

function menuLabels(tabId: string): string[] {
  const tab = MEGA_MENU_TAB_DEFINITIONS.find((t) => t.id === tabId)
  return (tab?.groups ?? []).map((g) => megaMenuGroupToDisplayLabel(tabId, g.countryLabel))
}

function finalSection(input_: OverseasProductMatchInput, resolver: ReturnType<typeof createOverseasBrowseGeoResolver>) {
  const g = resolver(input_, [], null)
  const tab = g.browseMegaRegionTabId
  const label =
    tab && isMegaMenuRegionCityGroupTabId(tab)
      ? resolveOverseasHubMegaSubgroupDisplayLabel(
          { browseMegaSubgroupLabel: g.browseMegaSubgroupLabel, countryRowLabel: g.countryRowLabel },
          tab,
        )
      : null
  return { tab, label, g }
}

describe('지역분류 — 같은 지역은 같은 섹션 (처리 순서 무관)', () => {
  it('오키나와 3건이 한 섹션(오키나와)에 모인다 — 순서를 바꿔도 동일', () => {
    const fwd = createOverseasBrowseGeoResolver()
    const rev = createOverseasBrowseGeoResolver()
    const a = OKINAWA.map((p) => finalSection(p, fwd))
    const b = [...OKINAWA].reverse().map((p) => finalSection(p, rev)).reverse()
    expect(a.map((x) => x.label)).toEqual(['오키나와', '오키나와', '오키나와'])
    expect(b.map((x) => [x.tab, x.label, x.g.countryRowLabel, x.g.overseasBucket])).toEqual(
      a.map((x) => [x.tab, x.label, x.g.countryRowLabel, x.g.overseasBucket]),
    )
  })

  it('시드니 2건이 호주/뉴질랜드 섹션에 모인다(메뉴에 없는 「시드니」 섹션 금지)', () => {
    const r = createOverseasBrowseGeoResolver()
    const out = SYDNEY.map((p) => finalSection(p, r))
    expect(out.map((x) => x.label)).toEqual(['호주/뉴질랜드', '호주/뉴질랜드'])
  })

  it('허브 섹션 이름은 항상 그 탭의 메가메뉴 중분류 이름이다', () => {
    const r = createOverseasBrowseGeoResolver()
    for (const p of [...OKINAWA, ...SYDNEY]) {
      const { tab, label } = finalSection(p, r)
      expect(tab).toBeTruthy()
      expect(menuLabels(tab!)).toContain(label)
    }
  })

  it('같은 입력을 여러 번 넣어도 결과가 같다(캐시가 결과를 바꾸지 않는다)', () => {
    const r = createOverseasBrowseGeoResolver()
    const first = r(OKINAWA[0]!, [], null)
    const again = r(OKINAWA[0]!, [], null)
    expect(again).toEqual(first)
  })
})

/**
 * 위치 트리 leaf 라벨(= browse countryRowLabel) 중 메가메뉴 중분류로 못 찾는 것.
 * 새 leaf 를 트리에 추가하면서 메뉴 이름을 맞추지 않으면 이 테스트가 실패한다 → 메뉴에 도시를 넣거나,
 * 의도적으로 메뉴 밖이면 여기에 사유와 함께 추가(문과장 검수).
 */
const UNMAPPED_TREE_LABELS_ALLOWED = new Set<string>([
  '부탄', // 메뉴에 부탄 없음(인도·네팔 묶음 아래 leaf 없음)
  '동남아 다국가 · 연계', // 다국가 묶음 — 메뉴 열 없음
  '불교 성지순례',
  '간토(관동)', // country 라벨(권역 전체) — 상품 row 로는 쓰이지 않음
  '간사이(관서)',
  '시코쿠 · 주고쿠', // 메뉴 그룹명은 「주고쿠-시코쿠」
  '오카야마', // 메뉴에 오카야마 도시 없음
  '중부 · 호쿠리쿠 · 알펜루트', // 메뉴 그룹명은 「추부」
  '도호쿠(동북)',
  '일본(선박 연계)',
  '대마도', // 메뉴에 대마도 없음 — 현재 허브에서 「대마도」 섹션이 따로 뜸(보고서 §조치 필요)
  '유럽 성지순례',
  '미국 서부', // 미주 탭 그룹명은 「미서부」
  '미국 동부',
  '미국 중남부 · 플로리다',
  '댈러스 · 휴스턴 · 뉴올리언스',
  '올랜도 · 마이애미',
])

describe('지역분류 — 위치 트리 라벨이 메가메뉴 중분류로 연결된다', () => {
  it('트리 leaf/국가 라벨은 어느 탭에서든 중분류를 찾거나, 허용 목록(사유 명시)에 있어야 한다', () => {
    const tabs = MEGA_MENU_TAB_DEFINITIONS.filter((t) => isMegaMenuRegionCityGroupTabId(t.id)).map((t) => t.id)
    const unmapped: string[] = []
    for (const g of OVERSEAS_LOCATION_TREE_DATA) {
      for (const c of g.countries) {
        for (const label of [c.countryLabel, ...c.children.map((l) => l.nodeLabel)]) {
          const hit = tabs.some((t) => resolveOverseasMegaMenuSubgroupLabelFromCountryRow(t, label))
          if (!hit && !UNMAPPED_TREE_LABELS_ALLOWED.has(label)) unmapped.push(`${g.groupKey}/${c.countryKey}: ${label}`)
        }
      }
    }
    expect(unmapped).toEqual([])
  })

  it('오키나와 본섬·시드니·코트다쥐르·시칠리아·골드코스트는 반드시 연결된다(이번 사고 재발 방지)', () => {
    expect(resolveOverseasMegaMenuSubgroupLabelFromCountryRow('japan', '오키나와 본섬')).toBe('오키나와')
    expect(resolveOverseasMegaMenuSubgroupLabelFromCountryRow('oceania', '시드니')).toBe('호주/뉴질랜드')
    expect(resolveOverseasMegaMenuSubgroupLabelFromCountryRow('oceania', '골드코스트')).toBe('호주/뉴질랜드')
    expect(resolveOverseasMegaMenuSubgroupLabelFromCountryRow('europe-me', '코트다쥐르')).toBe('서유럽')
    expect(resolveOverseasMegaMenuSubgroupLabelFromCountryRow('europe-me', '시칠리아')).toBe('서유럽')
  })
})

/**
 * 위치 트리에서 서로 다른 leaf 둘 이상이 같은 별칭을 가진 경우(= 어느 leaf 로 분류될지 모호).
 * 새 겹침이 생기면 실패 → 별칭을 고치거나 여기에 사유와 함께 추가.
 */
const LEAF_ALIAS_OVERLAP_ALLOWED: Record<string, string> = {
  벳부: '벳부·유후인 묶음 leaf 와 오이타 leaf 가 공유(같은 규슈)',
  시모노세키: '기타큐슈·야마구치 leaf 와 시모노세키 leaf 가 공유(규슈/주고쿠 경계)',
  니스: '프랑스 일반(fr) leaf 와 코트다쥐르 leaf 가 공유(같은 서유럽)',
  모나코: '코트다쥐르 leaf 와 모나코 국가가 공유(같은 서유럽)',
  monaco: '코트다쥐르 leaf 와 모나코 국가가 공유(같은 서유럽)',
}

describe('지역분류 — 위치 트리 별칭 겹침', () => {
  it('서로 다른 leaf 가 같은 별칭을 갖는 경우는 허용 목록뿐이다', () => {
    const byToken = new Map<string, Set<string>>()
    for (const g of OVERSEAS_LOCATION_TREE_DATA) {
      for (const c of g.countries) {
        for (const l of c.children) {
          const path = `${c.countryKey}/${l.nodeKey}`
          for (const raw of [l.nodeLabel, ...(l.aliases ?? []), ...(l.supplierKeywords ?? []), ...(l.supplierOnlyLabels ?? [])]) {
            const t = raw.trim().toLowerCase()
            if (!t) continue
            if (!byToken.has(t)) byToken.set(t, new Set())
            byToken.get(t)!.add(path)
          }
        }
      }
    }
    const overlaps = [...byToken.entries()].filter(([, s]) => s.size > 1).map(([t]) => t)
    const unexpected = overlaps.filter((t) => !(t in LEAF_ALIAS_OVERLAP_ALLOWED))
    expect(unexpected).toEqual([])
  })

  it('같은 탭의 메가메뉴에서 같은 도시 이름이 서로 다른 중분류에 두 번 나오지 않는다', () => {
    for (const tab of MEGA_MENU_TAB_DEFINITIONS) {
      if (!tab.groups.length) continue
      const seen = new Map<string, string>()
      for (const g of tab.groups) {
        for (const c of g.cities) {
          const k = c.label.trim()
          const prev = seen.get(k)
          if (prev && prev !== g.countryLabel) {
            throw new Error(`[${tab.id}] 「${k}」가 ${prev} 와 ${g.countryLabel} 에 중복`)
          }
          seen.set(k, g.countryLabel)
        }
      }
    }
  })
})

describe('지역분류 — 서버가 공용 분류 함수만 쓴다', () => {
  it('products-browse-build-payload 는 순서 의존 로컬 캐시를 두지 않고 createOverseasBrowseGeoResolver 를 쓴다', () => {
    const src = readFileSync(path.resolve(__dirname, 'products-browse-build-payload.ts'), 'utf8')
    expect(src).toContain('createOverseasBrowseGeoResolver')
    expect(src).not.toContain('overseasGeoFieldCache')
    expect(src).not.toContain('resolveOverseasMegaMenuSubgroupLabelFromCountryRow')
  })
})
