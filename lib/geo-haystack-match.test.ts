import { describe, expect, it } from 'vitest'
import {
  buildMultiCountryDetectionHaystack,
  termAppearsInHaystack,
} from '@/lib/geo-haystack-match'
import { matchProductToOverseasNode } from '@/lib/match-overseas-product'

describe('geo-haystack-match', () => {
  it('puts destinations before title in multi-country haystack', () => {
    const hay = buildMultiCountryDetectionHaystack({
      title: '괌 닛코 오션프론트',
      primaryDestination: '괌',
      destinationRaw: null,
    })
    expect(hay.startsWith('괌')).toBe(true)
  })

  it('includes scheduleHaystack for multi-country detection', () => {
    const hay = buildMultiCountryDetectionHaystack({
      title: '4국 북유럽',
      primaryDestination: null,
      destinationRaw: null,
      scheduleHaystack: '오슬로 - 스톡홀름 - 코펜하겐',
    })
    expect(hay).toContain('오슬로')
    expect(hay).toContain('스톡홀름')
  })

  it('matches single-char 괌 with word boundary', () => {
    expect(termAppearsInHaystack('괌', '괌 닛코 호텔')).toBe(true)
    expect(termAppearsInHaystack('괌', '닛코괌호텔')).toBe(false)
  })

  it('matches Korean city before particle (의·입성)', () => {
    expect(termAppearsInHaystack('샌프란시스코', '샌프란시스코의 상징인 금문교')).toBe(true)
    expect(termAppearsInHaystack('라스베이거스', '바스토우 쇼핑 및 라스베이거스 입성')).toBe(true)
  })

  it('does not treat 관광 as particle — 아일랜드관광 ≠ EU 아일랜드', () => {
    expect(termAppearsInHaystack('아일랜드', '아일랜드관광')).toBe(false)
    expect(termAppearsInHaystack('아일랜드', '사이판 /아일랜드관광/마나가하')).toBe(false)
    expect(termAppearsInHaystack('아일랜드', '아일랜드 더블린')).toBe(true)
  })

  // REGRESSION-FREEZE[saipan-island-tour-geo-priority]: 지명+아일랜드(섬) ≠ EU Ireland — manifest
  it('does not treat place-name + 아일랜드 (island) as EU Ireland', () => {
    expect(termAppearsInHaystack('아일랜드', '밴쿠버 - 그랜빌 아일랜드 크루즈')).toBe(false)
    expect(termAppearsInHaystack('아일랜드', '야스 아일랜드 워너 브라더스')).toBe(false)
    expect(termAppearsInHaystack('아일랜드', '보홀 아일랜드 파티룸')).toBe(false)
    expect(termAppearsInHaystack('아일랜드', '영국/스코틀랜드/아일랜드/웨일즈')).toBe(true)
    expect(termAppearsInHaystack('아일랜드', '아일랜드 공화국 일주')).toBe(true)
  })
})

describe('matchProductToOverseasNode — island 아일랜드 bleed', () => {
  it('Canada Granville Island schedule does not become Ireland', () => {
    const m = matchProductToOverseasNode({
      title: '캐나다 로키 7일 #밴쿠버 직항',
      originSource: '',
      primaryDestination: '캐나다',
      destinationRaw: '캐나다',
      destination: '캐나다',
    })
    expect(m?.countryKey).toMatch(/canada/i)
    const withIsland = matchProductToOverseasNode({
      title: '캐나다 로키 7일 #밴쿠버 직항',
      originSource: '',
      primaryDestination: '캐나다',
      destinationRaw: '캐나다\n밴쿠버 - 그랜빌 아일랜드 크루즈',
    })
    expect(withIsland?.countryKey).toMatch(/canada/i)
    expect(withIsland?.leafKey).not.toBe('ie')
  })

  it('Bohol island party destination does not become Ireland', () => {
    const m = matchProductToOverseasNode({
      title: '[2030전용] 보홀 5일 #헤난알로나비치',
      originSource: '',
      primaryDestination: '보홀',
      destinationRaw: '보홀 아일랜드 파티룸, 보홀 초콜릿힐',
    })
    expect(m?.countryKey).not.toMatch(/uk|ireland/i)
    expect(m?.leafKey).not.toBe('ie')
  })
})

describe('matchProductToOverseasNode guam vs nikko', () => {
  it('prefers 괌 when title leads with guam', () => {
    const m = matchProductToOverseasNode({
      title: '괌 닛코 오션프론트룸 3박5일',
      originSource: '',
      primaryDestination: null,
      destinationRaw: null,
    })
    expect(m?.countryKey).toBe('guam')
    expect(m?.leafKey).toBe('guam')
  })
})

describe('mega-menu compound geo haystack — 영국일주·유후인', () => {
  // REGRESSION-FREEZE[mega-menu-compound-geo-haystack]: 붙여쓰기 ≠ 그외 — manifest
  it('matches 영국 inside 영국일주', () => {
    expect(termAppearsInHaystack('영국', '영국일주 9일')).toBe(true)
    expect(termAppearsInHaystack('영국일주', '영국일주 9일')).toBe(true)
  })

  it('matches 유후인 inside hotel compound names', () => {
    expect(termAppearsInHaystack('유후인', '유후인노모리 료칸')).toBe(true)
    expect(termAppearsInHaystack('유후인', '유후인카이카테이 1박')).toBe(true)
  })

  it('영국일주 dest-only product matches UK leaf · not other', async () => {
    const { resolveOverseasDisplayBucketForBrowse } = await import('@/lib/overseas-display-buckets')
    const m = matchProductToOverseasNode({
      title: '[ 영국일주 9일] #템즈강크루즈 #스톤헨지',
      originSource: 'modetour',
      primaryDestination: '영국일주 9일',
      destination: '영국일주 9일',
    })
    expect(m?.countryKey).toBe('uk')
    expect(m?.leafKey).toBe('uk')
    expect(
      resolveOverseasDisplayBucketForBrowse(
        { title: '[ 영국일주 9일]', primaryDestination: '영국일주 9일', destination: '영국일주 9일' },
        m,
      ),
    ).toBe('europe_me_af')
  })

  it('유후인 상호 붙여쓰기 matches beppu-yufuin · japan bucket', async () => {
    const { resolveOverseasDisplayBucketForBrowse } = await import('@/lib/overseas-display-buckets')
    const m = matchProductToOverseasNode({
      title: '유후인노모리 료칸',
      originSource: 'naeiltour',
      primaryDestination: '유후인카이카테이 1박',
      destination: '유후인카이카테이 1박',
    })
    expect(m?.groupKey).toBe('japan')
    expect(m?.leafKey).toBe('beppu-yufuin')
    expect(
      resolveOverseasDisplayBucketForBrowse(
        {
          title: '유후인노모리 료칸',
          primaryDestination: '유후인카이카테이 1박',
          destination: '유후인카이카테이 1박',
        },
        m,
      ),
    ).toBe('japan')
  })
})

// REGRESSION-FREEZE[ingest-region-guard-1204]: 국가 판정용 strictGlue — 남의 단어 속 지명 오매칭 금지(허브 기본값은 그대로)
describe('termAppearsInHaystack — strictGlue (국가 판정용)', () => {
  const strict = { strictGlue: true } as const
  it('남의 단어 속 지명은 잡지 않는다 (카이로우안·그리스도·아테네오·러시아워)', () => {
    expect(termAppearsInHaystack('카이로', '튀니스 - 두가 - 카이로우안', strict)).toBe(false)
    expect(termAppearsInHaystack('그리스', '스타더이스 - 그리스도 교회 - 세인트 폴 성당', strict)).toBe(false)
    expect(termAppearsInHaystack('그리스', '그리스도교인 마을', strict)).toBe(false)
    expect(termAppearsInHaystack('아테네', '엘 아테네오 서점', strict)).toBe(false)
    expect(termAppearsInHaystack('러시아', '러시아워 피해 이동', strict)).toBe(false)
  })
  it('독립 표기·조사·허용 꼬리(시티·항·주·섬·공항)는 계속 잡는다', () => {
    expect(termAppearsInHaystack('카이로', '카이로 - 아스완', strict)).toBe(true)
    expect(termAppearsInHaystack('그리스', '그리스 일주 9일', strict)).toBe(true)
    expect(termAppearsInHaystack('멕시코', '아즈텍의 영혼, 멕시코시티로 이동', strict)).toBe(true)
    expect(termAppearsInHaystack('시드니', '시드니항 크루즈', strict)).toBe(true)
    expect(termAppearsInHaystack('파리', '파리시 파샤쥬 카페', strict)).toBe(false)
  })
  it('기본 모드(허브·메뉴)는 붙여쓰기 상호 매칭을 유지한다 — 유후인노모리·쏙쏙도쿄', () => {
    expect(termAppearsInHaystack('유후인', '유후인노모리 료칸')).toBe(true)
    expect(termAppearsInHaystack('도쿄', '쏙쏙도쿄 3일')).toBe(true)
    expect(termAppearsInHaystack('카이로', '카이로우안')).toBe(true) // 기본값 불변
  })
})
