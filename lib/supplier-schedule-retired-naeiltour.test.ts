/**
 * SUPPLIER-SCHEDULE-RETIRED[naeiltour] — 사장님 2026-12-06 21:05 「내일투어는 버린다」·21:23 「내일투어 공개 60개 내려」.
 * 내일투어는 일 1회 가격 sweep cron·수동 sweep 기본 목록·야간 신규 수집 순번에서 빠진다(코드 삭제는 정리 PR).
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CANONICAL_OVERSEAS_SUPPLIER_KEYS } from '@/lib/overseas-supplier-canonical-keys'
import {
  REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS,
  REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER,
  REGISTER_PRE_PHOTO_INGEST_SUPPLIERS,
  isRegisterPrePhotoIngestRetiredSupplier,
} from '@/lib/register-pre-photo-ingest-geo-slots'
import {
  createdTonightFillsRegisterPrePhotoIngestQuota,
  pickNextRegisterPrePhotoIngestNightSupplier,
  pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown,
} from '@/lib/register-pre-photo-ingest-night-window'

const root = path.resolve(__dirname, '..')

describe('내일투어 수집 일정 제외', () => {
  it('canonical 목록에는 남고(기존 상품 조회용) 야간 수집 순번에서만 빠진다', () => {
    expect(CANONICAL_OVERSEAS_SUPPLIER_KEYS).toContain('naeiltour')
    expect(REGISTER_PRE_PHOTO_INGEST_SUPPLIERS).toContain('naeiltour')
    expect(isRegisterPrePhotoIngestRetiredSupplier('naeiltour')).toBe(true)
    expect(REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS).not.toContain('naeiltour')
    // 교원투어도 같은 처리로 빠졌다(supplier-schedule-retired-kyowontour.test.ts) — 나머지 5사만 남는다
    expect([...REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS]).toEqual(
      CANONICAL_OVERSEAS_SUPPLIER_KEYS.filter((s) => s !== 'naeiltour' && s !== 'kyowontour'),
    )
  })

  it('나머지 공급사가 할당량을 채우면 내일투어 차례 없이 밤 수집이 끝난다', () => {
    const full: Record<string, number> = {}
    for (const s of REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS) full[s] = REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER
    expect(pickNextRegisterPrePhotoIngestNightSupplier(full)).toBeNull()
    expect(createdTonightFillsRegisterPrePhotoIngestQuota(full)).toBe(true)
    expect(pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown(full, {}, Date.now())).toBeNull()
  })

  it('빈손 공급사를 쉬게 해도 내일투어를 고르지 않는다', () => {
    const now = 1_000_000_000
    const last: Record<string, number> = {}
    for (const s of REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS) last[s] = now - 1
    expect(pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown({}, last, now)).toBeNull()
  })

  it('일 1회 sweep cron 등록·수동 sweep 기본 목록에 내일투어가 없다', () => {
    const crontab = readFileSync(path.join(root, 'lib/instrumentation-supplier-sweep-crontab.ts'), 'utf8')
    expect(crontab).not.toContain('startInstrumentationNaeiltourSweepCron()')
    expect(crontab).toContain('startInstrumentationPriceWindowCron()')
    const route = readFileSync(path.join(root, 'app/api/cron/supplier-daily-sweeps/route.ts'), 'utf8')
    expect(route).not.toContain('sweepDueNaeiltourProducts')
    expect(route).not.toMatch(/'naeiltour',\n\] as const/)
  })
})
