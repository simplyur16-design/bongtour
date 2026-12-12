/**
 * 묶음 나라(여러 나라) 상품의 경유지 도시(두바이 등)는 카드 도시가 아니다 — fix-all·등록 경로가 같은 isStopoverCityKey (봉실장 12/12 20:57)
 * 고정 원문: 롯데관광 F04A260906EK000 (남미 4개국 18일, 저장 cityKey dubai) 일정 글
 */
import { describe, expect, it } from 'vitest'
import { isStopoverCityKey, dictCityByKey } from '@/lib/parse2/common/main-stay-city'
import { mainStayCityPlan } from '@/lib/fix-all-1212'
import { buildRegisterParse2Geo, planParse2Geo, type Parse2GeoMaster } from '@/lib/register-parse2-geo'

const F04A = ['인천', '두바이 - 리우데자네이루 - 아랍에미레이트 - 브라질', '리우데자네이루', '리우데자네이루 - 리마 - 페루', '리마 - 쿠스코 - 우루밤바 - 페루', '우루밤바 - 마추픽추', '우루밤바 - 쿠스코 - 라파즈 - 볼리비아', '라파즈 - 우유니 - 볼리비아', '우유니 - 라파즈 - 볼리비아', '라파즈 - 산타크루즈 - 부에노스아이레스 - 아르헨티나', '부에노스아이레스 - 칼라파테 - 아르헨티나', '칼라파테', '칼라파테 - 부에노스아이레스 - 아르헨티나', '부에노스아이레스 - 이과수 - 아르헨티나', '이과수', '이과수 - 상파울 - 브라질 - Espaco Banco Safra 라운지 이용', '상파울 - 두바이 - 아랍에미리트', '두바이']
const sched = F04A.map((r, i) => ({ day: i + 1, title: r, routeText: r, description: r }))
const TITLE = '[비즈니스][지구 반대편+세상의 거울과 잉카의 숨결을 찾아서]남미 퍼펙트 일주 4개국 18일'

describe('경유지 도시는 카드 도시가 아니다(공용 isStopoverCityKey)', () => {
  it('묶음 나라 상품의 두바이는 경유지, 두바이 나라 상품의 두바이는 아니다', () => {
    expect(isStopoverCityKey('dubai', { countryKey: 'latin-caribbean', title: TITLE })).toBe(true)
    expect(isStopoverCityKey('dubai', { countryKey: 'united-arab-emirates', title: '두바이 5일' })).toBe(false)
    expect(isStopoverCityKey('lima', { countryKey: 'latin-caribbean', title: TITLE })).toBe(false)
  })
  it('fix-all: F04A260906EK000 저장 cityKey dubai → 일정에서 가장 많이 묵는 남미 도시', () => {
    const pl = mainStayCityPlan({ cityKey: 'dubai', countryKey: 'latin-caribbean', title: TITLE, schedule: JSON.stringify(sched), itineraryDays: [] } as never)
    expect(pl.need).toBe(true)
    expect(pl.city?.cityKey).toBeTruthy()
    expect(pl.city?.cityKey).not.toBe('dubai')
    expect(dictCityByKey(pl.city!.cityKey)?.countryKey).not.toBe('united-arab-emirates')
  })
  it('등록 경로: 같은 원문으로 등록해도 대표 도시가 두바이가 아니다', () => {
    const MASTER: Parse2GeoMaster = {
      countries: new Map([
        ['united-arab-emirates', { continentKey: 'middle-east', koreanLabel: '아랍에미리트' }],
        ['brazil', { continentKey: 'americas', koreanLabel: '브라질' }],
        ['peru', { continentKey: 'americas', koreanLabel: '페루' }],
        ['bolivia', { continentKey: 'americas', koreanLabel: '볼리비아' }],
        ['argentina', { continentKey: 'americas', koreanLabel: '아르헨티나' }],
      ]),
      cities: [
        { cityKey: 'dubai', countryKey: 'united-arab-emirates', koreanLabel: '두바이' },
        { cityKey: 'rio-de-janeiro', countryKey: 'brazil', koreanLabel: '리우데자네이루' },
        { cityKey: 'lima', countryKey: 'peru', koreanLabel: '리마' },
        { cityKey: 'la-paz', countryKey: 'bolivia', koreanLabel: '라파즈' },
        { cityKey: 'buenos-aires', countryKey: 'argentina', koreanLabel: '부에노스아이레스' },
      ],
    }
    const geo = buildRegisterParse2Geo({ originSource: 'lottetour', originCode: 'F04A260906EK000', title: TITLE, schedule: sched })
    const plan = planParse2Geo(geo, MASTER)
    expect(plan.product?.cityKey ?? null).not.toBe('dubai')
    expect(plan.product?.countryKey ?? null).not.toBe('united-arab-emirates')
  })
})
