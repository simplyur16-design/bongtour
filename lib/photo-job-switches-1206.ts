/**
 * 사진 자동 회차 스위치 해석 — worker 회차는 BONGTOUR_AUTO_PHOTO_FILL 이 없어도 교체·채움 단계가 돈다.
 * 배경(12/06 조사): 12/01 14:33 PR #203 이 사진 회차를 web → worker 로 옮긴 뒤, worker 에는 FLIP 만 켜져 있어
 * 매시 :30 회차는 도는데 `sw.fill` 이 필요한 단계(사이트 점검·공개/등록대기 틀린 칸 교체·빈 일차 채움·04b 힐)가
 * 전부 건너뛰어졌다. AssetUsageLog 의 시스템 교체('auto')·예외('photo-exception') 기록이 12/01 14:39 이후 0건.
 * 규칙: worker 에서는 BONGTOUR_AUTO_PHOTO_FILL 이 비어 있어도 fill 이 켜진다. 명시적으로 0/false/off/no 로 끈 경우만 존중한다.
 * web·fulfill·all 은 기존대로 '1' 일 때만 켜진다(요청 경로 보호). 값은 기록하지 않고 이름·상태 코드만 기록한다.
 * REGRESSION-FREEZE[photo-job-worker-fill-default-1206]: worker 는 FILL 미설정이어도 fill 단계 실행, 명시적 끄기만 존중 — manifest
 */
import type { InstrumentationProcessRole } from '@/lib/instrumentation-process-role'

export type PhotoJobEnv = Record<string, string | undefined>

export type PhotoFillSource = 'env_on' | 'worker_default' | 'explicit_off' | 'off'

export type ResolvedPhotoJobSwitches = {
  fill: boolean
  flip: boolean
  record: boolean
  fillSource: PhotoFillSource
}

const FILL_ENV = 'BONGTOUR_AUTO_PHOTO_FILL'
const FLIP_ENV = 'BONGTOUR_AUTO_REGISTER_FLIP'
const RECORD_ENV = 'BONGTOUR_AUTO_REGISTER_RECORD'

const OFF_VALUES = new Set(['0', 'false', 'off', 'no'])

const isOne = (env: PhotoJobEnv, k: string) => (env[k] ?? '').trim() === '1'

/** 값이 0/false/off/no 이면 사람이 일부러 끈 것이다(비어 있거나 다른 값이면 끈 것이 아니다). */
export function isPhotoFillExplicitlyOff(env: PhotoJobEnv): boolean {
  return OFF_VALUES.has((env[FILL_ENV] ?? '').trim().toLowerCase())
}

export function resolvePhotoJobSwitches(env: PhotoJobEnv, role: InstrumentationProcessRole): ResolvedPhotoJobSwitches {
  const flip = isOne(env, FLIP_ENV)
  const record = flip || isOne(env, RECORD_ENV)
  if (isOne(env, FILL_ENV)) return { fill: true, flip, record, fillSource: 'env_on' }
  if (isPhotoFillExplicitlyOff(env)) return { fill: false, flip, record, fillSource: 'explicit_off' }
  if (role === 'worker') return { fill: true, flip, record, fillSource: 'worker_default' }
  return { fill: false, flip, record, fillSource: 'off' }
}

/** ScraperSupplierState 단계 행의 사유 코드(소문자·숫자·밑줄, 40자 이내). 값·비밀 없음. */
export function photoJobSwitchesStopReason(s: ResolvedPhotoJobSwitches): string {
  return `fill_${s.fillSource}_flip_${s.flip ? 'on' : 'off'}`
}

/** FILL 이 비어 있어 worker 기본값으로 켠 경우의 경고(변수 이름만, 값 없음). 아니면 null. */
export function photoJobSwitchesWarning(s: ResolvedPhotoJobSwitches, role: InstrumentationProcessRole): string | null {
  if (s.fillSource === 'worker_default') {
    return `[auto-photo] ${FILL_ENV} 미설정 — worker(${role}) 기본값으로 교체·채움 단계를 실행합니다(끄려면 ${FILL_ENV}=0).`
  }
  if (s.fillSource === 'explicit_off') {
    return `[auto-photo] ${FILL_ENV} 가 명시적으로 꺼져 있어 교체·채움 단계를 건너뜁니다.`
  }
  if (s.fillSource === 'off' && role !== 'worker') {
    return `[auto-photo] role=${role} 에서는 ${FILL_ENV}=1 일 때만 교체·채움 단계를 실행합니다.`
  }
  return null
}
