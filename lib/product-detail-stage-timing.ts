/**
 * REGRESSION-FREEZE[detail-speed-stream-1208]: 상세 단계별 시간 서버 기록(환경변수 없이 표본만).
 * 숫자(ms)·상품 id/slug·캐시 구분만 남기고 쿠키·헤더·키·사용자 정보는 넣지 않는다.
 * 메모리에 모았다가 10분마다 NCloud 비공개 detail-stage-timing-1208/<날짜>/<시각>.json 으로 한 번 쓴다(창당 최대 300건) — manifest
 */
import { isObjectStorageConfigured, uploadStorageObjectPrivate } from '@/lib/object-storage'

export const DETAIL_STAGE_TIMING_PREFIX = 'detail-stage-timing-1208'
export const DETAIL_STAGE_TIMING_MAX_PER_WINDOW = 300
export const DETAIL_STAGE_TIMING_FLUSH_MS = 10 * 60 * 1000

export type DetailStageSample = {
  kind: 'page' | 'view' | 'similar-shelf'
  key: string
  ms: Record<string, number>
  note?: string
}

type Stored = DetailStageSample & { at: string }

const ALLOWED_KEY = /^[A-Za-z0-9_-]{1,80}$/

let buf: Stored[] = []
let dropped = 0
let lastFlushAt = Date.now()
let flushing = false

export function sanitizeDetailStageSample(s: DetailStageSample): DetailStageSample | null {
  if (!ALLOWED_KEY.test(s.key)) return null
  const ms: Record<string, number> = {}
  for (const [k, v] of Object.entries(s.ms)) {
    if (!/^[A-Za-z]{1,40}$/.test(k)) continue
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) ms[k] = Math.round(v)
  }
  const note = s.note && /^[a-z0-9:_-]{1,40}$/.test(s.note) ? s.note : undefined
  return { kind: s.kind, key: s.key, ms, ...(note ? { note } : {}) }
}

/** 표본 1건 기록 — 실패해도 화면에는 영향 없음 */
export function recordDetailStageSample(sample: DetailStageSample, now: Date = new Date()): void {
  const clean = sanitizeDetailStageSample(sample)
  if (!clean) return
  if (buf.length < DETAIL_STAGE_TIMING_MAX_PER_WINDOW) buf.push({ ...clean, at: now.toISOString() })
  else dropped += 1
  if (now.getTime() - lastFlushAt >= DETAIL_STAGE_TIMING_FLUSH_MS) void flushDetailStageSamples(now)
}

export function takeDetailStageSamplesForTest(): { samples: Stored[]; dropped: number } {
  const out = { samples: buf, dropped }
  buf = []
  dropped = 0
  return out
}

export async function flushDetailStageSamples(now: Date = new Date()): Promise<string | null> {
  if (flushing || buf.length === 0) return null
  flushing = true
  lastFlushAt = now.getTime()
  const samples = buf
  const droppedNow = dropped
  buf = []
  dropped = 0
  try {
    if (!isObjectStorageConfigured()) return null
    const iso = now.toISOString()
    const key = `${DETAIL_STAGE_TIMING_PREFIX}/${iso.slice(0, 10)}/${iso.replace(/[:.]/g, '-')}.json`
    await uploadStorageObjectPrivate({
      objectKey: key,
      body: Buffer.from(JSON.stringify({ at: iso, count: samples.length, dropped: droppedNow, samples }), 'utf8'),
      contentType: 'application/json; charset=utf-8',
    })
    return key
  } catch (e) {
    console.error('[detail-stage-timing] flush failed', e instanceof Error ? e.name : 'error')
    return null
  } finally {
    flushing = false
  }
}
