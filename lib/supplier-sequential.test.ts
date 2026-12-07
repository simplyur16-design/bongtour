import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { seqAll, seqGap, seqGapRangeMs, seqMap, seqSkip, setSeqOwnerCheck, setSupplierSeqSleep } from '@/lib/supplier-sequential'
import { fetchModetourRegisterDetailBundle } from '@/lib/modetour-register-api-detail'
import { fetchYbtourRegisterDetailBundle } from '@/lib/ybtour-register-api-detail'
import { fetchHanatourRegisterDetailBundle } from '@/lib/hanatour-register-api-detail'

/** 동시에 진행 중인 요청 수의 최대값을 재는 가짜 fetch */
function makeFakeFetch() {
  const state = { inFlight: 0, maxInFlight: 0, calls: [] as string[] }
  const fake = vi.fn(async (input: unknown) => {
    state.inFlight += 1
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight)
    state.calls.push(String(input))
    await new Promise((r) => setTimeout(r, 5))
    state.inFlight -= 1
    return new Response(JSON.stringify({ result: {} }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  return { fake, state }
}

describe('supplier-sequential helper (동시 1개)', () => {
  it('seqAll: 작업을 앞에서부터 하나씩 실행하고 결과 순서를 지킨다', async () => {
    let inFlight = 0
    let max = 0
    const task = (v: number) => async () => {
      inFlight += 1
      max = Math.max(max, inFlight)
      await new Promise((r) => setTimeout(r, 3))
      inFlight -= 1
      return v
    }
    const out = await seqAll('modetour', [task(1), seqSkip, task(3), task(4)])
    expect(out).toEqual([1, null, 3, 4])
    expect(max).toBe(1)
  })

  it('seqAll: 앞 작업이 던지면 뒤 작업은 시작하지 않는다', async () => {
    const later = vi.fn(async () => 1)
    await expect(
      seqAll('modetour', [
        async () => {
          throw new Error('stop')
        },
        later,
      ]),
    ).rejects.toThrow('stop')
    expect(later).not.toHaveBeenCalled()
  })

  it('seqAll: 요청 사이에만 공급사 규칙 간격을 둔다 (한진·하나·노랑 4~7초, 그 밖 5~8초)', async () => {
    const sleeps: number[] = []
    const sleep = async (ms: number) => {
      sleeps.push(ms)
    }
    await seqAll('modetour', [async () => 1, seqSkip, async () => 2, async () => 3], { sleep, random: () => 0 })
    expect(sleeps).toEqual([5_000, 5_000])
    sleeps.length = 0
    await seqAll('ybtour', [async () => 1, async () => 2], { sleep, random: () => 0.999999 })
    expect(sleeps).toEqual([7_000])
    expect(seqGapRangeMs('hanatour')).toEqual({ minMs: 4_000, maxMs: 7_000 })
    expect(seqGapRangeMs('hanjintour')).toEqual({ minMs: 4_000, maxMs: 7_000 })
    expect(seqGapRangeMs('verygoodtour')).toEqual({ minMs: 5_000, maxMs: 8_000 })
    expect(seqGapRangeMs('kyowontour')).toEqual({ minMs: 5_000, maxMs: 8_000 })
    expect(seqGapRangeMs('lottetour')).toEqual({ minMs: 5_000, maxMs: 8_000 })
  })

  it('seqMap: 항목을 하나씩 처리한다', async () => {
    let inFlight = 0
    let max = 0
    const out = await seqMap('hanatour', [1, 2, 3, 4], async (n) => {
      inFlight += 1
      max = Math.max(max, inFlight)
      await new Promise((r) => setTimeout(r, 2))
      inFlight -= 1
      return n * 2
    })
    expect(out).toEqual([2, 4, 6, 8])
    expect(max).toBe(1)
  })
})

describe('가짜 fetch 로 본 실제 경로 — 동시에 진행 중인 요청은 최대 1개', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('모두투어 상세 번들(6종 요청): 최대 동시 1', async () => {
    const { fake, state } = makeFakeFetch()
    vi.stubGlobal('fetch', fake)
    await fetchModetourRegisterDetailBundle('https://www.modetour.com/package/12345', { includeOptShop: true, includeFlight: true })
    expect(state.calls.length).toBeGreaterThanOrEqual(5)
    expect(state.maxInFlight).toBe(1)
  })

  it('노랑풍선 상세 번들(notice+schedule): 최대 동시 1', async () => {
    const { fake, state } = makeFakeFetch()
    vi.stubGlobal('fetch', fake)
    await fetchYbtourRegisterDetailBundle('https://www.ybtour.co.kr/product/detail.yb?goodsCd=GDS123&evCd=EVT123', { includeTourDetail: false }).catch(() => null)
    expect(state.calls.length).toBeGreaterThanOrEqual(2)
    expect(state.maxInFlight).toBe(1)
  })

  it('하나투어 상품정보: 최대 동시 1', async () => {
    const { fake, state } = makeFakeFetch()
    vi.stubGlobal('fetch', fake)
    await fetchHanatourRegisterDetailBundle('https://www.hanatour.com/trp/pkg/CHPC0PKG0000M200?pkgCd=AAP1234000').catch(() => null)
    expect(state.calls.length).toBeGreaterThanOrEqual(2)
    expect(state.maxInFlight).toBe(1)
  })
})

describe('setSupplierSeqSleep (라이브 게이트 대기 주입)', () => {
  afterEach(() => {
    setSupplierSeqSleep(null)
    vi.unstubAllEnvs()
  })
  it('VITEST 밖에서도 주입한 대기 함수가 실제 setTimeout 대신 불리고, 간격 범위는 그대로 전달된다', async () => {
    vi.stubEnv('VITEST', '')
    const waited: number[] = []
    setSupplierSeqSleep(async (ms) => {
      waited.push(ms)
    })
    await seqGap('modetour')
    const { minMs, maxMs } = seqGapRangeMs('modetour')
    expect(waited).toHaveLength(1)
    expect(waited[0]).toBeGreaterThanOrEqual(minMs)
    expect(waited[0]).toBeLessThanOrEqual(maxMs)
  })
})

describe('화면 번들 안전 — supplier-sequential 은 서버 전용 모듈을 import 하지 않는다', () => {
  afterEach(() => {
    setSeqOwnerCheck(() => false)
    vi.unstubAllEnvs()
  })
  it('소스에 node:* · active-1206 import 가 없다(#259 배포 실패 재발 방지)', () => {
    const src = readFileSync('lib/supplier-sequential.ts', 'utf8')
    const imports = src.split('\n').filter((l) => /^\s*import\s/.test(l))
    for (const l of imports) {
      expect(l).not.toMatch(/node:/)
      expect(l).not.toMatch(/active-1206/)
    }
  })
  it('등록된 러너 판정이 true 면 VITEST 밖에서도 간격 없이 바로 지나간다(가드가 이미 쉬는 구간)', async () => {
    vi.stubEnv('VITEST', '')
    setSeqOwnerCheck(() => true)
    const waited: number[] = []
    setSupplierSeqSleep(async (ms) => {
      waited.push(ms)
    })
    await seqGap('modetour')
    setSupplierSeqSleep(null)
    expect(waited).toHaveLength(0)
  })
  it('active-1206 을 불러오면 러너 안 판정이 등록되어 러너 안에서는 간격을 건너뛴다', async () => {
    const { runAsRecollect1206Owner } = await import('@/lib/parse2/recollect/active-1206')
    vi.stubEnv('VITEST', '')
    const waited: number[] = []
    setSupplierSeqSleep(async (ms) => {
      waited.push(ms)
    })
    await runAsRecollect1206Owner(() => seqGap('modetour'))
    await seqGap('modetour')
    setSupplierSeqSleep(null)
    expect(waited).toHaveLength(1)
  })
})
