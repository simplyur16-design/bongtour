import { describe, expect, it } from 'vitest'
import { coverSearchSights, deriveDaySights, foldPhotoText, isCityOnlySight, sightMatchInText, sightProfile, sightSearchQueries, sightSearchQueriesWithNative, verifiedNativeSightAliases } from '@/lib/photo-autofill-sight'

const day = (routeText: string, title = '', description: string | null = null, imageKeyword: string | null = null) => ({
  title,
  routeText,
  description,
  imageKeyword,
  imageKeyword2: null,
})

describe('photo-autofill-sight: 그날 방문지 추출', () => {
  it('일정 동선의 방문지를 영문 명소명으로 뽑는다(도시명이 아니라 명소)', () => {
    const r = deriveDaySights(day('이스탄불 - 블루모스크 - 아야소피아 - 그랜드바자르'), '이스탄불 터키')
    expect(r.reason).toBe('ok')
    expect(r.sights.join(' ').toLowerCase()).toContain('blue mosque')
    expect(r.sights.every((s) => !isCityOnlySight(s))).toBe(true)
  })

  it('공항 이동·도시만 있는 날은 명소 없음 → 비워 둔다', () => {
    expect(deriveDaySights(day('인천 출발 - 방콕 도착'), '방콕 태국').sights).toEqual([])
    expect(deriveDaySights(day('방콕 시내', '방콕'), '방콕 태국').sights).toEqual([])
  })

  it('일정 정규식에 없는 일차 명소 키워드도 그 날 사진 검색에 쓴다', () => {
    const r = deriveDaySights(
      day('장가계 국립공원', '장가계', '금편계를 걷습니다', 'Golden Whip Stream'),
      '장가계',
    )
    expect(r.sights.join(' ').toLowerCase()).toContain('golden whip')
    expect(r.rejectedKeywords.some((k) => k.why === 'not_in_route')).toBe(false)
  })

  it('다른 도시를 가리키는 낡은 키워드(예: 부다페스트 일정의 New York)는 쓰지 않는다', () => {
    const r = deriveDaySights(day('부다페스트 - 어부의 요새 - 세체니 다리', '부다페스트', null, 'New York'), '부다페스트 헝가리')
    expect(r.sights.join(' ').toLowerCase()).not.toContain('new york')
    expect(r.rejectedKeywords.some((k) => k.keyword.toLowerCase().includes('new york'))).toBe(true)
  })

  it('검색어는 명소 → 명소+도시 순으로 최대 2개', () => {
    // 사장님 08:55: 검색어는 관광지명만(도시 자동 덧붙임 금지), 도시만은 검색어 아님
    expect(sightSearchQueries('Blue Mosque')).toEqual(['Blue Mosque'])
    expect(sightSearchQueries('Istanbul')).toEqual([])
  })
})

describe('photo-autofill-sight: 이름 일치(별칭 포함)', () => {
  it('별칭으로도 일치한다', () => {
    const p = sightProfile('Blue Mosque')
    expect(sightMatchInText(p, 'Sultan Ahmed Mosque Istanbul at dusk', ['istanbul'])).toBeTruthy()
  })

  it('도시 이름만 있는 글은 일치가 아니다', () => {
    const p = sightProfile('Blue Mosque')
    expect(sightMatchInText(p, 'Istanbul skyline at dusk', ['istanbul'])).toBeNull()
  })

  it('도시만 있는 이름은 명소로 쓰지 않는다', () => {
    expect(isCityOnlySight('Istanbul')).toBe(true)
    expect(sightMatchInText(sightProfile('Istanbul'), 'Istanbul at night', ['istanbul'])).toBeNull()
  })

  it('일반 명사뿐인 명소는 도시 낱말이 같이 있어야 일치', () => {
    const p = sightProfile('Central Market')
    expect(p.kind).toBe('generic')
    expect(sightMatchInText(p, 'Central market hall in Budapest', ['budapest'])).toBeTruthy()
    expect(sightMatchInText(p, 'Central market hall in the old quarter', ['budapest'])).toBeNull()
  })

  it('명소 이름 안의 도시는 상품 대표 도시와 달라도 앵커가 된다', () => {
    const otaru = sightProfile('Otaru Music Box Museum')
    expect(sightMatchInText(otaru, 'Otaru music box museum wooden dolls', ['hakodate'])).toBeTruthy()
    expect(sightMatchInText(otaru, 'Hakodate night view bay', ['hakodate'])).toBeNull()
    const whip = sightProfile('Golden Whip Stream')
    expect(sightMatchInText(whip, 'Golden Whip stream in the canyon', ['zhangjiajie'])).toBeTruthy()
    const park = sightProfile('Arakurayama Sengen Park Kawaguchiko')
    expect(sightMatchInText(park, 'Chureito Pagoda and cherry blossoms', ['shizuoka'])).toBeTruthy()
  })

  it('대표 검색어가 도시뿐이면 일차 명소를 쓴다', () => {
    expect(coverSearchSights(['홍콩', 'Hong Kong'], ['Ruins of St Paul', 'Hong Kong'])).toEqual(['Ruins of St Paul'])
    expect(coverSearchSights(['Ruins of St Paul'], ['National Palace Museum'])[0]).toBe('National Palace Museum')
    expect(coverSearchSights([''], ['National Palace Museum'])).toEqual(['National Palace Museum'])
  })
})


describe('확인된 현지어 고유명 검색·장소 일치(01:46)', () => {
  it('foldPhotoText가 한자·가나 고유명을 지우지 않는다', () => {
    expect(foldPhotoText('象鼻山')).toBe('象鼻山')
    expect(foldPhotoText('清水寺')).toBe('清水寺')
    expect(foldPhotoText('金閣寺')).toBe('金閣寺')
  })

  it('코끼리코 언덕·상비산 검색어에 확인된 한자 공식명 象鼻山이 들어간다', () => {
    const aliases = verifiedNativeSightAliases('코끼리코 언덕')
    expect(aliases.some((a) => a.alias === '象鼻山' && a.source === 'sight_alias_groups')).toBe(true)
    const qs = sightSearchQueriesWithNative('코끼리코 언덕')
    expect(sightSearchQueries('코끼리코 언덕')[0]).toBe('Xiangbi Shan')
    expect(qs[0]).toBe('Xiangbi Shan')
    expect(qs).toContain('象鼻山')
  })

  it('청수사·Kiyomizu-dera 검색·사진 태그에 확인된 한자명 清水寺가 쓰인다', () => {
    const aliases = verifiedNativeSightAliases('Kiyomizu-dera')
    expect(aliases.some((a) => a.alias === '清水寺' && a.source === 'schedule_poi_regex_ssot')).toBe(true)
    expect(sightSearchQueriesWithNative('Kiyomizu-dera')).toContain('清水寺')
    const prof = sightProfile('Kiyomizu-dera')
    expect(sightMatchInText(prof, 'Autumn leaves at 清水寺, Kyoto')).toBeTruthy()
    expect(sightMatchInText(prof, 'Kiyomizu-dera temple')).toBeTruthy()
  })

  it('도시 한자명만(杭州)은 관광지 검색어에 넣지 않는다', () => {
    expect(sightSearchQueries('West Lake Hangzhou')).toEqual(['West Lake'])
    const qs = sightSearchQueriesWithNative('West Lake Hangzhou')
    expect(qs[0]).toBe('West Lake')
    expect(qs).toContain('西湖')
    expect(qs).not.toContain('杭州')
    const westLakeNative = verifiedNativeSightAliases('West Lake')
    expect(westLakeNative.some((a) => a.alias === '西湖')).toBe(true)
    expect(westLakeNative.some((a) => a.alias === '杭州')).toBe(false)
  })

  it('사전에 없는 현지어 표기를 추측해서 만들지 않는다', () => {
    const aliases = verifiedNativeSightAliases('Wat Pho')
    // 기존 별칭표에 태국어 문자가 없으므로 태국어를 지어내지 않는다
    expect(aliases.every((a) => !/[฀-๿]/.test(a.alias))).toBe(true)
  })
})


describe('짧고 흔한 현지어는 별칭에서 뺀다(문과장 06:50)', () => {
  it('竹林·富士·六合·丽江은 검색·일치에 쓰이지 않는다', () => {
    const has = (name: string, alias: string) => verifiedNativeSightAliases(name).some((a) => a.alias === alias)
    expect(has('Arashiyama bamboo grove Kyoto', '竹林')).toBe(false)
    expect(has('Mount Fuji Japan', '富士')).toBe(false)
    expect(has('Liuhe Night Market Kaohsiung', '六合')).toBe(false)
    expect(has('Lijiang Old Town Yunnan', '丽江')).toBe(false)
    expect(sightMatchInText(sightProfile('Arashiyama bamboo grove Kyoto'), 'bamboo forest, 竹林, sichuan china')).toBeNull()
    expect(sightMatchInText(sightProfile('Mount Fuji Japan'), '富士フイルム camera lens')).toBeNull()
  })
  it('구체적 고유명(象鼻山·清水寺·天門山)은 그대로 쓴다', () => {
    expect(sightMatchInText(sightProfile('Tianmen Mountain'), '天門山 hunan')).toBeTruthy()
    expect(sightMatchInText(sightProfile('Kiyomizu-dera'), '清水寺 kyoto')).toBeTruthy()
  })
})

describe('사전 정정: 天门山 간체·뤼순 규칙의 星海广场(고대리 06:5x)', () => {
  const aliasesOf = (name: string) => verifiedNativeSightAliases(name).map((a) => a.alias)
  it('天门山(간체)은 天門山과 같은 항목으로 검색·일치한다', () => {
    for (const n of ['Tianmen Mountain', '천문산', '天門山', '天门山']) {
      const a = aliasesOf(n)
      expect(a).toContain('天門山')
      expect(a).toContain('天门山')
    }
    expect(sightMatchInText(sightProfile('Tianmen Mountain'), '天门山 hunan zhangjiajie')).toBeTruthy()
  })
  it('뤼순(Lushun) 명소 별칭에 다롄의 다른 장소 星海广场 가 섞이지 않는다', () => {
    expect(aliasesOf('Lushun Port Dalian')).not.toContain('星海广场')
    expect(aliasesOf('Lushun Dalian')).not.toContain('星海广场')
    expect(aliasesOf('Lushun Prison Museum Dalian')).not.toContain('星海广场')
    expect(aliasesOf('Lushun Prison Museum Dalian')).toContain('旅顺监狱')
    expect(sightMatchInText(sightProfile('Lushun Port Dalian'), 'xinghai square 星海广场 dalian')).toBeNull()
  })
  it('성해광장 자체는 星海广场 별칭을 그대로 가진다', () => {
    expect(aliasesOf('성해광장')).toContain('星海广场')
    expect(aliasesOf('Xinghai Square Dalian')).toContain('星海广场')
  })
  it('도시명 台南·高雄·張家界 는 명소 별칭으로 쓰지 않는다', () => {
    const all = [...aliasesOf('Tainan Confucius Temple Taiwan'), ...aliasesOf('Kaohsiung Harbor Taiwan'), ...aliasesOf('Zhangjiajie National Forest Park')]
    expect(all).not.toContain('台南')
    expect(all).not.toContain('高雄')
    expect(all).not.toContain('張家界')
  })
})
