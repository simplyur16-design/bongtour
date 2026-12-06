import { describe, expect, it } from 'vitest'
import {
  RECOLLECT_FIXED_USER_AGENT,
  RECOLLECT_GAP_MAX_MS,
  RECOLLECT_GAP_MIN_MS,
  RECOLLECT_HTTP_HARD_CAP,
  RecollectHardStopError,
  createRecollectGuard,
  describeRecollectFetchError,
  sanitizeRecollectErrorMessage,
  isRecollectSupplierHost,
} from '@/lib/parse2/recollect/guard'

// 공급사 실서버 호출 0 — 전부 가짜 fetch
function fakeFetch(statuses: Array<number | 'throw'>, body = '{"ok":1}') {
  const seen: Array<{ url: string; ua: string | null }> = []
  let i = 0
  const f: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    seen.push({ url, ua: new Headers(init?.headers).get('User-Agent') })
    const s = statuses[Math.min(i++, statuses.length - 1)]
    if (s === 'throw') throw new Error('net')
    return new Response(s === 204 ? null : body, { status: s })
  }
  return { f, seen }
}

const H = 'https://www.hanjintravel.com/api/x'

describe('recollect guard', () => {
  it('공급사 호스트만 잡는다', () => {
    expect(isRecollectSupplierHost('https://gw.hanatour.com/a')).toBe(true)
    expect(isRecollectSupplierHost('https://papi.ybtour.co.kr/a')).toBe(true)
    expect(isRecollectSupplierHost('https://b2c-api.modetour.com/a')).toBe(true)
    expect(isRecollectSupplierHost('https://www.verygoodtour.com/a')).toBe(true)
    expect(isRecollectSupplierHost('https://kr.object.ncloudstorage.com/a')).toBe(false)
    expect(isRecollectSupplierHost('https://evilhanatour.com.example.org/a')).toBe(false)
  })

  it('고정 UA·요청 사이 4~8초·원문 보관', async () => {
    const { f, seen } = fakeFetch([200, 200, 200])
    const sleeps: number[] = []
    const rnd = [0, 0.999999]
    const g = createRecollectGuard({ fetchImpl: f, sleep: async (ms) => void sleeps.push(ms), random: () => rnd.shift() ?? 0.5 })
    await g.fetch(H, { headers: { 'User-Agent': 'rotating-other' } })
    await g.fetch(H)
    await g.fetch(H)
    expect(seen.every((s) => s.ua === RECOLLECT_FIXED_USER_AGENT)).toBe(true)
    expect(sleeps).toEqual([RECOLLECT_GAP_MIN_MS, RECOLLECT_GAP_MAX_MS])
    expect(g.callCount()).toBe(3)
    expect(g.takeCaptured().map((c) => c.body)).toEqual(['{"ok":1}', '{"ok":1}', '{"ok":1}'])
    expect(g.takeCaptured()).toEqual([])
  })

  it.each([
    [403, 'http_403'],
    [429, 'http_429'],
    [503, 'http_5xx'],
    [204, 'empty_body'],
    ['throw', 'network_error'],
  ] as const)('%s 1번이면 즉시 멈추고 이후 요청은 네트워크로 안 보낸다', async (status, reason) => {
    const { f, seen } = fakeFetch([status, 200])
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    await expect(g.fetch(H)).rejects.toBeInstanceOf(RecollectHardStopError)
    await expect(g.fetch(H)).rejects.toThrow(reason)
    await expect(g.fetch('https://gw.hanatour.com/b')).rejects.toBeInstanceOf(RecollectHardStopError)
    expect(seen.length).toBe(1)
    expect(g.callCount()).toBe(1)
    expect(g.stopped()?.reason).toBe(reason)
  })

  it('빈 문자열 본문(공백만)도 빈 응답으로 멈춘다', async () => {
    const { f } = fakeFetch([200], '   ')
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    await expect(g.fetch(H)).rejects.toThrow('empty_body')
  })

  it('HTTP 하드 상한에 닿으면 멈춘다(기본 80)', async () => {
    expect(RECOLLECT_HTTP_HARD_CAP).toBe(80)
    const { f, seen } = fakeFetch([200])
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {}, httpCap: 2 })
    await g.fetch(H)
    await g.fetch(H)
    await expect(g.fetch(H)).rejects.toThrow('http_cap')
    expect(seen.length).toBe(2)
  })

  it('동시 1: 겹쳐 불러도 앞 요청이 끝난 뒤 다음을 보낸다', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const f: typeof fetch = async () => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 5))
      inFlight -= 1
      return new Response('{"a":1}', { status: 200 })
    }
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    await Promise.all([g.fetch(H), g.fetch(H), g.fetch(H)])
    expect(maxInFlight).toBe(1)
  })

  it('공급사가 아닌 호스트는 가드 없이 그대로 통과(집계·상한 제외)', async () => {
    const { f, seen } = fakeFetch([403])
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    const r = await g.fetch('https://kr.object.ncloudstorage.com/x')
    expect(r.status).toBe(403)
    expect(g.callCount()).toBe(0)
    expect(g.stopped()).toBeNull()
    expect(seen[0].ua).toBeNull()
  })
})

describe('연결 실패 원인 기록', () => {
  it('Node fetch 오류: 이름·cause 코드·짧게 자른 메시지를 남기고 URL·쿼리·헤더 값은 지운다', async () => {
    const cause = Object.assign(new Error('connect ECONNRESET 1.2.3.4:443 https://b2c-api.modetour.com/x?token=SECRETVALUE&a=1 authorization: Bearer ABC123'), { code: 'ECONNRESET' })
    const f: typeof fetch = async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause })
    }
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    const err = (await g.fetch('https://b2c-api.modetour.com/x?k=v').catch((e) => e)) as RecollectHardStopError
    expect(err).toBeInstanceOf(RecollectHardStopError)
    expect(err.reason).toBe('network_error')
    expect(err.detail?.name).toBe('TypeError')
    expect(err.detail?.message).toBe('fetch failed')
    expect(err.detail?.cause?.code).toBe('ECONNRESET')
    const json = JSON.stringify(err.detail) + JSON.stringify(g.log().map((r) => r.detail))
    expect(json).not.toMatch(/SECRETVALUE|ABC123|https?:|token=|a=1|Bearer/)
    expect(g.log().at(-1)?.detail?.cause?.code).toBe('ECONNRESET')
  })

  it('메시지는 120자로 자르고 코드는 대문자 식별자만, 문자열 오류도 안전하게', () => {
    const d = describeRecollectFetchError(Object.assign(new Error('x'.repeat(500)), { code: 'bad code!', name: 'Weird Name' }))
    expect(d.message).toHaveLength(120)
    expect(d.code).toBeUndefined()
    expect(d.name).toBeUndefined()
    expect(describeRecollectFetchError('boom')).toEqual({ message: 'boom' })
    expect(describeRecollectFetchError(null)).toEqual({})
    expect(sanitizeRecollectErrorMessage('cookie: a=b; c=d x-api-token 123 ?a=1')).not.toMatch(/a=b|123|a=1/)
  })

  it('멈춤 규칙은 그대로: 원인을 적어도 1번에 멈추고 재시도·추가 전송이 없다', async () => {
    let n = 0
    const f: typeof fetch = async () => {
      n += 1
      throw new Error('net')
    }
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    await expect(g.fetch(H)).rejects.toThrow('network_error')
    await expect(g.fetch(H)).rejects.toThrow('network_error')
    expect(n).toBe(1)
  })
})
