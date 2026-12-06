import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { parseFactMealsListToScheduleFields } from '@/lib/register-schedule-meal-parse'
import { parseYbtourContentFromStored } from './content'
import { ybtourRawMeeting, type YbtourRawBundle } from './content-raw'

const fx = JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__/raw-6-1207.json'), 'utf8')) as Record<string, YbtourRawBundle>
const run = (c: string) => parseYbtourContentFromStored({ code: c, raw: fx[c]! })
const v = (x: unknown) => (x as { value?: unknown }).value
const reason = (x: unknown) => (x as { reason?: string }).reason
const CODES = ['EEP1316', 'JKP1434', 'AVP7103', 'PAP1316', 'CCP1031', 'JTP1120']

describe('노랑풍선 내용 칸 — 상세 원문(1207 수집, 사진 제거본) 6상품', () => {
  it('fixture 에 사진·주소(URL)가 없다', () => {
    const s = fs.readFileSync(path.join(__dirname, '__fixtures__/raw-6-1207.json'), 'utf8')
    expect(s).not.toMatch(/https?:\/\/|<img|src=|\.(?:jpg|png|webp)/i)
  })

  it('미팅: 6상품 모두 일정 TM 의 meetAirPlace·Tm·Note 에서 읽는다(옛 코드는 저장하지 않음)', () => {
    for (const c of CODES) expect(v(run(c).notices.meeting), c).toBeTruthy()
    expect(v(run('EEP1316').notices.meeting)).toContain('인천공항 제2터미널')
    expect(v(run('EEP1316').notices.meeting)).toContain('항공 출발 3시간 전')
    // 장소와 안내가 같은 문구면 한 번만
    expect(v(run('JKP1434').notices.meeting)).toBe('[김해]국제선 3층 할리스 커피 앞')
    expect(reason(ybtourRawMeeting({ schedule: { scheduleDetailTm: [{ dayNo: 1 }] } }))).toBe('NOT_IN_RAW')
  })

  it('최소 출발 인원·인솔자·예약 안내·아동 기준: 문구가 있으면 값, 없으면 NOT_IN_RAW(RAW_NOT_STORED 0건)', () => {
    expect(CODES.map((c) => v(run(c).notices.minimumDeparture))).toEqual(["최소 20명", "최소 10명", undefined, "최소 8명", "최소 4명", "최소 10명"])
    expect(CODES.map((c) => v(run(c).notices.guideLeader) !== undefined)).toEqual([true, false, false, false, true, false])
    expect(v(run('CCP1031').notices.guideLeader)).toMatch(/인솔자가 동행하지 않/)
    for (const c of CODES) {
      const n = run(c).notices
      expect(v(n.reservationNotice), c).toBeTruthy()
      for (const g of [n.minimumDeparture, n.guideLeader, n.childAgeBasis, n.meeting]) expect(reason(g) ?? 'ok', c).not.toBe('RAW_NOT_STORED')
      if (c !== 'PAP1316') expect(reason(n.childAgeBasis), c).toBe('NOT_IN_RAW')
    }
    expect(v(run('PAP1316').notices.childAgeBasis)).toMatch(/만 2세~만 12세 미만 소아/)
    expect(v(run('EEP1316').notices.guideLeader)).toBe('인솔자 전일정 동행')
  })

  it('식사: 원문 칸 그대로 — 6상품 25·26·26(조·중·석), 아침이 빈 출국일은 조식 칸이 비고 중식·석식은 제자리', () => {
    const cnt = (k: 'breakfast' | 'lunch' | 'dinner') => CODES.reduce((a, c) => a + run(c).days.filter((d) => v(d[k]) !== undefined).length, 0)
    expect([cnt('breakfast'), cnt('lunch'), cnt('dinner')]).toEqual([25, 26, 26])
    const d1 = run('EEP1316').days[0]!
    expect(reason(d1.breakfast)).toBe('NOT_IN_RAW')
    expect([v(d1.lunch), v(d1.dinner)]).toEqual(['기내식', '기내식'])
    const cc = run('CCP1031').days[0]!
    expect([v(cc.lunch), v(cc.dinner)]).toEqual(['기내식', '덕발장 교자연'])
  })

  it('식사 개수 차이 원인(저장 28·26·22): 옛 저장 경로가 빈 아침을 건너뛰고 앞 칸부터 다시 채워 중식·석식이 한 칸씩 밀린다', () => {
    // lib/register-facts/ybtour.ts:34 가 빈 값을 뺀 목록 ['기내식','기내식'] 을 만들고,
    // lib/ybtour-register-api-schedule.ts:467 → lib/register-schedule-meal-parse.ts:84-90 nextEmptyMealSlot 이 첫 빈 칸(조식)부터 채운다.
    const shifted = parseFactMealsListToScheduleFields(['기내식', '기내식'])
    expect(shifted.breakfastText).toBe('기내식')
    expect(shifted.lunchText).toBe('기내식')
    expect(shifted.dinnerText ?? null).toBeNull()
  })

  it('PAP1316 1일·AVP7103 1·5일: 저장 식사 값이 비어 보이는 것은 저장 상품의 출발(evCd·항공사)이 수집 출발과 달라서이고, 새 파서는 수집한 원문 값을 그대로 가져온다', () => {
    const meals = (c: string, day: number) => {
      const d = run(c).days.find((x) => x.day === day)!
      return [v(d.breakfast), v(d.lunch), v(d.dinner)]
    }
    expect(meals('AVP7103', 1)).toEqual([undefined, undefined, '기내식'])
    expect(meals('AVP7103', 5)).toEqual(['기내식', undefined, undefined])
    expect(meals('PAP1316', 1)).toEqual([undefined, '기내식', '기내식'])
    expect(meals('PAP1316', 7)).toEqual(['기내식', undefined, undefined])
    // 빈 칸은 사유 NOT_IN_RAW — 값이 있는데 못 읽은 칸(RAW_HAS_VALUE_PARSED_EMPTY)은 없다
    for (const [c, day] of [['AVP7103', 1], ['AVP7103', 5], ['PAP1316', 1], ['PAP1316', 7]] as const) {
      const d = run(c).days.find((x) => x.day === day)!
      for (const slot of [d.breakfast, d.lunch, d.dinner]) if (v(slot) === undefined) expect(reason(slot)).toBe('NOT_IN_RAW')
    }
  })
  it('호텔: 미확정 안내문(※ …·미정, …)은 호텔명이 아니고 실제 이름만 값', () => {
    // EEP1316 원문 accommNm 8칸 중 6칸은 「숙박시설은 현재미정」 안내문 — 실제 이름은 6일차 1칸과 7일차 「기내박」
    expect(run('EEP1316').days.filter((d) => v(d.hotelName) !== undefined).map((d) => d.day)).toEqual([6, 7])
    expect(v(run('EEP1316').days[5]!.hotelName)).toMatch(/^MAMAISON RIVERSIDE PRAGUE/)
    for (const c of ['AVP7103', 'CCP1031', 'JKP1434', 'JTP1120']) expect(run(c).days.filter((d) => v(d.hotelName) !== undefined), c).toHaveLength(0)
  })
})
