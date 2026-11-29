/**
 * REGRESSION-FREEZE[photo-nightly-audit-cap-1130]: 가짜 시계로 진입 건너뜀·도중 중단·여유 있을 때 완주, 타임아웃 증가 없음 — manifest
 */
import { describe, expect, it } from 'vitest'
import type { AcquireInput, AcquireResult } from '@/lib/photo-autofill-acquire'
import type { PhotoException } from '@/lib/photo-exception-list'
import { readFileSync } from 'node:fs'
import {
  checkPhotoUrl,
  isNightlyAuditWindowKst,
  NIGHTLY_HEAD_ATTEMPT_BUDGET_MS,
  NIGHTLY_HEAD_GAP_MS,
  NIGHTLY_HEAD_JITTER_MS,
  NIGHTLY_HEAD_TIMEOUT_MS,
  NIGHTLY_MAX_PRODUCTS_PER_RUN,
  NIGHTLY_MAX_REPLACEMENTS_PER_RUN,
  nightlyProductWindow,
  planDuplicateIssues,
  runPublicPhotoNightlyAudit,
  shouldSkipNightlyHeadForOverallCap,
  type NightlyDeps,
  type PublicProductPhotos,
} from '@/lib/photo-nightly-audit'
import { overallDeadlineAtMs, PHOTO_RUN_STAGE_MIN_REMAINING_MS, shouldSkipStageForOverallCap } from '@/lib/photo-run-order-cap-1129'
import { parseReplaceNote } from '@/lib/photo-slot-apply'

function product(id: string, createdAt: string, photos: Array<{ url: string; extId: string; manual?: boolean }>, cover?: { url: string; extId: string }): PublicProductPhotos {
  return {
    id,
    createdAt,
    destination: '이스탄불',
    primaryDestination: null,
    bgImageUrl: cover?.url ?? null,
    bgImageExternalId: cover?.extId ?? null,
    bgImageSourceUrl: null,
    bgImageSource: 'Pexels',
    bgImageRehostSearchLabel: 'Blue Mosque',
    schedule: JSON.stringify(
      photos.map((p, i) => ({
        day: i + 1,
        title: `${id} ${i + 1}일차 제목`,
        description: '설명 그대로',
        routeText: '이스탄불 - 블루모스크 - 그랜드바자르',
        price: 'DO-NOT-TOUCH',
        imageUrl: p.url,
        imageSource: { source: 'Pexels', photographer: 'A', originalLink: '', externalId: p.extId },
        ...(p.manual ? { imageManualSelected: true } : {}),
      })),
    ),
  }
}

function okAcquire(tag: string) {
  let n = 0
  return async (input: AcquireInput): Promise<AcquireResult> => ({
    ok: true,
    tried: [],
    photo: {
      ok: true,
      url: `https://cdn.example.com/${tag}-${++n}.webp`,
      bytes: 100_000,
      width: 1800,
      source: 'Pexels',
      photographer: 'B',
      originalLink: `https://www.pexels.com/photo/blue-mosque-${tag}${n}/`,
      externalId: `${tag}${n}`,
      sight: 'Blue Mosque',
      matched: 'blue mosque',
      query: 'Blue Mosque',
    },
  })
}

function harness(products: PublicProductPhotos[], opts: { status?: (url: string) => number | 'throw'; acquire?: NightlyDeps['acquire'] } = {}) {
  const db = new Map(products.map((p) => [p.id, { ...p }]))
  const exceptions: PhotoException[] = []
  const replaceNotes: Array<{ productId: string; day: number; sourceType: string; notes: string }> = []
  const heads: string[] = []
  let pauses = 0
  let inFlight = 0
  let maxInFlight = 0
  const deps: NightlyDeps = {
    listProducts: async () => [...db.values()].map((p) => ({ ...p })),
    head: async (url) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      try {
        await Promise.resolve()
        heads.push(url)
        const s = opts.status?.(url) ?? 200
        if (s === 'throw') throw new Error('timeout')
        return { status: s }
      } finally {
        inFlight--
      }
    },
    pause: async () => {
      pauses++
    },
    acquire: opts.acquire ?? okAcquire('n'),
    writeSchedule: async (id, expected, next) => {
      const p = db.get(id)!
      if (p.schedule !== expected) return false
      p.schedule = next
      return true
    },
    writeCover: async (id, expectedUrl, data) => {
      const p = db.get(id)!
      if (p.bgImageUrl !== expectedUrl) return false
      p.bgImageUrl = String(data.bgImageUrl)
      return true
    },
    recordException: async (e) => void exceptions.push(e),
    recordReplace: async (r) => void replaceNotes.push(r),
    now: () => new Date('2026-11-14T13:30:00Z'),
  }
  return { deps, db, exceptions, replaceNotes, heads, stats: () => ({ pauses, maxInFlight }) }
}

describe('photo-nightly-audit: 야간 구간·점검 대상', () => {
  it('KST 22시~다음날 6시 전 구간만 야간', () => {
    const kst = (h: number) => new Date(Date.UTC(2026, 10, 14, h - 9, 15))
    expect(isNightlyAuditWindowKst(kst(22))).toBe(true)
    expect(isNightlyAuditWindowKst(kst(23))).toBe(true)
    expect(isNightlyAuditWindowKst(new Date(Date.UTC(2026, 10, 14, 15, 15)))).toBe(true)
    expect(isNightlyAuditWindowKst(kst(5))).toBe(true)
    expect(isNightlyAuditWindowKst(kst(6))).toBe(false)
    expect(isNightlyAuditWindowKst(kst(14))).toBe(false)
  })

  it('한 번에 점검하는 상품 수는 상한이 있고 밤마다 돌아간다', () => {
    const list = Array.from({ length: NIGHTLY_MAX_PRODUCTS_PER_RUN * 2 + 5 }, (_, i) => ({ id: `p${String(i).padStart(4, '0')}` }))
    const a = nightlyProductWindow(list, new Date('2026-11-14T13:00:00Z'))
    const b = nightlyProductWindow(list, new Date('2026-11-15T13:00:00Z'))
    expect(a).toHaveLength(NIGHTLY_MAX_PRODUCTS_PER_RUN)
    expect(a.map((x) => x.id)).not.toEqual(b.map((x) => x.id))
  })
})

describe('photo-nightly-audit: 깨짐 확인(재시도 1회, 외부 장애는 SKIP)', () => {
  const noPause = async () => {}
  it('404 가 재확인에서도 404 면 깨짐', async () => {
    let n = 0
    const r = await checkPhotoUrl('https://x/a.jpg', async () => ({ status: (n++, 404) }), noPause)
    expect(r.outcome).toBe('broken')
    expect(n).toBe(2)
  })
  it('첫 시도만 실패하고 재확인에서 200 이면 정상', async () => {
    const seq = [404, 200]
    const r = await checkPhotoUrl('https://x/a.jpg', async () => ({ status: seq.shift()! }), noPause)
    expect(r.outcome).toBe('ok')
  })
  it('5xx·429·시간초과는 깨짐이 아니라 SKIP+사유, 읽기는 최대 2번', async () => {
    for (const status of [503, 429]) {
      let n = 0
      const r = await checkPhotoUrl('https://x/a.jpg', async () => ({ status: (n++, status) }), noPause)
      expect(r.outcome, String(status)).toBe('skip')
      expect(n).toBe(2)
    }
    let t = 0
    const r = await checkPhotoUrl('https://x/a.jpg', async () => {
      t++
      throw new Error('abort')
    }, noPause)
    expect(r).toMatchObject({ outcome: 'skip', reason: 'Error' })
    expect(t).toBe(2)
  })
})

describe('photo-nightly-audit: 공개 상품 사이 중복은 대표만', () => {
  it('대표가 다른 상품과 같아도 교체 대상으로 올리지 않는다', () => {
    const a = product('A', '2026-01-01', [{ url: 'https://cdn.example.com/1.webp', extId: '100' }], { url: 'https://cdn.example.com/ca.webp', extId: '900' })
    const b = product('B', '2026-02-01', [{ url: 'https://cdn.example.com/2.webp', extId: '100' }], { url: 'https://cdn.example.com/cb.webp', extId: '900' })
    expect(planDuplicateIssues([b, a])).toEqual([])
  })

  it('대표가 다른 상품의 일차 사진과만 같으면 중복이 아니다', () => {
    const a = product('A', '2026-01-01', [{ url: 'https://cdn.example.com/1.webp', extId: '100' }])
    const b = product('B', '2026-02-01', [], { url: 'https://cdn.example.com/c.webp', extId: '100' })
    expect(planDuplicateIssues([a, b])).toEqual([])
  })
})

describe('photo-nightly-audit: 깨진·중복 사진을 같은 게이트 후보로 교체', () => {
  it('깨진 사진은 교체하고, 사진 칸 외 title·설명·동선·가격은 그대로', async () => {
    const p = product('A', '2026-01-01', [
      { url: 'https://cdn.example.com/ok.webp', extId: '1' },
      { url: 'https://cdn.example.com/dead.webp', extId: '2' },
    ])
    const h = harness([p], { status: (u) => (u.includes('dead') ? 404 : 200) })
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.broken).toBe(1)
    expect(r.replaced).toEqual([{ productId: 'A', kind: 'day', day: 2, reason: 'broken_http' }])
    const before = JSON.parse(p.schedule!)
    const after = JSON.parse(h.db.get('A')!.schedule!)
    expect(after[1].imageUrl).toContain('n-1')
    expect(after[0]).toEqual(before[0])
    for (const k of ['title', 'description', 'routeText', 'price', 'day']) expect(after[1][k]).toEqual(before[1][k])
  })

  it('교체 전 값을 되돌릴 수 있게 기록한다', async () => {
    const p = product('A', '2026-01-01', [{ url: 'https://cdn.example.com/dead.webp', extId: '2' }])
    const h = harness([p], { status: () => 410 })
    await runPublicPhotoNightlyAudit(h.deps)
    expect(h.replaceNotes).toHaveLength(1)
    expect(h.replaceNotes[0]!.sourceType).toBe('nightly-day')
    const note = parseReplaceNote(h.replaceNotes[0]!.notes)
    expect(note).toMatchObject({ reason: 'broken_http', origin: 'nightly', slot: 'day' })
    expect(note!.prev).toMatchObject({ imageUrl: 'https://cdn.example.com/dead.webp' })
  })

  it('대표가 같아도 야간 점검은 사진을 바꾸지 않는다', async () => {
    const a = product('A', '2026-01-01', [{ url: 'https://cdn.example.com/day-a.webp', extId: '1' }], { url: 'https://cdn.example.com/cover-a.webp', extId: '100' })
    const b = product('B', '2026-02-01', [{ url: 'https://cdn.example.com/day-b.webp', extId: '100' }], { url: 'https://cdn.example.com/cover-b.webp', extId: '100' })
    const h = harness([a, b])
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.duplicates).toBe(0)
    expect(r.replaced).toEqual([])
    expect(h.db.get('A')!.bgImageUrl).toBe('https://cdn.example.com/cover-a.webp')
    expect(h.db.get('B')!.bgImageUrl).toBe('https://cdn.example.com/cover-b.webp')
    expect(h.db.get('B')!.schedule).toBe(b.schedule)
  })

  it('한 번 실행의 교체 상한을 넘는 건 다음 밤으로 미룬다(deferred)', async () => {
    const total = NIGHTLY_MAX_REPLACEMENTS_PER_RUN + 3
    const p = product('A', '2026-01-01', Array.from({ length: total }, (_, i) => ({ url: `https://cdn.example.com/dead${i}.webp`, extId: String(1000 + i) })))
    const h = harness([p], { status: () => 404 })
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(NIGHTLY_MAX_REPLACEMENTS_PER_RUN).toBe(10)
    expect(r.replaced).toHaveLength(NIGHTLY_MAX_REPLACEMENTS_PER_RUN)
    expect(r.deferred).toBe(3)
    expect(h.replaceNotes).toHaveLength(NIGHTLY_MAX_REPLACEMENTS_PER_RUN)
  })

  it('끝내 못 고친 칸만 예외 목록, 사진은 그대로', async () => {
    const p = product('A', '2026-01-01', [{ url: 'https://cdn.example.com/dead.webp', extId: '2' }])
    const acquire = async (i: AcquireInput): Promise<AcquireResult> => ({
      ok: false,
      skipped: false,
      tried: [],
      exception: { productId: i.productId, day: i.day, kind: i.kind, sight: 'Blue Mosque', query: 'q', reason: 'no_candidates', detail: 'rejects=-', origin: i.origin, at: 'now' },
    })
    const h = harness([p], { status: () => 404, acquire })
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.replaced).toHaveLength(0)
    expect(r.exceptions).toHaveLength(1)
    expect(r.exceptions[0]!.detail).toContain('broken_http')
    expect(h.exceptions).toHaveLength(1)
    expect(h.db.get('A')!.schedule).toBe(p.schedule)
  })

  it('외부 장애(5xx·시간초과)는 교체하지 않고 SKIP 으로만 센다', async () => {
    const p = product('A', '2026-01-01', [{ url: 'https://cdn.example.com/slow.webp', extId: '2' }])
    const h = harness([p], { status: () => 503 })
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.replaced).toHaveLength(0)
    expect(r.broken).toBe(0)
    expect(r.headSkipped).toEqual([{ url: 'https://cdn.example.com/slow.webp', reason: 'http_503' }])
    const t = harness([p], { status: () => 'throw' })
    expect((await runPublicPhotoNightlyAudit(t.deps)).replaced).toHaveLength(0)
  })

  it('관리자가 고른 칸은 깨져도 자동으로 바꾸지 않는다', async () => {
    const p = product('A', '2026-01-01', [{ url: 'https://cdn.example.com/dead.webp', extId: '2', manual: true }])
    const h = harness([p], { status: () => 404 })
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.replaced).toHaveLength(0)
    expect(h.db.get('A')!.schedule).toBe(p.schedule)
  })

  it('외부 호출은 순차(동시 없음)이고 호출마다 간격(pause)을 둔다', async () => {
    const p = product('A', '2026-01-01', [
      { url: 'https://cdn.example.com/a.webp', extId: '1' },
      { url: 'https://cdn.example.com/b.webp', extId: '2' },
      { url: 'https://cdn.example.com/c.webp', extId: '3' },
    ])
    const h = harness([p])
    await runPublicPhotoNightlyAudit(h.deps)
    expect(h.stats().maxInFlight).toBe(1)
    expect(h.stats().pauses).toBeGreaterThanOrEqual(3)
  })

  it('다른 상품이 같은 사진을 같이 쓰면 한 번만 확인한다(HEAD 캐시)', async () => {
    const a = product('A', '2026-01-01', [{ url: 'https://cdn.example.com/same.webp', extId: '1' }])
    const b = product('B', '2026-02-01', [{ url: 'https://cdn.example.com/same.webp', extId: '2' }])
    const h = harness([a, b])
    await runPublicPhotoNightlyAudit(h.deps)
    expect(h.heads.filter((u) => u.endsWith('same.webp'))).toHaveLength(1)
  })
})

describe('가짜 시계: 야간 점검 회차 상한', () => {
  it('HEAD 1회 예산은 15초 타임아웃+간격 최대이며 타임아웃을 늘리지 않는다', () => {
    expect(NIGHTLY_HEAD_TIMEOUT_MS).toBe(15_000)
    expect(NIGHTLY_HEAD_ATTEMPT_BUDGET_MS).toBe(15_000 + NIGHTLY_HEAD_GAP_MS + NIGHTLY_HEAD_JITTER_MS)
    expect(NIGHTLY_HEAD_ATTEMPT_BUDGET_MS).toBe(15_700)
    const runner = readFileSync('lib/photo-gate-runner.ts', 'utf8')
    expect(runner).toContain('setTimeout(() => ac.abort(), 15000)')
    expect(shouldSkipNightlyHeadForOverallCap(0, 15_700)).toBe(false)
    expect(shouldSkipNightlyHeadForOverallCap(1, 15_700)).toBe(true)
    expect(shouldSkipNightlyHeadForOverallCap(0, 15_699)).toBe(true)
  })

  it('진입 건너뜀: 회차 잔여가 단계 최소치(30초)보다 적으면 야간 점검을 시작하지 않는다', () => {
    const overall = overallDeadlineAtMs(0)
    const MIN = 60 * 1000
    expect(shouldSkipStageForOverallCap(50 * MIN - 26_000, overall)).toBe(true)
    expect(shouldSkipStageForOverallCap(50 * MIN - PHOTO_RUN_STAGE_MIN_REMAINING_MS, overall)).toBe(false)
    const job = readFileSync('lib/register-auto-photo-register-job.ts', 'utf8')
    expect(job).toContain('if (!shouldSkipStageForOverallCap(nowMs(), runDeadlineAtMs))')
    expect(job).toContain('deadlineAtMs: runDeadlineAtMs')
    expect(job).not.toContain('if (nowMs() < runDeadlineAtMs)')
    let t = 50 * MIN - 26_000
    const products = Array.from({ length: 3 }, (_, i) => product(`p${i}`, '2026-01-01', [{ url: `https://cdn.example.com/${i}.jpg`, extId: `e${i}` }]))
    const h = harness(products)
    h.deps.deadlineAtMs = overall
    h.deps.nowMs = () => t
    // job 은 이 시점에 점검 함수를 호출하지 않는다. 호출되더라도 HEAD 시작 전 상한을 보면 1회 예산(15.7초)보다 잔여(26초)가 커서 한 번은 시작할 수 있으므로, 진입 차단은 30초 최소 잔여가 맞다.
    expect(shouldSkipStageForOverallCap(t, overall)).toBe(true)
  })

  it('진입 건너뜀: 1회 HEAD 예산보다 잔여가 짧으면 HEAD·pause 0회, 쓰기 없음', async () => {
    let t = 0
    const deadline = NIGHTLY_HEAD_ATTEMPT_BUDGET_MS - 1
    const products = Array.from({ length: 4 }, (_, i) => product(`p${i}`, '2026-01-01', [{ url: `https://cdn.example.com/u${i}.jpg`, extId: `e${i}` }]))
    const h = harness(products)
    h.deps.deadlineAtMs = deadline
    h.deps.nowMs = () => t
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.deadlineReached).toBe(true)
    expect(r.headChecked).toBe(0)
    expect(h.heads).toHaveLength(0)
    expect(h.stats().pauses).toBe(0)
    expect(h.replaceNotes).toHaveLength(0)
    expect(t).toBe(0)
    expect(t).toBeLessThan(deadline)
  })

  it('도중 중단: 다음 HEAD를 시작하기 전에 상한·1회 예산을 보고 멈추고, 그 뒤 쓰기·pause·HEAD가 없다', async () => {
    let t = 0
    const deadline = 40_000
    const products = Array.from({ length: 20 }, (_, i) =>
      product(`p${String(i).padStart(2, '0')}`, '2026-01-01', [{ url: `https://cdn.example.com/u${i}.jpg`, extId: `e${i}` }]),
    )
    const h = harness(products)
    h.deps.deadlineAtMs = deadline
    h.deps.nowMs = () => t
    const origPause = h.deps.pause
    const origHead = h.deps.head
    h.deps.pause = async () => {
      t += NIGHTLY_HEAD_GAP_MS + NIGHTLY_HEAD_JITTER_MS
      await origPause()
    }
    h.deps.head = async (url) => {
      t += 1_000
      return origHead(url)
    }
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.deadlineReached).toBe(true)
    expect(r.headChecked).toBeGreaterThan(0)
    expect(r.headChecked).toBeLessThan(20)
    expect(h.heads).toHaveLength(r.headChecked)
    expect(h.stats().pauses).toBe(r.headChecked)
    expect(h.replaceNotes).toHaveLength(0)
    // 마지막 시도는 시작 시점에 1회 예산이 남아 있었고, 끝난 시각은 상한을 넘지 않는다
    expect(t).toBeLessThanOrEqual(deadline)
    const lastStartBudget = NIGHTLY_HEAD_ATTEMPT_BUDGET_MS
    // 다음 항목을 시작하지 않았으므로, 종료 시점 잔여는 1회 예산보다 짧다
    expect(deadline - t).toBeLessThan(lastStartBudget)
  })

  it('여유 있을 때 정상 완주: 모든 URL을 확인하고 deadlineReached 가 아니다', async () => {
    let t = 0
    const products = Array.from({ length: 5 }, (_, i) =>
      product(`p${i}`, '2026-01-01', [{ url: `https://cdn.example.com/ok${i}.jpg`, extId: `e${i}` }]),
    )
    const h = harness(products)
    h.deps.deadlineAtMs = 50 * 60 * 1000
    h.deps.nowMs = () => t
    const origPause = h.deps.pause
    const origHead = h.deps.head
    h.deps.pause = async () => {
      t += 500
      await origPause()
    }
    h.deps.head = async (url) => {
      t += 200
      return origHead(url)
    }
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.deadlineReached).toBe(false)
    expect(r.headChecked).toBe(5)
    expect(h.heads).toHaveLength(5)
    expect(h.replaceNotes).toHaveLength(0)
    expect(t).toBe(5 * 700)
    expect(t).toBeLessThan(h.deps.deadlineAtMs)
  })

  it('재시도 전에 잔여가 부족하면 깨짐으로 보지 않고 중단한다', async () => {
    let t = 0
    const deadline = NIGHTLY_HEAD_ATTEMPT_BUDGET_MS + 100
    const products = [product('p0', '2026-01-01', [{ url: 'https://cdn.example.com/gone.jpg', extId: 'e0' }])]
    const h = harness(products, { status: () => 404 })
    h.deps.deadlineAtMs = deadline
    h.deps.nowMs = () => t
    const origPause = h.deps.pause
    const origHead = h.deps.head
    h.deps.pause = async () => {
      t += 50
      await origPause()
    }
    h.deps.head = async (url) => {
      t += NIGHTLY_HEAD_ATTEMPT_BUDGET_MS
      return origHead(url)
    }
    const r = await runPublicPhotoNightlyAudit(h.deps)
    expect(r.deadlineReached).toBe(true)
    expect(r.broken).toBe(0)
    expect(h.heads).toHaveLength(1)
    expect(h.replaceNotes).toHaveLength(0)
    expect(t).toBeLessThanOrEqual(deadline + NIGHTLY_HEAD_ATTEMPT_BUDGET_MS)
  })
})
