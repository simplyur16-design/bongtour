import { describe, expect, it } from 'vitest'
import stored from '@/lib/parse2/hanjintour/__fixtures__/stored-3.json'
import { judgeParse2Product } from '@/lib/parse2/common/check'
import { parseHanjintourStoredToSpec, type HanjintourStoredRow } from '@/lib/parse2/hanjintour/parse'

const TODAY = '2026-12-06'
const byCode = Object.fromEntries((stored as HanjintourStoredRow[]).map((r) => [r.code, r]))

describe('parse2 한진 저장분 → 공통 규격', () => {
  it('KWEEU0021: 가는편 LH719·오는편 LH718, 다섯 칸 모두 ok', () => {
    const p = parseHanjintourStoredToSpec(byCode.KWEEU0021, TODAY)
    const v = judgeParse2Product(p, TODAY)
    expect(Object.values(v).every((x) => x.status === 'ok')).toBe(true)
    const f = p.flights['*']!
    expect('value' in f.out && f.out.value.flightNo).toMatchObject({ value: 'LH719' })
    expect('value' in f.back && f.back.value.flightNo).toMatchObject({ value: 'LH718' })
  })

  it('KW41B71: KE908은 오는편, 가는편은 빈칸이 아니라 RAW_NOT_STORED(재수집 대상)', () => {
    const p = parseHanjintourStoredToSpec(byCode.KW41B71, TODAY)
    const f = p.flights['*']!
    expect('value' in f.back && f.back.value.flightNo).toMatchObject({ value: 'KE908' })
    expect(f.out).toMatchObject({ reason: 'RAW_NOT_STORED' })
    expect(judgeParse2Product(p, TODAY).flights.status).toBe('reason')
  })

  it('KW42675: 일차 경로에 상품명이 새지 않고, 장소 원문 미저장은 사유로', () => {
    const p = parseHanjintourStoredToSpec(byCode.KW42675, TODAY)
    const day1 = p.days.find((d) => d.day === 1)!
    expect(day1.title).toMatchObject({ reason: 'NOT_IN_RAW' })
    expect(day1.body).toMatchObject({ reason: 'RAW_NOT_STORED' })
    expect(judgeParse2Product(p, TODAY).places).toMatchObject({ status: 'reason', code: 'RAW_NOT_STORED' })
  })

  it('모든 칸이 값 또는 사유(빈칸 없음)', () => {
    for (const row of stored as HanjintourStoredRow[]) {
      const v = judgeParse2Product(parseHanjintourStoredToSpec(row, TODAY), TODAY)
      for (const k of Object.keys(v) as (keyof typeof v)[]) expect(['ok', 'reason']).toContain(v[k].status)
    }
  })
})
