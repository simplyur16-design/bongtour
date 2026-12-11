/**
 * 차단 상태만 남은 9개 → 등록대기(사장님 2026-12-11 22:48 ⑤).
 * 픽스처는 2026-12-11 DB SELECT(읽기만)로 읽은 9개 실제 일정·제목·목적지 값이다.
 */
import { describe, expect, it } from 'vitest'
import fixture from '@/lib/__fixtures__/pre-photo-blocked9-1211.json'
import { checkBlocked9, runBlocked9, scheduleIssuesOf, PRE_PHOTO_BLOCKED9_PENDING_1211, type Blocked9Row } from '@/lib/pre-photo-blocked9-pending-1211'

const rows = (): Blocked9Row[] => (fixture as Blocked9Row[]).map((r) => ({ ...r }))

function fakeDeps(start: Blocked9Row[], opts: { failBackup?: boolean; writeCount?: number } = {}) {
  let db = start.map((r) => ({ ...r }))
  const backups: string[] = []
  return {
    backups,
    get db() {
      return db
    },
    deps: {
      load: async (ids: string[]) => db.filter((r) => ids.includes(r.id)),
      backup: async (id: string) => {
        if (opts.failBackup) throw new Error('ncloud_down')
        backups.push(id)
      },
      writeAll: async (ids: string[]) => {
        const next = db.map((r) =>
          ids.includes(r.id) && r.registrationStatus === 'pre_photo_blocked' ? { ...r, registrationStatus: 'pending', autoRegisterBlockReason: null } : r,
        )
        const n = opts.writeCount ?? next.filter((r, i) => r !== db[i]).length
        if (n !== 9) throw new Error(`pre_photo_blocked9_count_mismatch:${n}`)
        db = next
        return n
      },
    },
  }
}

describe('차단 상태만 남은 9개 → 등록대기', () => {
  it('대상은 정확히 9개', () => {
    expect(PRE_PHOTO_BLOCKED9_PENDING_1211.ids).toHaveLength(9)
    expect(new Set(PRE_PHOTO_BLOCKED9_PENDING_1211.ids).size).toBe(9)
  })

  it.each((fixture as Blocked9Row[]).map((r) => [r.id, r]))('%s — 지금 일정 검사 사유 0', (_id, r) => {
    expect(scheduleIssuesOf(r as Blocked9Row)).toEqual([])
  })

  it('상태가 이미 바뀌었으면 쓰지 않음', () => {
    const r = rows()
    r[3] = { ...r[3]!, registrationStatus: 'pending' }
    const c = checkBlocked9(r)
    expect(c.ok).toBe(false)
    expect(c.checks.find((x) => x.id === r[3]!.id)!.why).toMatch(/status_changed/)
  })

  it('일정 검사에 사유가 생기면 쓰지 않음(검사 완화 없음)', () => {
    const r = rows()
    r[0] = { ...r[0]!, schedule: JSON.stringify([{ day: 1, title: '', routeText: '', imageKeyword: '' }]) }
    const c = checkBlocked9(r)
    expect(c.ok).toBe(false)
    expect(c.checks[0]!.why).toBe('schedule_verify_failed')
  })

  it('백업 후 9개 쓰기 → 대기·사유 비움', async () => {
    const f = fakeDeps(rows())
    const res = await runBlocked9(f.deps)
    expect(res.status).toBe('written')
    expect(res.written).toBe(9)
    expect(f.backups).toHaveLength(9)
    for (const r of f.db) {
      expect(r.registrationStatus).toBe('pending')
      expect(r.autoRegisterBlockReason).toBeNull()
    }
  })

  it('백업 실패면 쓰지 않음', async () => {
    const f = fakeDeps(rows(), { failBackup: true })
    const res = await runBlocked9(f.deps)
    expect(res.status).toBe('backup_failed')
    expect(f.db.every((r) => r.registrationStatus === 'pre_photo_blocked')).toBe(true)
  })

  it('쓴 행 수가 9가 아니면 되돌림', async () => {
    const f = fakeDeps(rows(), { writeCount: 8 })
    const res = await runBlocked9(f.deps)
    expect(res.status).toBe('rolled_back')
    expect(f.db.every((r) => r.registrationStatus === 'pre_photo_blocked')).toBe(true)
  })

  it('모듈·실행에 네트워크 호출 없음', async () => {
    const { readFileSync } = await import('node:fs')
    for (const f of ['lib/pre-photo-blocked9-pending-1211.ts', 'lib/pre-photo-blocked9-pending-1211-tick.ts']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/fetch\(|playwright|axios/)
    }
  })
})
