import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  RECOLLECT_FIXED_USER_AGENT,
  RECOLLECT_GAP_MAX_MS,
  RECOLLECT_GAP_MIN_MS,
  RECOLLECT_FETCH_TIMEOUT_MS,
  RECOLLECT_HTTP_HARD_CAP,
  RECOLLECT_TRANSIENT_RETRY_WAIT_MAX_MS,
  RECOLLECT_TRANSIENT_RETRY_WAIT_MIN_MS,
  RecollectHardStopError,
  createRecollectGuard,
  describeRecollectFetchError,
  recollectStageOfCode,
  isRecollectSupplierHost,
  isTransientRecollectFetchError,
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
  it('Node fetch 오류: name·cause code·요청 단계만 남기고 message·URL·헤더 값은 어디에도 없다', async () => {
    const cause = Object.assign(new Error('connect ECONNRESET 1.2.3.4:443 https://b2c-api.modetour.com/x?token=SECRETVALUE&a=1 authorization: Bearer ABC123'), { code: 'ECONNRESET' })
    const f: typeof fetch = async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause })
    }
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    const err = (await g.fetch('https://b2c-api.modetour.com/x?k=v').catch((e) => e)) as RecollectHardStopError
    expect(err).toBeInstanceOf(RecollectHardStopError)
    expect(err.reason).toBe('network_error')
    expect(err.detail).toEqual({ name: 'TypeError', stage: 'response_wait', cause: { name: 'Error', code: 'ECONNRESET' } })
    const json = JSON.stringify(err.detail) + JSON.stringify(g.log().map((r) => r.detail))
    expect(json).not.toMatch(/SECRETVALUE|ABC123|https?:|token|a=1|Bearer|1\.2\.3\.4|message/)
    expect(g.log().at(-1)?.detail?.cause?.code).toBe('ECONNRESET')
  })

  it('이미 멈춘 뒤 들어온 요청(나머지 병렬 요청)이 먼저 던져져도 같은 원인(name·code·단계)을 싣는다', async () => {
    const cause = Object.assign(new Error('x'), { code: 'ECONNRESET' })
    let n = 0
    const f: typeof fetch = async () => {
      n += 1
      throw Object.assign(new TypeError('fetch failed'), { cause })
    }
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    const first = (await g.fetch('https://b2c-api.modetour.com/a').catch((e) => e)) as RecollectHardStopError
    const second = (await g.fetch('https://b2c-api.modetour.com/b').catch((e) => e)) as RecollectHardStopError
    expect(n).toBe(2) // 첫 요청 + 재시도 1번, 멈춘 뒤의 두 번째 요청은 네트워크로 안 감
    expect(second.url).toBe('https://b2c-api.modetour.com/b')
    expect(second.detail).toEqual(first.detail)
    expect(second.detail?.cause?.code).toBe('ECONNRESET')
  })

  it.each([
    ['ENOTFOUND', 'dns'],
    ['EAI_AGAIN', 'dns'],
    ['ECONNREFUSED', 'connect'],
    ['UND_ERR_CONNECT_TIMEOUT', 'connect'],
    ['ETIMEDOUT', 'connect'],
    ['CERT_HAS_EXPIRED', 'tls'],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 'tls'],
    ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'tls'],
    ['ECONNRESET', 'response_wait'],
    ['UND_ERR_HEADERS_TIMEOUT', 'response_wait'],
    ['WHATEVER_NEW', 'unknown'],
    [undefined, 'unknown'],
  ] as const)('요청 단계: %s → %s', (code, stage) => {
    expect(recollectStageOfCode(code)).toBe(stage)
  })

  it('안전하지 않은 code·name 은 버리고, 문자열·null 오류도 단계 unknown 으로만', () => {
    const d = describeRecollectFetchError(Object.assign(new Error('x'.repeat(500)), { code: 'bad code!', name: 'Weird Name' }))
    expect(d).toEqual({ stage: 'unknown' })
    expect(describeRecollectFetchError('boom')).toEqual({ stage: 'unknown' })
    expect(describeRecollectFetchError(null)).toEqual({ stage: 'unknown' })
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


describe('멈춘 요청 기록(info) — 순번·경로(쿼리 값 없음)·시각', () => {
  it('첫 실패 요청의 순번·경로·시각을 남기고, 멈춘 뒤 들어온 요청에도 같은 첫 기록을 돌려준다', async () => {
    let n = 0
    const g = createRecollectGuard({
      fetchImpl: (async () => {
        n += 1
        if (n >= 2) throw Object.assign(new TypeError('fetch failed'), { cause: { name: 'Error', code: 'ECONNRESET' } })
        return new Response('{"a":1}', { status: 200 })
      }) as typeof fetch,
      sleep: async () => undefined,
      random: () => 0,
      now: () => new Date('2026-12-07T05:30:00.000Z'),
    })
    await g.fetch('https://www.modetour.com/api/ok?productNo=1&secret=ZZZ')
    const err1 = await g.fetch('https://www.modetour.com/api/second?productNo=1&secret=ZZZ').catch((e) => e)
    expect(err1).toBeInstanceOf(RecollectHardStopError)
    expect(err1.info).toEqual({ seq: 2, path: 'www.modetour.com/api/second', at: '2026-12-07T05:30:00.000Z' })
    expect(JSON.stringify(err1.info)).not.toContain('ZZZ')
    const err2 = await g.fetch('https://www.modetour.com/api/third').catch((e) => e)
    expect(err2.info).toEqual(err1.info)
    expect(err2.detail).toEqual(err1.detail)
    expect(n).toBe(3) // 정상 1 + 실패 1 + 재시도 1(재시도도 실패) — 멈춘 뒤 세 번째 요청은 안 감
  })

  it('공급사별 실제 요청 수를 센다(하루 요청 예산 확인용)', async () => {
    const { f } = fakeFetch([200])
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {}, random: () => 0, stopScope: 'supplier' })
    await g.fetch(H)
    await g.fetch(H + '?2')
    await g.fetch('https://gw.hanatour.com/x')
    expect(g.callCountFor('hanjintour')).toBe(2)
    expect(g.callCountFor('hanatour')).toBe(1)
    expect(g.callCountFor('modetour')).toBe(0)
  })
})


// ── 일시 연결 오류: 30~60초 쉬고 같은 요청 1번만 재시도, 2번 연속 실패하면 멈춤 (봉실장 12/9 16:34) ──
const netErr = (code?: string, name = 'TypeError') =>
  Object.assign(new TypeError('fetch failed'), { name, ...(code ? { cause: Object.assign(new Error('x'), { code }) } : {}) })

function scriptedFetch(steps: Array<number | Error>, body = '{"ok":1}') {
  const calls: Array<{ url: string; signal: AbortSignal | null | undefined }> = []
  let i = 0
  const f: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), signal: init?.signal })
    const s = steps[Math.min(i++, steps.length - 1)]!
    if (s instanceof Error) throw s
    return new Response(s === 204 ? null : body, { status: s })
  }
  return { f, calls }
}

describe('recollect guard — 일시 연결 오류 재시도', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('일시 오류 판정: 시간 초과·ECONNRESET·UND_ERR_SOCKET 등은 true, 403류·DNS 없음·TLS·코드 모름은 false', () => {
    for (const c of ['ECONNRESET', 'UND_ERR_SOCKET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']) {
      expect(isTransientRecollectFetchError(netErr(c)), c).toBe(true)
    }
    expect(isTransientRecollectFetchError(Object.assign(new Error('t'), { name: 'TimeoutError' }))).toBe(true)
    expect(isTransientRecollectFetchError(Object.assign(new Error('t'), { name: 'AbortError' }))).toBe(true)
    expect(isTransientRecollectFetchError(netErr('ENOTFOUND'))).toBe(false)
    expect(isTransientRecollectFetchError(netErr('ERR_TLS_CERT_ALTNAME_INVALID'))).toBe(false)
    expect(isTransientRecollectFetchError(netErr())).toBe(false)
    expect(isTransientRecollectFetchError(new Error('net'))).toBe(false)
  })

  it('1번 실패 → 30~60초(무작위) 쉬고 같은 요청 1번 재시도 → 성공하면 멈추지 않는다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { f, calls } = scriptedFetch([netErr('ECONNRESET'), 200])
    const sleeps: number[] = []
    const g = createRecollectGuard({ fetchImpl: f, sleep: async (ms) => void sleeps.push(ms), random: () => 0.5 })
    const res = await g.fetch(H)
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('{"ok":1}')
    expect(calls.map((c) => c.url)).toEqual([H, H])
    expect(sleeps).toEqual([RECOLLECT_TRANSIENT_RETRY_WAIT_MIN_MS + Math.floor(0.5 * (RECOLLECT_TRANSIENT_RETRY_WAIT_MAX_MS - RECOLLECT_TRANSIENT_RETRY_WAIT_MIN_MS + 1))])
    expect(sleeps[0]).toBeGreaterThanOrEqual(30_000)
    expect(sleeps[0]).toBeLessThanOrEqual(60_000)
    expect(g.stopped()).toBeNull()
    expect(g.callCount()).toBe(2)
  })

  it('대기 범위 양 끝(random 0 → 30초, 거의 1 → 60초)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const [r, want] of [[0, 30_000], [0.9999999, 60_000]] as const) {
      const { f } = scriptedFetch([netErr('ETIMEDOUT'), 200])
      const sleeps: number[] = []
      const g = createRecollectGuard({ fetchImpl: f, sleep: async (ms) => void sleeps.push(ms), random: () => r })
      await g.fetch(H)
      expect(sleeps).toEqual([want])
    }
  })

  it('2번 연속 실패하면 network_error 로 멈추고(재시도는 딱 1번), 오류 code·단계가 기록된다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { f, calls } = scriptedFetch([netErr('ECONNRESET'), netErr('UND_ERR_SOCKET'), 200])
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {}, random: () => 0 })
    const err = await g.fetch(H).catch((e) => e)
    expect(err).toBeInstanceOf(RecollectHardStopError)
    expect(err.reason).toBe('network_error')
    expect(err.detail).toEqual({ name: 'TypeError', stage: 'response_wait', cause: { name: 'Error', code: 'UND_ERR_SOCKET' } })
    expect(calls).toHaveLength(2)
    // 멈춘 뒤 요청은 네트워크로 안 간다
    await expect(g.fetch(H)).rejects.toThrow('network_error')
    expect(calls).toHaveLength(2)
    expect(g.log().at(-1)).toMatchObject({ stop: 'network_error', detail: { stage: 'response_wait' } })
    const logged = warn.mock.calls.map((c) => JSON.stringify(c[1]))
    expect(logged.some((l) => l.includes('ECONNRESET') && l.includes('response_wait'))).toBe(true)
    expect(logged.some((l) => l.includes('UND_ERR_SOCKET'))).toBe(true)
  })

  it('일시 오류가 아니면(DNS 없음·코드 모름) 재시도 없이 바로 멈춘다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const e of [netErr('ENOTFOUND'), netErr(), new Error('net')]) {
      const { f, calls } = scriptedFetch([e, 200])
      const sleeps: number[] = []
      const g = createRecollectGuard({ fetchImpl: f, sleep: async (ms) => void sleeps.push(ms) })
      await expect(g.fetch(H)).rejects.toMatchObject({ reason: 'network_error' })
      expect(calls).toHaveLength(1)
      expect(sleeps).toEqual([])
    }
  })

  it('403·429·5xx·빈 응답은 재시도 없이 즉시 멈춘다(요청 1번)', async () => {
    for (const [status, reason] of [[403, 'http_403'], [429, 'http_429'], [503, 'http_5xx'], [204, 'empty_body']] as const) {
      const { f, calls } = scriptedFetch([status, 200])
      const sleeps: number[] = []
      const g = createRecollectGuard({ fetchImpl: f, sleep: async (ms) => void sleeps.push(ms) })
      await expect(g.fetch(H)).rejects.toMatchObject({ reason })
      expect(calls).toHaveLength(1)
      expect(sleeps).toEqual([])
    }
  })

  it('재시도에서 403 이 오면 그 즉시 멈춘다(재시도는 1번뿐)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { f, calls } = scriptedFetch([netErr('ECONNRESET'), 403, 200])
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    await expect(g.fetch(H)).rejects.toMatchObject({ reason: 'http_403' })
    expect(calls).toHaveLength(2)
  })

  it('fake timers: 기본 sleep 으로 30~60초가 실제로 지나야 재시도가 나간다', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { f, calls } = scriptedFetch([netErr('ECONNRESET'), 200])
    const g = createRecollectGuard({ fetchImpl: f, random: () => 0 })
    const p = g.fetch(H)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect((await p).status).toBe(200)
    expect(calls).toHaveLength(2)
  })

  it('요청마다 AbortSignal.timeout(30000), 호출자 signal 과 함께 걸린다', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout')
    const { f, calls } = scriptedFetch([200])
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    await g.fetch(H)
    expect(RECOLLECT_FETCH_TIMEOUT_MS).toBe(30_000)
    expect(spy).toHaveBeenCalledWith(30_000)
    expect(calls[0]!.signal).toBeInstanceOf(AbortSignal)
    expect(calls[0]!.signal!.aborted).toBe(false)
  })

  it('시간 초과(TimeoutError)는 일시 오류로 보고 1번 재시도, 호출자가 직접 취소한 요청은 재시도하지 않는다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const timeoutErr = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })
    const a = scriptedFetch([timeoutErr, 200])
    const ga = createRecollectGuard({ fetchImpl: a.f, sleep: async () => {} })
    expect((await ga.fetch(H)).status).toBe(200)
    expect(a.calls).toHaveLength(2)

    const ac = new AbortController()
    ac.abort()
    const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' })
    const b = scriptedFetch([abortErr, 200])
    const gb = createRecollectGuard({ fetchImpl: b.f, sleep: async () => {} })
    await expect(gb.fetch(H, { signal: ac.signal })).rejects.toMatchObject({ reason: 'network_error', detail: { name: 'AbortError', stage: 'unknown' } })
    expect(b.calls).toHaveLength(1)
  })

  it('본문 읽는 중 끊겨도(UND_ERR_BODY_TIMEOUT) 같은 방식으로 1번 재시도한다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let n = 0
    const f: typeof fetch = async () => {
      n += 1
      if (n === 1) {
        const r = new Response('x')
        ;(r as { text: () => Promise<string> }).text = async () => {
          throw netErr('UND_ERR_BODY_TIMEOUT')
        }
        return r
      }
      return new Response('{"ok":1}')
    }
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
    expect(await (await g.fetch(H)).text()).toBe('{"ok":1}')
    expect(n).toBe(2)
  })

  it('network_error 멈춤만 resumeSupplier 로 풀리고(쿨다운 뒤 이어서), 403 멈춤은 풀리지 않는다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const A = 'https://gw.hanatour.com/a'
    const B = 'https://www.verygoodtour.com/b'
    const steps: Array<number | Error> = [netErr('ECONNRESET'), netErr('ECONNRESET'), 200, 403]
    const { f, calls } = scriptedFetch(steps)
    const g = createRecollectGuard({ fetchImpl: f, sleep: async () => {}, stopScope: 'supplier' })
    await expect(g.fetch(A)).rejects.toMatchObject({ reason: 'network_error' })
    expect(g.stoppedFor('hanatour')?.reason).toBe('network_error')
    expect(g.resumeSupplier('hanatour')).toBe(true)
    expect(g.stoppedFor('hanatour')).toBeNull()
    expect((await g.fetch(A)).status).toBe(200)
    await expect(g.fetch(B)).rejects.toMatchObject({ reason: 'http_403' })
    expect(g.resumeSupplier('verygoodtour')).toBe(false)
    expect(g.stoppedFor('verygoodtour')?.reason).toBe('http_403')
    expect(calls).toHaveLength(4)
  })
})
