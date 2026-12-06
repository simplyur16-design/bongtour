import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { runYbtourGateRecording } from '../../scripts/record-ybtour-taiwan-gate-fixture'

// 공급사 호출 0 — 가짜 fetch 만. 부분 녹화 seed 재사용·정지 시 저장을 확인한다(봉실장 22:19 '돌리기 전에 확인').
const SEED = path.join(process.cwd(), 'lib/test-support/__fixtures__/ybtour-gate-seed-1.json')

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ybgate-'))
  const partialPath = path.join(dir, 'exchanges.json.partial.json')
  fs.copyFileSync(SEED, partialPath)
  return { partialPath, fixturePath: path.join(dir, 'exchanges.json') }
}

function fakeFetch() {
  const sent: string[] = []
  const f: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url
    if (/ybtour\.co\.kr/.test(url)) sent.push(url)
    return new Response('{"x":1}', { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return { f, sent }
}

describe('녹화 seed 재사용·정지 시 부분 저장', () => {
  it('seed 에 있는 요청(available-date/day)은 다시 보내지 않고, 새 호출 상한 0이면 네트워크 0으로 멈추며 seed 를 그대로 남긴다', async () => {
    const p = tmp()
    const { f, sent } = fakeFetch()
    const r = await runYbtourGateRecording({ fetchImpl: f, ...p, callCap: 0, sleep: async () => {} })
    expect(sent).toEqual([])
    expect(r.calls).toBe(0)
    expect(r.seeded).toBe(1)
    expect(r.stop?.reason).toBe('call_cap')
    const saved = JSON.parse(fs.readFileSync(p.partialPath, 'utf8'))
    expect(saved.exchanges.map((x: { url: string }) => x.url)).toEqual(['https://papi.ybtour.co.kr/pkg/goods/CIP1107/available-date/day'])
    expect(fs.existsSync(p.fixturePath)).toBe(false)
  })

  it('정지한 회차의 새 응답은 partial 에 더해져 다음 회차에서 재요청 0', async () => {
    const p = tmp()
    const a = fakeFetch()
    const r1 = await runYbtourGateRecording({ fetchImpl: a.f, ...p, callCap: 1, sleep: async () => {} })
    expect(a.sent).toHaveLength(1)
    expect(a.sent[0]).not.toContain('available-date')
    expect(r1.stop?.reason).toBe('call_cap')
    const saved = JSON.parse(fs.readFileSync(p.partialPath, 'utf8'))
    expect(saved.exchanges).toHaveLength(2)
    expect(saved.exchanges[1].url).toBe(a.sent[0])

    const b = fakeFetch()
    const r2 = await runYbtourGateRecording({ fetchImpl: b.f, ...p, callCap: 0, sleep: async () => {} })
    expect(b.sent).toEqual([])
    expect(r2.seeded).toBe(2)
  })
})
