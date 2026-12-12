import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildListingDiag, parseListingDiagStages, sanitizeStderrTail } from '@/lib/parse2/recollect/listing-diag'
import { KyowonListingStopError, runKyowonContent, type KyowonContentOps } from '@/lib/parse2/recollect/run-1207-kyowontour-content'
import { spawnListingDiscoverPython } from '@/lib/register-listing-discover-spawn'
import { runInSupplierRegularJob } from '@/lib/supplier-request-gate'

// 공급사 호출 0 — 가짜 stderr·stdout·가짜 수집기만. 파이썬은 공급사에 접속하지 않는 가짜 모듈 대신 소스 문자열만 검사.
describe('목록 진단 값 정리', () => {
  it('stderr 마지막 줄: 주소·쿼리·쿠키·헤더·긴 토큰을 지운다', () => {
    const err = [
      '[listing-discover-kyowontour] slot=a urls=0',
      '[listing-discover-kyowontour] browse fail Page.goto: Timeout 48000ms exceeded. navigating to "https://www.kyowontour.com/?tourCode=ABC12345&sid=zzz", waiting until "domcontentloaded" cookie: JSESSIONID=abcdef0123456789abcdef0123456789',
      '',
    ].join('\n')
    const t = sanitizeStderrTail(err)!
    expect(t).toContain('Timeout 48000ms exceeded')
    expect(t).not.toMatch(/https?:|kyowontour\.com|tourCode|sid=|JSESSIONID|abcdef0123|zzz/i)
    expect(t.length).toBeLessThanOrEqual(200)
  })
  it('마지막 줄이 정상 요약이어도 그 앞의 오류 줄을 고르고, 로그 머리말은 지우지 않으며 토큰만 지운다', () => {
    const err = [
      '[listing-discover-kyowontour] slot=a urls=0',
      '[listing-discover-kyowontour] browse fail Page.goto: Timeout 48000ms exceeded. token=abcdef0123456789abcdef0123456789',
      '[listing-discover-kyowontour] slot-end a urls=0',
      '',
    ].join('\n')
    const t = sanitizeStderrTail(err)!
    expect(t).toContain('[listing-discover-kyowontour] browse fail Page.goto: Timeout 48000ms exceeded')
    expect(t).not.toMatch(/abcdef0123|slot-end/)
    // 오류 줄이 없으면 마지막 줄
    expect(sanitizeStderrTail('[x] a\n[x] slot-end b urls=2\n')).toBe('[x] slot-end b urls=2')
    // 숫자 든 긴 덩어리는 토큰
    expect(sanitizeStderrTail('[x] fail a1b2c3d4e5f6a1b2c3d4e5f6a1b2')).toBe('[x] fail <token>')
  })
  it('stderr 가 비면 null, 마지막 한 줄만 쓴다', () => {
    expect(sanitizeStderrTail('')).toBeNull()
    expect(sanitizeStderrTail('a\nb\n\n')).toBe('b')
  })
  it('stdout diag: 단계 이름·ms·n·err(클래스 이름)만, 시작 시각 + ms 로 시각을 붙인다. 형식이 틀린 칸·값은 버린다', () => {
    const start = Date.parse('2026-12-07T00:00:00Z')
    const out = JSON.stringify({
      ok: true,
      results: [],
      diag: [
        { s: 'start_wait_begin', ms: 1200 },
        { s: 'start_wait_end', ms: 13200 },
        { s: 'home_connect_begin', ms: 13300 },
        { s: 'home_connect_fail', ms: 61300, err: 'TimeoutError' },
        { s: 'BAD STAGE', ms: 1 },
        { s: 'slot_end', ms: 'x' },
        { s: 'labels_read', ms: 5, n: 7, url: 'https://x/?a=1', cookie: 'c=1' },
        { s: 'x', ms: 5, err: 'has space & url://' },
      ],
    })
    const st = parseListingDiagStages(out, start)
    expect(st.map((x) => x.stage)).toEqual(['start_wait_begin', 'start_wait_end', 'home_connect_begin', 'home_connect_fail', 'labels_read', 'x'])
    expect(st[3]).toEqual({ stage: 'home_connect_fail', ms: 61300, at: '2026-12-07T00:01:01.300Z', err: 'TimeoutError' })
    expect(Object.keys(st[4]!).sort()).toEqual(['at', 'ms', 'n', 'stage'])
    expect(st[5]!.err).toBeUndefined()
    expect(parseListingDiagStages('not json', start)).toEqual([])
  })
  it('buildListingDiag: 종료 코드·시작 시각·꼬리·단계', () => {
    const d = buildListingDiag({ stdout: '{"ok":false,"diag":[{"s":"fatal","ms":10,"err":"RuntimeError"}]}', stderr: 'x fatal boom', exitCode: 1, startedAtMs: 0 })
    expect(d).toMatchObject({ startedAt: '1970-01-01T00:00:00.000Z', exitCode: 1, stderrTail: 'x fatal boom' })
    expect(d.stages[0]!.stage).toBe('fatal')
  })
})

describe('교원 목록 진단: 실행기가 stop.info 에 남긴다', () => {
  it('목록이 비면 stop.info.listingDiag 에 단계·꼬리가 들어가고 다른 칸은 그대로', async () => {
    const diag = buildListingDiag({ stdout: '{"ok":true,"results":[],"diag":[{"s":"home_connect_fail","ms":60000,"err":"TimeoutError"}]}', stderr: 'browse fail timeout', exitCode: 0, startedAtMs: Date.parse('2026-12-07T00:00:00Z') })
    const ops = {
      now: () => new Date('2026-12-07T00:05:00Z'),
      knownTourCodes: async () => new Set<string>(),
      discover: async (slot: { id: string }) => {
        throw new KyowonListingStopError('listing_empty', slot.id, undefined, diag)
      },
      collectContent: async () => null,
      collectPrice: async () => null,
      putPrivateJson: async () => {},
      httpCalls: () => 0,
    } as unknown as KyowonContentOps
    const r = await runKyowonContent(ops, [{ id: 's1', searchWord: '스페인', kind: 'package' }], { runId: 'r', reportKey: 'r/report.json' })
    expect(r.stop?.reason).toBe('listing_empty')
    expect(r.stop?.info?.path).toBe('playwright:listing:s1')
    expect(r.stop?.info?.listingDiag?.stderrTail).toBe('browse fail timeout')
    expect(r.stop?.info?.listingDiag?.stages[0]).toMatchObject({ stage: 'home_connect_fail', err: 'TimeoutError' })
    expect(JSON.stringify(r)).not.toMatch(/https?:/)
  })
})

describe('spawn onDiag: 가짜 파이썬 모듈(공급사 접속 0)로 stdout·stderr 를 받는다', () => {
  it('정상 종료와 비정상 종료 모두 onDiag 호출, 없으면 동작 그대로', async () => {
    const mod = `tmp_diag_${process.pid}`
    const real = path.join(process.cwd(), mod)
    fs.mkdirSync(real)
    try {
      fs.writeFileSync(path.join(real, '__init__.py'), '')
      fs.writeFileSync(
        path.join(real, 'main.py'),
        'import sys, json\nsys.stdin.read()\nprint("[x] last stderr line", file=sys.stderr)\nprint(json.dumps({"ok": True, "results": [{"id": "a", "urls": []}], "diag": [{"s": "slot_end", "ms": 3, "n": 0}]}))\n',
      )
      // 02:00 정기 작업 밖에서는 파이썬을 띄우지 않는다(공급사 요청 문)
      await expect(spawnListingDiscoverPython({ module: `${mod}.main`, slots: [{ id: 'a', searchWord: 'x', seedOriginUrl: '' }], timeoutMs: 20_000 })).rejects.toThrow(/outside 02:00 regular job/)
      // 운영에서 실제로 띄우는 곳(02:00 정기 작업 안)과 같은 조건에서 onDiag 를 확인한다
      await runInSupplierRegularJob('price-window-0200', async () => {
        let got: { stdout: string; stderr: string; exitCode: number | null; startedAtMs: number } | null = null
        const out = await spawnListingDiscoverPython({ module: `${mod}.main`, slots: [{ id: 'a', searchWord: 'x', seedOriginUrl: '' }], timeoutMs: 20_000, onDiag: (d) => void (got = d) })
        expect(out).toEqual([{ id: 'a', urls: [] }])
        expect(got).not.toBeNull()
        const g = got as unknown as { stderr: string; exitCode: number | null }
        expect(g.exitCode).toBe(0)
        expect(sanitizeStderrTail(g.stderr)).toBe('[x] last stderr line')
        expect(parseListingDiagStages((got as unknown as { stdout: string }).stdout, 0)[0]).toMatchObject({ stage: 'slot_end', ms: 3, n: 0 })
        // 비정상 종료: 호출은 거절되지만 onDiag 에는 종료 코드와 꼬리가 먼저 온다
        fs.writeFileSync(path.join(real, 'bad.py'), 'import sys\nsys.stdin.read()\nprint("[x] fatal RuntimeError", file=sys.stderr)\nprint("{\\"ok\\": false, \\"results\\": [], \\"diag\\": [{\\"s\\": \\"fatal\\", \\"ms\\": 2, \\"err\\": \\"RuntimeError\\"}]}")\nsys.exit(1)\n')
        let bad: { stdout: string; stderr: string; exitCode: number | null; startedAtMs: number } | null = null
        await expect(spawnListingDiscoverPython({ module: `${mod}.bad`, slots: [{ id: 'a', searchWord: 'x', seedOriginUrl: '' }], timeoutMs: 20_000, onDiag: (d) => void (bad = d) })).rejects.toThrow()
        const b = bad as unknown as { stdout: string; stderr: string; exitCode: number | null }
        expect(b.exitCode).toBe(1)
        expect(sanitizeStderrTail(b.stderr)).toBe('[x] fatal RuntimeError')
        expect(parseListingDiagStages(b.stdout, 0)[0]).toMatchObject({ stage: 'fatal', err: 'RuntimeError' })
      })
    } finally {
      fs.rmSync(real, { recursive: true, force: true })
    }
  })
})

describe('파이썬 소스: 시간 값은 그대로, 진단만 추가', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'scripts/listing_discover_kyowontour/main.py'), 'utf8')
  it('GOTO_TIMEOUT_MS·시작 대기(_pause_s)·PAUSE 값은 바뀌지 않았다', () => {
    expect(src).toMatch(/^GOTO_TIMEOUT_MS = 48000$/m)
    expect(src).toMatch(/^PAUSE_MS_MIN = 10000$/m)
    expect(src).toMatch(/^PAUSE_MS_MAX = 16000$/m)
    expect(src).toContain('return (PAUSE_MS_MIN + random.randint(0, PAUSE_MS_MAX - PAUSE_MS_MIN)) / 1000.0')
  })
  it('단계 표시: 시작 대기·홈 연결 시작/성공/실패·종료, 값은 오류 클래스 이름만', () => {
    for (const s of ['start_wait_begin', 'start_wait_end', 'home_connect_begin', 'home_connect_ok', 'home_connect_fail', 'slot_end', 'fatal']) expect(src).toContain(`_mark("${s}"`)
    expect(src).toContain('type(ge).__name__')
    expect(src).not.toMatch(/_mark\([^)]*\{e\}/)
  })
})
