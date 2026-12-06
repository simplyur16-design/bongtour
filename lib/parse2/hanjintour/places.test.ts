import { describe, expect, it } from 'vitest'
import fixture from '@/lib/parse2/hanjintour/__fixtures__/screen-raw-KW41B17-trim.json'
import { countPlaceVerdicts, countriesOfCity, extractHanjintourPlaces } from '@/lib/parse2/hanjintour/places'
import { hanjintourContentRawFromScreen } from '@/lib/parse2/hanjintour/screen-content-compare'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

describe('한진 일차별 장소 추출 (원문 tripList·본문·장소 사전)', () => {
  const c = hanjintourContentRawFromScreen(fixture as unknown as HanjintourScreenRaw)
  const rows = extractHanjintourPlaces(c.schedule, c.eventDetail)
  it('KW41B17: 방문지는 줄마다 이름·도시·나라, 제목이 아니라 tripList 에서', () => {
    const d2 = rows.filter((r) => r.day === 2)
    expect(d2.map((r) => r.name)).toEqual(['타워브릿지', '빅벤', '버킹엄 궁전', '웨스트 민스터 사원', '대영박물관'])
    expect(d2.every((r) => r.city === '런던' && r.country === '영국' && r.verdict === 'exact' && r.nameBasis === 'tripList')).toBe(true)
    expect(rows.find((r) => r.name === '에펠탑')).toMatchObject({ city: '파리', country: '프랑스', verdict: 'exact' })
  })
  it('안내문 줄(영국 ETA 발급 안내)은 장소로 세지 않고 애매로 표시, 장소 없는 귀국일은 빈칸', () => {
    expect(rows.find((r) => r.day === 1)).toMatchObject({ name: '영국 ETA 발급 안내', verdict: 'ambiguous', why: '장소가 아닌 안내 줄' })
    expect(rows.find((r) => r.day === 8)).toMatchObject({ name: null, verdict: 'blank' })
    expect(countPlaceVerdicts(rows)).toEqual({ exact: 20, blank: 1, ambiguous: 1 })
  })
  it('방문지 줄이 없으면 본문 명소 사전, 그것도 없으면 도시만(빈칸)', () => {
    const sched = {
      eventScheduleDayList: [{ schdlDtlSn: 1, schdlDyo: 1 }, { schdlDtlSn: 2, schdlDyo: 2 }],
      tripList: [{ schdlDtlSn: 2, trdstnClsfCd: 'TRDSTN_CLSF_001', trdstnNm: '파리', cityKorNm: '파리' }],
      lodgList: [{ schdlDtlSn: 1, cityNm: '파리' }],
      descList: [{ schdlDtlSn: 1, srtSeq: 0, amplDescCntn: '에펠탑 관광 후 자유시간' }],
    }
    const r = extractHanjintourPlaces(sched, { detail: { displayCountries: [{ rgnKrnm: '프랑스' }] } })
    expect(r.find((x) => x.day === 1)).toMatchObject({ nameBasis: 'body', city: '파리', country: '프랑스', verdict: 'exact' })
    expect(r.find((x) => x.day === 2)).toMatchObject({ name: null, city: '파리', verdict: 'blank' })
  })
  it('나라는 사전과 행사상세 나라가 갈리면 추측하지 않고 애매', () => {
    expect(countriesOfCity('런던')).toContain('영국')
    const sched = {
      eventScheduleDayList: [{ schdlDtlSn: 1, schdlDyo: 1 }],
      tripList: [{ schdlDtlSn: 1, trdstnClsfCd: 'TRDSTN_CLSF_002', trdstnNm: '빅벤', cityKorNm: '런던' }],
    }
    const r = extractHanjintourPlaces(sched, { detail: { displayCountries: [{ rgnKrnm: '프랑스' }] } })
    expect(r[0]).toMatchObject({ verdict: 'ambiguous', country: null })
  })
})
