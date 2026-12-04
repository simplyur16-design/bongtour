import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  HEAL_QUEUE_OPEN_NO_ITINERARY_WHERE,
  HEAL_QUEUE_OPEN_WITH_ITINERARY_WHERE,
  selectHealQueueOpenFirst,
  type HealQueueFindManyArgs,
} from '@/lib/register-pre-photo-heal-queue-order'

type Row = { id: string; registrationStatus: string | null; updatedAt: number; originSource?: string; iday?: number }

function fakeDb(rows: Row[]) {
  const calls: HealQueueFindManyArgs[] = []
  const OPEN = [null, '', 'pending', 'pre_photo_blocked']
  const findMany = async (args: HealQueueFindManyArgs): Promise<Row[]> => {
    calls.push(args)
    const filtered = rows.filter((r) => {
      if (args.where === HEAL_QUEUE_OPEN_NO_ITINERARY_WHERE) return OPEN.includes(r.registrationStatus) && (r.iday ?? 5) === 0
      if (args.where === HEAL_QUEUE_OPEN_WITH_ITINERARY_WHERE) return OPEN.includes(r.registrationStatus) && (r.iday ?? 5) > 0
      throw new Error('unexpected where')
    })
    return [...filtered].sort((a, b) => a.updatedAt - b.updatedAt).slice(0, args.take)
  }
  return { calls, findMany }
}

function oldQueue(rows: Row[], limit: number): Row[] {
  // 수정 전: 대기·차단·공개를 한 줄로 updatedAt asc limit
  return [...rows].sort((a, b) => a.updatedAt - b.updatedAt).slice(0, limit)
}

const hanjinPending = Array.from({ length: 32 }, (_, i): Row => ({ id: `hn-p${i}`, registrationStatus: 'pending', updatedAt: 5000 + i, originSource: 'hanjintour', iday: 0 }))
const hanjinBlocked = Array.from({ length: 21 }, (_, i): Row => ({ id: `hn-b${i}`, registrationStatus: 'pre_photo_blocked', updatedAt: 5100 + i, originSource: 'hanjintour', iday: 0 }))
const registered = Array.from({ length: 300 }, (_, i): Row => ({ id: `reg${i}`, registrationStatus: 'registered', updatedAt: 100 + i }))
const otherPending = Array.from({ length: 200 }, (_, i): Row => ({ id: `op${i}`, registrationStatus: 'pending', updatedAt: 1000 + i, iday: 5 }))

describe('셀프힐 큐: 대기·차단 먼저', () => {
  it('수정 전 순서에서는 대기·차단 한진트래블 53건이 limit 80 에 하나도 못 든다(14:15 회차 재현)', () => {
    const q = oldQueue([...registered, ...hanjinPending, ...hanjinBlocked], 80)
    expect(q.filter((r) => r.id.startsWith('hn-')).length).toBe(0)
    expect(q.every((r) => r.registrationStatus === 'registered')).toBe(true)
  })

  it('한진트래블 대기·차단 53건(일정표 0행)이 오래된 다른 대기 200건보다 앞서 전부 들어가고 나머지 27자리는 다른 대기로 채운다', async () => {
    const db = fakeDb([...registered, ...otherPending, ...hanjinPending, ...hanjinBlocked])
    const { rows, noItineraryCount, openCount } = await selectHealQueueOpenFirst(db.findMany, 80)
    expect(rows.length).toBe(80)
    expect(noItineraryCount).toBe(53)
    expect(openCount).toBe(80)
    expect(rows.slice(0, 53).every((r) => r.id.startsWith('hn-'))).toBe(true)
    expect(rows.slice(53).map((r) => r.id)).toEqual(otherPending.slice(0, 27).map((r) => r.id))
    const first = rows.slice(0, 53).map((r) => r.updatedAt)
    expect(first).toEqual([...first].sort((a, b) => a - b))
  })

  it('대기·차단이 limit 보다 적어도 공개 상품으로 자리를 채우지 않는다', async () => {
    const db = fakeDb([...registered, ...hanjinPending, ...hanjinBlocked])
    const { rows, openCount } = await selectHealQueueOpenFirst(db.findMany, 80)
    expect(openCount).toBe(53)
    expect(rows.length).toBe(53)
    expect(rows.every((r) => r.id.startsWith('hn-'))).toBe(true)
  })

  it('공개 상품은 큐에 절대 안 들어간다(사장님 16:44)', async () => {
    const db = fakeDb([...registered, ...otherPending, ...hanjinPending, ...hanjinBlocked])
    const { rows } = await selectHealQueueOpenFirst(db.findMany, 80)
    expect(rows.some((r) => r.registrationStatus === 'registered')).toBe(false)
    const wide = await selectHealQueueOpenFirst(db.findMany, 1000)
    expect(wide.rows.some((r) => r.registrationStatus === 'registered')).toBe(false)
    expect(wide.rows.map((r) => r.id)).not.toEqual(expect.arrayContaining(registered.map((r) => r.id)))
    const src = readFileSync(resolve(__dirname, 'register-pre-photo-heal-queue-order.ts'), 'utf8')
    expect(src).not.toMatch(/registrationStatus: 'registered'/)
    expect(src).not.toMatch(/HEAL_QUEUE_REGISTERED_WHERE/)
  })

  it('대기·차단이 limit 이상이면 두 단계만 조회한다', async () => {
    const db = fakeDb([...registered, ...otherPending])
    const { rows } = await selectHealQueueOpenFirst(db.findMany, 80)
    expect(rows.length).toBe(80)
    expect(rows.every((r) => r.registrationStatus !== 'registered')).toBe(true)
    expect(db.calls.length).toBe(2)
  })

  it('두 단계는 겹치지 않아 같은 상품이 두 번 들어가지 않는다', async () => {
    const db = fakeDb([...registered, ...otherPending, ...hanjinPending, ...hanjinBlocked])
    const { rows } = await selectHealQueueOpenFirst(db.findMany, 1000)
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
    expect(rows.length).toBe(otherPending.length + 53)
  })

  it('빈 문자열·null 상태도 대기로 보고, 다른 상태(rejected·registered)는 큐에 넣지 않는다', async () => {
    const db = fakeDb([
      { id: 'a', registrationStatus: null, updatedAt: 1 },
      { id: 'b', registrationStatus: '', updatedAt: 2 },
      { id: 'c', registrationStatus: 'rejected', updatedAt: 0 },
      { id: 'd', registrationStatus: 'registered', updatedAt: 3 },
    ])
    const { rows } = await selectHealQueueOpenFirst(db.findMany, 80)
    expect(rows.map((r) => r.id)).toEqual(['a', 'b'])
  })

  it('조회는 읽기뿐이다 — 선택 함수는 쓰기 호출을 하지 않는다', async () => {
    const db = fakeDb([...registered, ...hanjinPending])
    await selectHealQueueOpenFirst(db.findMany, 80)
    expect(db.calls.length).toBe(2)
    for (const c of db.calls) expect(Object.keys(c).sort()).toEqual(['orderBy', 'take', 'where'])
    const src = readFileSync(resolve(__dirname, 'register-pre-photo-heal-queue-order.ts'), 'utf8')
    expect(src).not.toMatch(/\.(update|updateMany|create|createMany|upsert|delete|deleteMany)\(/)
    expect(src).not.toMatch(/\$executeRaw|\$queryRaw/)
  })
})

describe('공개 상품 재작성 금지 규칙은 그대로', () => {
  const heal = readFileSync(resolve(__dirname, 'register-pending-pre-photo-self-heal.ts'), 'utf8')
  it('셀프힐은 선택 함수를 쓰고 예전 한 줄 정렬 쿼리를 쓰지 않는다', () => {
    expect(heal).toContain('selectHealQueueOpenFirst(')
    expect(heal).not.toMatch(/\{ registrationStatus: 'registered' \},\n\s*\],\n\s*\},\n\s*orderBy/)
  })
  it('registered 는 추론 필드 쓰기 skip·상태 강등 금지 마커가 유지된다', () => {
    expect(heal).toContain('REGRESSION-FREEZE[heal-write-guard-registered]')
    expect(heal).toContain("currentStatus === 'registered'")
    expect(heal).toContain('skipped-registered-needs-review')
    expect(heal).toContain("currentStatus !== 'registered' && highlightBefore?.trim()")
  })
})
