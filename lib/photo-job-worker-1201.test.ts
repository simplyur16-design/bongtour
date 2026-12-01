/**
 * 2026-12-01 사진 자동 회차 web → worker 이전(사장님 13:29 '1번 사진 작업을 작업 서버로 이전').
 * REGRESSION-FREEZE[register-auto-photo-web-when-heal-disabled]: 사진 회차는 worker 에서만, web 등록·실행 0 — manifest
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  REGISTER_AUTO_PHOTO_HOURLY_CRON,
  shouldHealTickRunAutoPhoto,
  shouldScheduleHourlyAutoPhotoCron,
} from '@/lib/instrumentation-register-pre-photo-self-heal-cron'
import { photoFillOrigin } from '@/lib/register-auto-photo-register-job'
import {
  PHOTO_RUN_STATE_KEY,
  createPhotoRunRecorder,
  photoRunRoleKey,
  type RunStateStore,
} from '@/lib/photo-run-state-1129'

describe('사진 회차 등록 — worker 에서만', () => {
  it('web·fulfill 은 스위치가 켜져 있어도 등록하지 않는다', () => {
    expect(shouldScheduleHourlyAutoPhotoCron({ role: 'web', anySwitchOn: true })).toBe(false)
    expect(shouldScheduleHourlyAutoPhotoCron({ role: 'web', anySwitchOn: false })).toBe(false)
    expect(shouldScheduleHourlyAutoPhotoCron({ role: 'fulfill', anySwitchOn: true })).toBe(false)
  })
  it('worker 는 스위치가 하나라도 켜져 있으면 등록(셀프힐 켜짐과 무관), 다 꺼지면 등록 안 함', () => {
    expect(shouldScheduleHourlyAutoPhotoCron({ role: 'worker', anySwitchOn: true })).toBe(true)
    expect(shouldScheduleHourlyAutoPhotoCron({ role: 'worker', anySwitchOn: false })).toBe(false)
  })
  it('매시 30분 그대로', () => {
    expect(REGISTER_AUTO_PHOTO_HOURLY_CRON).toBe('30 * * * *')
  })
})

describe('셀프힐 틱 안의 사진 작업 — 겹침 없음', () => {
  const base = { role: 'worker' as const, hourlyCronRegistered: false, anySwitchOn: true, autoPhotoRunning: false }
  it('매시 회차가 같은 프로세스에 있으면 셀프힐 틱은 사진 작업을 부르지 않는다', () => {
    expect(shouldHealTickRunAutoPhoto({ ...base, hourlyCronRegistered: true })).toBe('hourly_cron_owns')
  })
  it('web 에서는 셀프힐이 켜져도 사진 작업을 부르지 않는다', () => {
    expect(shouldHealTickRunAutoPhoto({ ...base, role: 'web' })).toBe('not_worker')
  })
  it('스위치가 다 꺼지면 switches_off, 이미 돌고 있으면 already_running', () => {
    expect(shouldHealTickRunAutoPhoto({ ...base, anySwitchOn: false })).toBe('switches_off')
    expect(shouldHealTickRunAutoPhoto({ ...base, autoPhotoRunning: true })).toBe('already_running')
    expect(shouldHealTickRunAutoPhoto(base)).toBe('run')
  })
})

describe('instrumentation.ts — web 분기에는 사진 회차 등록이 없다', () => {
  const src = readFileSync('instrumentation.ts', 'utf8')
  const webStart = src.indexOf('} else if (hasDb && shouldRunWebCriticalCrons()) {')
  const bgStart = src.indexOf("if (process.env.NODE_ENV === 'production' && hasDb && shouldRunBackgroundCrons()) {")
  it('분기 위치를 찾는다', () => {
    expect(webStart).toBeGreaterThan(0)
    expect(bgStart).toBeGreaterThan(webStart)
  })
  it('web 분기(webStart~bgStart)에는 사진 회차 등록 호출이 없다', () => {
    const web = src.slice(webStart, bgStart)
    expect(web).not.toContain('startInstrumentationRegisterAutoPhotoHourlyCron()')
    expect(web).not.toContain('startInstrumentationRegisterAutoPhotoWhenHealDisabled()')
  })
  it('background(worker) 블록에서 한 번만 등록한다', () => {
    const calls = src.split('startInstrumentationRegisterAutoPhotoHourlyCron()').length - 1
    expect(calls).toBe(1)
    expect(src.indexOf('startInstrumentationRegisterAutoPhotoHourlyCron()')).toBeGreaterThan(bgStart)
  })
})

describe('채움(process-images) 호출 주소', () => {
  const env = { BONGTOUR_API_BASE: 'https://example.test/', PORT: '8080' }
  it('worker 는 같은 컨테이너의 자기 서버(127.0.0.1:PORT)', () => {
    expect(photoFillOrigin(env, 'worker')).toBe('http://127.0.0.1:8080')
  })
  it('web·비운영 all·PORT 없음은 기존 주소 그대로', () => {
    expect(photoFillOrigin(env, 'web')).toBe('https://example.test')
    expect(photoFillOrigin(env, 'all')).toBe('https://example.test')
    expect(photoFillOrigin({ BONGTOUR_API_BASE: 'https://example.test' }, 'worker')).toBe('https://example.test')
    expect(photoFillOrigin({ BONGTOUR_API_BASE: 'https://example.test', PORT: 'abc' }, 'worker')).toBe('https://example.test')
  })
})

describe('회차 역할 행 photo-autofill:role:<역할>', () => {
  function memStore() {
    const rows = new Map<string, { s: Date; f: Date | null }>()
    const store: RunStateStore = { save: async (k, s, f) => void rows.set(k, { s, f }) }
    return { rows, store }
  }
  it('역할을 주면 시작 때 종료 NULL, 끝날 때 종료 시각 — run 행과 시작 시각이 같다', async () => {
    const { rows, store } = memStore()
    let t = 1_000
    const rec = createPhotoRunRecorder(store, () => t, { role: 'worker' })
    await rec.start()
    expect(photoRunRoleKey('worker')).toBe('photo-autofill:role:worker')
    expect(rows.get('photo-autofill:role:worker')).toEqual({ s: new Date(1_000), f: null })
    t = 5_000
    await rec.finish()
    expect(rows.get('photo-autofill:role:worker')).toEqual({ s: new Date(1_000), f: new Date(5_000) })
    expect(rows.get(PHOTO_RUN_STATE_KEY)).toEqual({ s: new Date(1_000), f: new Date(5_000) })
  })
  it('역할이 없으면(주입 저장소·테스트) 역할 행을 쓰지 않는다', async () => {
    const { rows, store } = memStore()
    const rec = createPhotoRunRecorder(store, () => 1)
    await rec.start()
    await rec.finish()
    expect([...rows.keys()]).toEqual([PHOTO_RUN_STATE_KEY])
  })
  it('역할 행 저장이 실패해도 던지지 않는다', async () => {
    const store: RunStateStore = {
      save: async (k) => {
        if (k.startsWith('photo-autofill:role:')) throw new Error('db down')
      },
    }
    const rec = createPhotoRunRecorder(store, () => 1, { role: 'worker' })
    await expect(rec.start()).resolves.toBeUndefined()
    await expect(rec.finish()).resolves.toBeUndefined()
  })
})
