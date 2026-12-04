import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  PIXABAY_SLOT_FILLED_KIND,
  PIXABAY_SLOTS_PERSISTED_KIND,
  pixabaySlotFilledLog,
  pixabaySlotsPersistedLog,
} from '@/lib/pixabay-slot-filled-log-1204'

const jobSrc = readFileSync(resolve(__dirname, 'register-auto-photo-register-job.ts'), 'utf8')

describe('칸 저장 성공 로그 (kind pixabay-slot-filled / pixabay-slots-persisted)', () => {
  it('칸 채움 로그 키는 productId·day·sourcePhotoId·source 이고 API 키 칸이 없다', () => {
    const row = pixabaySlotFilledLog({ productId: 'p1', day: 3, sourcePhotoId: 'pb-123' })
    expect(row).toEqual({
      kind: PIXABAY_SLOT_FILLED_KIND,
      productId: 'p1',
      day: 3,
      sourcePhotoId: 'pb-123',
      source: 'pixabay',
    })
    expect(PIXABAY_SLOT_FILLED_KIND).toBe('pixabay-slot-filled')
    expect(JSON.stringify(row)).not.toMatch(/api[_-]?key/i)
  })

  it('상품 저장 로그는 filled 칸 수와 wrote 성공 여부를 남긴다', () => {
    expect(pixabaySlotsPersistedLog({ productId: 'p1', filled: 4, wrote: true })).toEqual({
      kind: PIXABAY_SLOTS_PERSISTED_KIND,
      productId: 'p1',
      filled: 4,
      wrote: true,
    })
    expect(pixabaySlotsPersistedLog({ productId: 'p1', filled: 2, wrote: false }).wrote).toBe(false)
    expect(PIXABAY_SLOTS_PERSISTED_KIND).toBe('pixabay-slots-persisted')
  })

  it('게이트 채움 작업은 칸 저장·상품 persist 직후 이 kind 로 JSON 로그를 남긴다', () => {
    expect(jobSrc).toContain("from '@/lib/pixabay-slot-filled-log-1204'")
    expect(jobSrc).toContain('console.log(JSON.stringify(pixabaySlotFilledLog(')
    expect(jobSrc).toContain('console.log(JSON.stringify(pixabaySlotsPersistedLog(')
    expect(jobSrc).toContain('wrote: wrotePhotos.count === 1')
  })
})
