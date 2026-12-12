/**
 * REGRESSION-FREEZE[register-pre-photo-ingest-three-per-supplier-night-window]: 22:00–10:00 · 공급사당 15건 — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-all-canonical-suppliers]: 창 동안 할당량까지 — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-night-leftover-not-quota]: leftover pending ≠ 오늘 할당량 — manifest
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  REGISTER_PRE_PHOTO_INGEST_NIGHT_CRON_EVENING,
  REGISTER_PRE_PHOTO_INGEST_NIGHT_CRON_MORNING,
  REGISTER_PRE_PHOTO_INGEST_NIGHT_WINDOW_MINUTES,
  REGISTER_PRE_PHOTO_INGEST_OPERATOR_NIGHT_TOTAL,
  createdTonightFillsRegisterPrePhotoIngestQuota,
  minutesIntoRegisterPrePhotoIngestNightWindow,
  registerPrePhotoIngestNightTargetMinuteOffset,
  pickNextRegisterPrePhotoIngestNightSupplier,
  pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown,
  registerPrePhotoIngestNightWindowId,
  remainingRegisterPrePhotoIngestTonight,
  shouldRunRegisterPrePhotoIngestNightTick,
} from '../lib/register-pre-photo-ingest-night-window'
import { REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER } from '../lib/register-pre-photo-ingest-geo-slots'

describe('register-pre-photo-ingest-night-window', () => {
  const N = REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER
  it('공급사마다 하루 신규 15건이다', () => {
    assert.equal(REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER, 15)
    assert.equal(REGISTER_PRE_PHOTO_INGEST_OPERATOR_NIGHT_TOTAL, 105)
  })

  it('어제부터 쌓인 등록대기 12건은 오늘 밤 할당량을 채우지 않는다', () => {
    const leftoverQueuePending = 12
    void leftoverQueuePending
    const createdTonight = {}
    const at2200 = new Date('2026-08-27T13:00:00.000Z')
    assert.equal(createdTonightFillsRegisterPrePhotoIngestQuota(createdTonight), false)
    assert.equal(pickNextRegisterPrePhotoIngestNightSupplier(createdTonight), 'hanatour')
    assert.equal(shouldRunRegisterPrePhotoIngestNightTick(at2200, false), true)
    assert.equal(
      createdTonightFillsRegisterPrePhotoIngestQuota({
        hanatour: N,
        modetour: N,
        ybtour: N,
        verygoodtour: N,
      }),
      false,
    )
  })

  it('KST 22:00–10:00 만 창이고 낮·10시는 쉰다', () => {
    const at2200 = new Date('2026-08-27T13:00:00.000Z')
    const at2159 = new Date('2026-08-27T12:59:00.000Z')
    const at0959 = new Date('2026-08-28T00:59:00.000Z')
    const at1000 = new Date('2026-08-28T01:00:00.000Z')
    const afternoon = new Date('2026-08-27T06:00:00.000Z')
    assert.equal(registerPrePhotoIngestNightWindowId(at2200), '2026-08-27')
    assert.equal(minutesIntoRegisterPrePhotoIngestNightWindow(at2200), 0)
    assert.equal(registerPrePhotoIngestNightWindowId(at2159), null)
    assert.equal(registerPrePhotoIngestNightWindowId(at0959), '2026-08-27')
    assert.equal(minutesIntoRegisterPrePhotoIngestNightWindow(at0959), 719)
    assert.equal(registerPrePhotoIngestNightWindowId(at1000), null)
    assert.equal(registerPrePhotoIngestNightWindowId(afternoon), null)
    assert.equal(REGISTER_PRE_PHOTO_INGEST_NIGHT_WINDOW_MINUTES, 720)
  })

  it('창 안에서는 할당량을 채울 때까지 이어 돈다', () => {
    const at2200 = new Date('2026-08-27T13:00:00.000Z')
    const at0959 = new Date('2026-08-28T00:59:00.000Z')
    const at1000 = new Date('2026-08-28T01:00:00.000Z')
    const afternoon = new Date('2026-08-27T06:00:00.000Z')
    assert.equal(shouldRunRegisterPrePhotoIngestNightTick(at2200, false), true)
    assert.equal(shouldRunRegisterPrePhotoIngestNightTick(at2200, true), false)
    assert.equal(shouldRunRegisterPrePhotoIngestNightTick(at0959, false), true)
    assert.equal(shouldRunRegisterPrePhotoIngestNightTick(at1000, false), false)
    assert.equal(shouldRunRegisterPrePhotoIngestNightTick(afternoon, false), false)
    const windowId = '2026-08-27'
    const target = registerPrePhotoIngestNightTargetMinuteOffset(windowId)
    assert.ok(target >= 0 && target < REGISTER_PRE_PHOTO_INGEST_NIGHT_WINDOW_MINUTES)
    assert.equal(registerPrePhotoIngestNightTargetMinuteOffset(windowId), target)
  })

  // 사장님 2026-12-12 09:09: 야간 수집은 02:00 정기 창 안 단계로 옮겼다(공급사 요청은 02:00 안에서만). 창 상수는 그대로다.
  it('instrumentation 야간 수집은 KST 02:00 정기 창 안 단계다(22–23시·0–9시 별도 cron 없음)', () => {
    const cron = readFileSync(
      new URL('../lib/instrumentation-register-pre-photo-self-heal-cron.ts', import.meta.url),
      'utf8',
    )
    assert.equal(REGISTER_PRE_PHOTO_INGEST_NIGHT_CRON_EVENING, '* 22-23 * * *')
    assert.equal(REGISTER_PRE_PHOTO_INGEST_NIGHT_CRON_MORNING, '* 0-9 * * *')
    assert.equal(cron.includes('REGISTER_PRE_PHOTO_INGEST_NIGHT_CRON_EVENING'), false)
    assert.equal(cron.includes('REGISTER_PRE_PHOTO_INGEST_NIGHT_CRON_MORNING'), false)
    assert.ok(cron.includes('export async function runRegisterPrePhotoIngestInPriceWindow()'))
    const extras = readFileSync(new URL('../lib/price-window-0200-extras.ts', import.meta.url), 'utf8')
    assert.ok(extras.includes("'register-pre-photo-ingest'"))
    assert.ok(extras.includes('runRegisterPrePhotoIngestInPriceWindow()'))
    const window = readFileSync(new URL('../lib/price-window-0200.ts', import.meta.url), 'utf8')
    assert.ok(window.includes("PRICE_WINDOW_CRON = '0 2 * * *'"))
    assert.match(cron, /Asia\/Seoul/)
    assert.match(cron, /shouldRunRegisterPrePhotoIngestNightTick/)
    assert.match(cron, /runRegisterPrePhotoDailyJob/)
    assert.match(cron, /pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown/)
    assert.match(cron, /createdTonightFillsRegisterPrePhotoIngestQuota/)
    assert.match(cron, /countRegisterPrePhotoIngestCreatedTonight/)
    assert.match(cron, /onlySuppliers/)
    // REGRESSION-FREEZE[register-pre-photo-heal-cron-always]: ingest off여도 heal-only — manifest
    assert.match(cron, /REGISTER_PRE_PHOTO_HEAL_ONLY_CRON/)
    assert.match(cron, /skipIngest:\s*true/)
    assert.match(cron, /isRegisterPrePhotoHealOnlyCronEnabled/)
    assert.equal(cron.includes("'30 6 * * *'"), false)
    assert.equal(cron.includes('ingestNightWindowRanId'), false)
  })

  it('할당량이 남은 공급사부터 이어서 받는다', () => {
    assert.equal(pickNextRegisterPrePhotoIngestNightSupplier({}), 'hanatour')
    assert.equal(pickNextRegisterPrePhotoIngestNightSupplier({ hanatour: N }), 'modetour')
    assert.equal(
      pickNextRegisterPrePhotoIngestNightSupplier({
        hanatour: N,
        modetour: N,
        ybtour: N,
        verygoodtour: N,
        kyowontour: N,
        lottetour: N,
        naeiltour: N,
      }),
      null,
    )
    assert.equal(remainingRegisterPrePhotoIngestTonight({ hanatour: 1 }, 'hanatour'), N - 1)
    const now = Date.parse('2026-08-27T13:20:00.000Z')
    assert.equal(
      pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown({}, { hanatour: now - 60_000 }, now),
      'modetour',
    )
    assert.equal(
      pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown({}, { hanatour: now - 21 * 60_000 }, now),
      'hanatour',
    )
  })
})
