/**
 * SUPPLIER-SCHEDULE-RETIRED[kyowontour] — 사장님 2026-12-07 10:33 「교원삭제」: 교원투어는 공급사에서 뺀다(내일투어와 같은 처리).
 * 정기·자동 경로(02시 가격 창·08:30 sweep cron·수동 sweep 기본 목록·야간 목록 발견/등록·승인 재수집 cron·3시간 달력 배치)에서 코드로 제외한다.
 * env 플래그에 기대지 않는다. 교원 코드 삭제·교원 상품 DB 처리는 사장님 결정 전이라 하지 않는다.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CANONICAL_OVERSEAS_SUPPLIER_KEYS } from '@/lib/overseas-supplier-canonical-keys'
import { PRICE_WINDOW_SUPPLIER_ORDER } from '@/lib/price-window-0200'
import {
  REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS,
  REGISTER_PRE_PHOTO_INGEST_SUPPLIERS,
  buildRegisterPrePhotoIngestGeoSlots,
  isRegisterPrePhotoIngestRetiredSupplier,
} from '@/lib/register-pre-photo-ingest-geo-slots'
import {
  createdTonightFillsRegisterPrePhotoIngestQuota,
  pickNextRegisterPrePhotoIngestNightSupplier,
} from '@/lib/register-pre-photo-ingest-night-window'
import { KYOWONTOUR_SWEEP_CRON_RETIRED, startInstrumentationKyowontourSweepCron } from '@/lib/instrumentation-kyowontour-sweep-cron'

const root = path.resolve(__dirname, '..')
const read = (f: string) => readFileSync(path.join(root, f), 'utf8')

describe('교원투어 수집 일정 제외', () => {
  it('02시 가격 창 순서에 교원이 없다', () => {
    expect(PRICE_WINDOW_SUPPLIER_ORDER as readonly string[]).not.toContain('kyowontour')
  })

  it('canonical 목록(기존 상품 조회용)에는 남고 야간 수집 순번·슬롯에서만 빠진다', () => {
    expect(CANONICAL_OVERSEAS_SUPPLIER_KEYS).toContain('kyowontour')
    expect(REGISTER_PRE_PHOTO_INGEST_SUPPLIERS).toContain('kyowontour')
    expect(isRegisterPrePhotoIngestRetiredSupplier('kyowontour')).toBe(true)
    expect(REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS).not.toContain('kyowontour')
    const slots = buildRegisterPrePhotoIngestGeoSlots([])
    expect(slots.some((s) => s.supplier === 'kyowontour')).toBe(false)
  })

  it('나머지 공급사가 할당량을 채우면 교원 차례 없이 밤 수집이 끝난다', () => {
    const full: Record<string, number> = {}
    for (const s of REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS) full[s] = 99
    expect(pickNextRegisterPrePhotoIngestNightSupplier(full)).toBeNull()
    expect(createdTonightFillsRegisterPrePhotoIngestQuota(full)).toBe(true)
  })

  it('08:30 교원 sweep cron 은 env 와 무관하게 아무것도 등록하지 않는다', () => {
    expect(KYOWONTOUR_SWEEP_CRON_RETIRED).toBe(true)
    const prev = process.env.DISABLE_INSTRUMENTATION_KYOWONTOUR_SWEEP_CRON
    delete process.env.DISABLE_INSTRUMENTATION_KYOWONTOUR_SWEEP_CRON
    try {
      expect(startInstrumentationKyowontourSweepCron()).toBeUndefined()
    } finally {
      if (prev != null) process.env.DISABLE_INSTRUMENTATION_KYOWONTOUR_SWEEP_CRON = prev
    }
    const src = read('lib/instrumentation-kyowontour-sweep-cron.ts')
    expect(src.indexOf('if (KYOWONTOUR_SWEEP_CRON_RETIRED) return')).toBeLessThan(src.indexOf("import('node-cron')"))
    expect(read('lib/instrumentation-supplier-sweep-crontab.ts')).not.toContain('startInstrumentationKyowontourSweepCron()')
  })

  it('수동 sweep 기본 목록(supplier-daily-sweeps)에 교원이 없다', () => {
    const route = read('app/api/cron/supplier-daily-sweeps/route.ts')
    expect(route).not.toContain('sweepDueKyowontourProducts')
    expect(route).not.toContain("'kyowontour',\n] as const")
  })

  it('승인 재수집 cron 은 교원 내용·목록 확인 트리거를 부르지 않는다', () => {
    const src = read('lib/instrumentation-parse2-recollect-1206-cron.ts')
    expect(src).not.toContain('tickRecollect1207KyowontourContent(')
    expect(src).not.toContain('tickRecollect1207KyowontourListingHttp(')
    expect(src).not.toMatch(/await import\('@\/lib\/parse2\/recollect\/(trigger|ops-live)-1207-kyowontour/)
  })

  it('3시간 달력 배치(파이썬)는 교원 상품을 공급사 호출 없이 건너뛴다', () => {
    const py = read('scripts/calendar_price_scheduler.py')
    expect(py).toContain('_SCHEDULE_RETIRED_SITES = frozenset({"kyowontour"})')
    expect(py.indexOf('if site in _SCHEDULE_RETIRED_SITES:')).toBeLessThan(py.indexOf('_apply_site_gaps(prev_site, site)'))
  })
})
