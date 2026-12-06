import { describe, expect, it } from 'vitest'
import {
  SupplierFixtureMissError,
  SupplierRecordingStopError,
  createRecordingFetch,
  createReplayFetch,
} from '@/lib/test-support/supplier-fetch-recording'
import { insideYbtourRecordWindow, YBTOUR_GATE_RECORD_CALL_CAP } from '../../scripts/record-ybtour-taiwan-gate-fixture'

// 공급사 실서버 호출 0 — 가짜 fetch 만
const Y = 'https://papi.ybtour.co.kr/pkg/event/CIP1107-260624ZE00/notice'
const Y2 = 'https://papi.ybtour.co.kr/pkg/event-schedule/CIP1107-260624ZE00/tour-detail'

function fake(statuses: Array<number | 'throw'>, body = '{"a":1}') {
  const seen: Array<{ url: string; ua: string | null }> = []
  let i = 0
  const f: typeof fetch = async (input, init) => {
    seen.push({ url: String(input), ua: new Headers(init?.headers).get('User-Agent') })
    const s = statuses[Math.min(i++, statuses.length - 1)]
    if (s === 'throw') throw new Error('net')
    return new Response(s === 204 ? null : body, { status: s, headers: { 'content-type': 'application/json' } })
  }
  return { f, seen }
}

const base = { callCap: 4, gapMinMs: 4000, gapMaxMs: 7000, userAgent: 'UA-FIXED', sleep: async () => {} }

describe('녹화', () => {
  it('상한 4·고정 UA·같은 URL 재요청은 녹화본', async () => {
    expect(YBTOUR_GATE_RECORD_CALL_CAP).toBe(10)
    const { f, seen } = fake([200])
    const sleeps: number[] = []
    const r = createRecordingFetch({ ...base, fetchImpl: f, sleep: async (ms) => void sleeps.push(ms), random: () => 0 })
    await r.fetch(Y)
    await r.fetch(Y)
    await r.fetch(Y2)
    expect(seen.length).toBe(2)
    expect(seen.every((s) => s.ua === 'UA-FIXED')).toBe(true)
    expect(sleeps).toEqual([4000])
    for (let i = 0; i < 2; i += 1) await r.fetch(`${Y2}?x=${i}`)
    await expect(r.fetch(`${Y2}?x=9`)).rejects.toThrow('call_cap')
    expect(r.calls()).toBe(4)
  })

  it.each([
    [403, 'http_403'],
    [429, 'http_429'],
    [500, 'http_5xx'],
    [204, 'empty_body'],
    ['throw', 'network_error'],
  ] as const)('%s 1번이면 멈추고 다시 안 친다', async (s, reason) => {
    const { f, seen } = fake([s, 200])
    const r = createRecordingFetch({ ...base, fetchImpl: f })
    await expect(r.fetch(Y)).rejects.toBeInstanceOf(SupplierRecordingStopError)
    await expect(r.fetch(Y2)).rejects.toThrow(reason)
    expect(seen.length).toBe(1)
  })

  it('13~15시 KST 밖이면 녹화 안 함', () => {
    expect(insideYbtourRecordWindow(new Date('2026-12-07T04:00:00Z'))).toBe(true) // 13:00 KST
    expect(insideYbtourRecordWindow(new Date('2026-12-07T05:59:59Z'))).toBe(true) // 14:59
    expect(insideYbtourRecordWindow(new Date('2026-12-07T06:00:00Z'))).toBe(false) // 15:00
    expect(insideYbtourRecordWindow(new Date('2026-12-06T12:50:00Z'))).toBe(false) // 21:50
  })
})

describe('재생', () => {
  it('fixture 에 있는 공급사 URL 만 답하고, 없으면 던진다(네트워크 0)', async () => {
    const { f, seen } = fake([200])
    const rp = createReplayFetch(
      {
        description: 't',
        recordedAt: 'x',
        calls: 1,
        exchanges: [{ method: 'GET', url: Y, requestBody: null, status: 200, contentType: 'application/json', body: '{"ok":true}', recordedAt: 'x' }],
      },
      f,
    )
    expect(await (await rp.fetch(Y)).json()).toEqual({ ok: true })
    await expect(rp.fetch(Y2)).rejects.toBeInstanceOf(SupplierFixtureMissError)
    expect(seen.length).toBe(0)
    await rp.fetch('https://example.org/llm')
    expect(seen.length).toBe(1)
  })
})

describe('녹화 seed(부분 녹화 이어받기)', () => {
  it('seed 에 있는 요청은 네트워크로 안 나가고 호출 수에도 안 센다', async () => {
    const { createRecordingFetch } = await import('@/lib/test-support/supplier-fetch-recording')
    const sent: string[] = []
    const rec = createRecordingFetch({
      fetchImpl: async (i) => (sent.push(String(i)), new Response('{"b":2}', { status: 200 })),
      callCap: 1,
      gapMinMs: 0,
      gapMaxMs: 0,
      userAgent: 'UA',
      sleep: async () => {},
      seed: [{ method: 'GET', url: 'https://papi.ybtour.co.kr/a', requestBody: null, status: 200, contentType: null, body: '{"a":1}', recordedAt: 'x' }],
    })
    expect(await (await rec.fetch('https://papi.ybtour.co.kr/a')).text()).toBe('{"a":1}')
    expect(await (await rec.fetch('https://papi.ybtour.co.kr/b')).text()).toBe('{"b":2}')
    expect(sent).toEqual(['https://papi.ybtour.co.kr/b'])
    expect(rec.calls()).toBe(1)
    expect(rec.exchanges().map((x) => x.url)).toEqual(['https://papi.ybtour.co.kr/a', 'https://papi.ybtour.co.kr/b'])
  })
})
