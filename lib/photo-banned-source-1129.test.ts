/**
 * REGRESSION-FREEZE[photo-run-budget-judge-1129]
 * 확정 명소 불일치는 정기 자동 채움이 교체하고, 맞는 사진이 없으면 빈칸으로 둔다.
 * 기존 Wikimedia 사진은 사장님 2026-11-29 17:34로 교체·비우기 대상이 아니다. 신규 후보 Wikimedia·Unsplash·AI 차단은 그대로.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import type { AcquireInput, AcquireResult } from '@/lib/photo-autofill-acquire'
import { PublicPhotoUsage } from '@/lib/photo-autofill-gate'
import { photoIsBannedSource, photoIsConfirmedWrong, CONFIRMED_WRONG_PHOTOS_1129 } from '@/lib/photo-banned-source-1129'
import { buildRegistrationPhotoInput, photoUrlsOf, type ProductPhotoFacts } from '@/lib/photo-gate-runner'
import { healBlockedSlots, type HealDeps } from '@/lib/photo-heal'
import { pendingWrongPhotoBlocks, publicWrongPhotoBlocks, runWrongPhotoRounds, shouldClearWhenUnreplaceable, publicWrongPhotoDeadlineAtMs, pendingWrongPhotoDeadlineAtMs } from '@/lib/photo-replace-wrong-1128'
import type { PhotoException } from '@/lib/photo-exception-list'
import { evaluateRegistrationPhotos, registrationBlockCodes, STORED_SIGHT_MISMATCH_DETAIL } from '@/lib/register-photo-registration-gate'

const FIX = JSON.parse(readFileSync(new URL('./photo-run-budget-judge-1129.fixture.json', import.meta.url), 'utf8')) as Record<
  string,
  { destination: string; primaryDestination: string | null; schedule: Array<Record<string, unknown>> }
>

const WIKI = {
  url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Tanah_Lot_Temple.jpg',
  imageSource: { source: 'Wikimedia Commons', photographer: 'someone', originalLink: 'https://commons.wikimedia.org/wiki/File:Tanah_Lot_Temple.jpg', externalId: 'File:Tanah_Lot_Temple.jpg', sight: 'Tanah Lot' },
}

function factsOf(slug: string, mutate?: (rows: Array<Record<string, unknown>>) => void, cover?: Partial<ProductPhotoFacts>, id?: string): ProductPhotoFacts {
  const f = FIX[slug]!
  const rows = JSON.parse(JSON.stringify(f.schedule)) as Array<Record<string, unknown>>
  mutate?.(rows)
  return {
    id: id ?? slug,
    destination: f.destination,
    primaryDestination: f.primaryDestination,
    schedule: JSON.stringify(rows),
    bgImageUrl: null,
    bgImageExternalId: null,
    bgImageSource: null,
    bgImagePhotographer: null,
    bgImageSourceUrl: null,
    bgImageRehostSearchLabel: null,
    bgImagePlaceName: null,
    bgImageIsGenerated: null,
    ...cover,
  } as unknown as ProductPhotoFacts
}

function gateBlocks(p: ProductPhotoFacts) {
  const probes: Record<string, { bytes: number; width: number }> = {}
  for (const u of photoUrlsOf(p)) probes[u] = { bytes: 1000, width: 1600 }
  return evaluateRegistrationPhotos(buildRegistrationPhotoInput(p, new PublicPhotoUsage(), probes)).blocks
}

const wikiDay = (manual: boolean) => (rows: Array<Record<string, unknown>>) => {
  rows[3]!.imageUrl = WIKI.url
  rows[3]!.imageSource = { ...WIKI.imageSource }
  rows[3]!.imageManualSelected = manual
}

const okPhoto = {
  url: 'https://cdn.example.com/photo-pool/new.webp',
  source: 'Pixabay',
  photographer: 'p',
  originalLink: 'https://pixabay.com/photos/tanah-lot-temple-bali-1234/',
  externalId: '1234',
  bytes: 1000,
  width: 1600,
  sight: 'Tanah Lot',
  matched: 'tanah lot',
  query: 'Tanah Lot',
  via: 'pixabay',
}

function makeDeps(over: Partial<HealDeps> & { acquire: HealDeps['acquire'] }) {
  const exceptions: PhotoException[] = []
  const writes: string[] = []
  const covers: Array<Record<string, unknown>> = []
  const replaces: Array<{ sourceType: string; notes: string }> = []
  const deps: HealDeps = {
    writeSchedule: async (_id, _exp, next) => (writes.push(next), true),
    writeCover: async (_id, data) => (covers.push(data), true),
    recordException: async (e) => void exceptions.push(e),
    recordReplace: async (r) => void replaces.push(r),
    usage: new PublicPhotoUsage(),
    ...over,
  }
  return { deps, exceptions, writes, covers, replaces }
}

const failAcquire = async (input: AcquireInput): Promise<AcquireResult> => ({
  ok: false,
  skipped: false,
  tried: [],
  exception: { productId: input.productId, day: input.day, kind: input.kind, sight: null, query: null, reason: 'no_sight_match', detail: 'rejects=no_sight_match:9', origin: 'heal', at: new Date().toISOString() },
})

describe('출처 판정(URL·원본 링크 호스트·source)', () => {
  it('Wikimedia·Wikipedia·Commons 는 막고, 우리 풀 파일·Pixabay·Openverse CC0 는 막지 않는다', () => {
    expect(photoIsBannedSource({ url: WIKI.url })).toBe(true)
    expect(photoIsBannedSource({ url: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/x.webp', originalLink: 'https://commons.wikimedia.org/wiki/File:X.jpg' })).toBe(true)
    expect(photoIsBannedSource({ url: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/x.webp', originalLink: 'https://en.wikipedia.org/wiki/X' })).toBe(true)
    expect(photoIsBannedSource({ url: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/x.webp', source: 'Wikimedia Commons' })).toBe(true)
    expect(photoIsBannedSource({ url: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/x.webp', source: 'wikimedia' })).toBe(true)
    expect(photoIsBannedSource({ url: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/wikimedia-like-name.webp', source: 'PhotoPool', originalLink: 'https://www.pexels.com/photo/x-1/' })).toBe(false)
    expect(photoIsBannedSource({ url: 'https://cdn.pixabay.com/photo/a.jpg', source: 'Pixabay', originalLink: 'https://pixabay.com/photos/a-1/' })).toBe(false)
    expect(photoIsBannedSource({ url: 'https://live.staticflickr.com/a.jpg', source: 'cc0', originalLink: 'https://www.flickr.com/photos/a/1' })).toBe(false)
    expect(photoIsBannedSource({ url: 'https://notwikimedia.org.example.com/a.jpg' })).toBe(false)
  })
})

describe('게이트: photo_banned_source', () => {
  it('일차 칸: 관리자가 고른 칸이어도 게이트는 막고, 공개 교체 대상에서는 빼되 등록대기는 교체 대상이다(사장님 11/29 17:34 → 12/06 00:21 등록대기만 변경)', () => {
    for (const manual of [false, true]) {
      const blocks = gateBlocks(factsOf('pkg-nl-0029', wikiDay(manual)))
      const b = blocks.filter((x) => x.reason === 'photo_banned_source')
      expect(b.map((x) => `${x.kind}:${x.day}`)).toEqual(['day:4'])
      expect(registrationBlockCodes(blocks)).toContain('photo_wrong_kind')
      expect(publicWrongPhotoBlocks(blocks).some((x) => x.reason === 'photo_banned_source')).toBe(false)
      // 등록대기: 사장님 2026-12-06 00:21 '픽사베이나 기존 사진으로 변경해' — 교체 대상(공개 상품은 그대로 제외)
      expect(pendingWrongPhotoBlocks(blocks).filter((x) => x.reason === 'photo_banned_source').map((x) => `${x.kind}:${x.day}`)).toEqual(['day:4'])
    }
  })
  it('대표 칸: 게이트는 Wikimedia 대표를 표시하고, 공개 교체 대상에서는 빼되 등록대기 교체 대상에는 넣는다', () => {
    const p = factsOf('pkg-nl-0029', undefined, { bgImageUrl: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/c.webp', bgImageSource: 'wikimedia', bgImageSourceUrl: 'https://commons.wikimedia.org/wiki/File:C.jpg' })
    const blocks = gateBlocks(p)
    expect(blocks.some((x) => x.kind === 'cover' && x.reason === 'photo_banned_source')).toBe(true)
    expect(publicWrongPhotoBlocks(blocks).some((x) => x.kind === 'cover' && x.reason === 'photo_banned_source')).toBe(false)
    expect(pendingWrongPhotoBlocks(blocks).some((x) => x.kind === 'cover' && x.reason === 'photo_banned_source')).toBe(true)
  })
  it('Wikimedia 가 아닌 사진은 이 사유로 막지 않는다', () => {
    expect(gateBlocks(factsOf('pkg-nl-0029')).some((x) => x.reason === 'photo_banned_source')).toBe(false)
  })
})

describe('heal: 기존 Wikimedia 는 유지, 신규 Wikimedia 후보는 거부', () => {
  const wikiBlocksDirect = (manual: boolean) => {
    const p = factsOf('pkg-nl-0029', wikiDay(manual))
    // 자동 경로는 publicWrongPhotoBlocks 에서 빠지지만, 직접 넣어도 heal 이 기존 칸을 건드리지 않는지 검증
    const blocks = gateBlocks(p).filter((b) => b.day === 4 && b.reason === 'photo_banned_source')
    return { p, blocks }
  }
  const input = (p: ProductPhotoFacts, blocks: ReturnType<typeof gateBlocks>) => ({ productId: p.id, destinationTerms: ['발리', 'Bali'], cityTerms: ['Bali'], schedule: p.schedule, cover: null, blocks })

  it('기존 Wikimedia 일차(관리자 선택 포함)는 맞는 후보가 있어도 교체하지 않고, 못 찾아도 비우지 않는다', async () => {
    expect(shouldClearWhenUnreplaceable({ productId: 'pkg-nl-0029', day: 4, reasons: ['photo_banned_source'], details: ['banned source: wikimedia'] })).toBe(false)
    for (const manual of [true, false]) {
      const { p, blocks } = wikiBlocksDirect(manual)
      expect(publicWrongPhotoBlocks(gateBlocks(p)).some((x) => x.reason === 'photo_banned_source')).toBe(false)
      const found = makeDeps({ acquire: async () => ({ ok: true, tried: [], photo: okPhoto as never }), clearUnreplaceable: shouldClearWhenUnreplaceable })
      const resFound = await healBlockedSlots(input(p, blocks), found.deps)
      expect(resFound.replaced).toEqual([])
      expect(resFound.schedule).toBe(p.schedule)
      expect(found.writes).toEqual([])
      const none = makeDeps({ acquire: failAcquire, clearUnreplaceable: shouldClearWhenUnreplaceable })
      const resNone = await healBlockedSlots(input(p, blocks), none.deps)
      expect(resNone.cleared).toBeUndefined()
      expect(resNone.schedule).toBe(p.schedule)
      expect(none.writes).toEqual([])
    }
  })

  it('기존 Wikimedia 대표도 교체·비우기 대상이 아니다', async () => {
    const cover = { bgImageUrl: 'https://upload.wikimedia.org/wikipedia/commons/c/c1/C.jpg', bgImageSource: 'wikimedia', bgImageSourceUrl: 'https://commons.wikimedia.org/wiki/File:C.jpg', bgImageExternalId: 'File:C.jpg' }
    const p = factsOf('pkg-nl-0029', undefined, cover)
    const all = gateBlocks(p)
    const blocks = all.filter((b) => b.kind === 'cover' && b.reason === 'photo_banned_source')
    expect(blocks.length).toBe(1)
    expect(publicWrongPhotoBlocks(all).filter((b) => b.kind === 'cover')).toEqual([])
    const heal = { productId: p.id, destinationTerms: ['발리'], cityTerms: ['Bali'], schedule: p.schedule, cover: { url: cover.bgImageUrl, externalId: cover.bgImageExternalId, source: cover.bgImageSource, originalLink: cover.bgImageSourceUrl, placeLabel: 'Tanah Lot' }, blocks }
    const ok = makeDeps({ acquire: async () => ({ ok: true, tried: [], photo: okPhoto as never }), clearUnreplaceable: shouldClearWhenUnreplaceable })
    await healBlockedSlots(heal, ok.deps)
    expect(ok.covers).toEqual([])
    const none = makeDeps({ acquire: failAcquire, clearUnreplaceable: shouldClearWhenUnreplaceable })
    const res = await healBlockedSlots(heal, none.deps)
    expect(none.covers).toEqual([])
    expect(res.cleared).toBeUndefined()
  })

  it('후보가 Wikimedia 출처면 쓰지 않는다(새 Wikimedia 0). 기존 칸이 다른 사유로만 대상일 때 후보는 버리고 확정 불일치면 비운다', async () => {
    const p = factsOf('pkg-nl-0029')
    const blocks: ReturnType<typeof gateBlocks> = [
      { kind: 'day', day: 4, reason: 'photo_sight_mismatch', detail: `${STORED_SIGHT_MISMATCH_DETAIL}Tanah Lot` },
    ]
    const wikiCand = { ...okPhoto, url: 'https://upload.wikimedia.org/wikipedia/commons/b/b1/X.jpg', source: 'Wikimedia Commons', originalLink: 'https://commons.wikimedia.org/wiki/File:X.jpg' }
    const h = makeDeps({ acquire: async () => ({ ok: true, tried: [], photo: wikiCand as never }), clearUnreplaceable: shouldClearWhenUnreplaceable })
    const res = await healBlockedSlots(input(p, blocks), h.deps)
    expect(h.exceptions.map((e) => e.reason)).toContain('banned_source_candidate')
    for (const w of h.writes) expect(w).not.toContain('commons.wikimedia.org/wiki/File:X.jpg')
    expect((JSON.parse(res.schedule!) as Array<Record<string, unknown>>)[3]!.imageUrl).toBe('')
  })
})

describe('heal(replaceBannedSource): 등록대기 기존 Wikimedia 칸은 가진 사진·Pixabay 로 교체, 못 바꾸면 비우지 않고 유지(사장님 2026-12-06 00:21)', () => {
  const pending = (manual: boolean) => {
    const p = factsOf('pkg-nl-0029', wikiDay(manual))
    const blocks = pendingWrongPhotoBlocks(gateBlocks(p)).filter((b) => b.kind === 'day' && b.day === 4 && b.reason === 'photo_banned_source')
    return { p, blocks }
  }
  const input = (p: ProductPhotoFacts, blocks: ReturnType<typeof gateBlocks>) => ({ productId: p.id, destinationTerms: ['발리', 'Bali'], cityTerms: ['Bali'], schedule: p.schedule, cover: null, blocks })
  const day4 = (schedule: string | null) => (JSON.parse(schedule!) as Array<Record<string, unknown>>)[3]!

  it('가진 사진·Pixabay 후보가 있으면 관리자 선택 칸까지 교체한다(출처 이유만으로 대상이 된 칸)', async () => {
    for (const manual of [false, true]) {
      const { p, blocks } = pending(manual)
      expect(blocks.length).toBe(1)
      const h = makeDeps({ acquire: async () => ({ ok: true, tried: [], photo: okPhoto as never }), replaceBannedSource: true })
      const res = await healBlockedSlots(input(p, blocks), h.deps)
      expect(res.replaced.map((r) => `${r.kind}:${r.day}`)).toEqual(['day:4'])
      expect(String(day4(res.schedule).imageUrl)).toBe(okPhoto.url)
      expect(JSON.stringify(day4(res.schedule))).not.toMatch(/wikimedia/i)
      expect(h.replaces.length).toBe(1)
    }
  })

  it('맞는 사진을 못 찾으면 비우지 않고 기존 사진을 그대로 둔다(예외 기록만)', async () => {
    for (const manual of [false, true]) {
      const { p, blocks } = pending(manual)
      // 비우기 콜백을 넘기지 않는 등록대기 경로 그대로, 그리고 넘겨도 확정 목록 밖이면 비우지 않는다
      for (const extra of [{}, { clearUnreplaceable: shouldClearWhenUnreplaceable }]) {
        const h = makeDeps({ acquire: failAcquire, replaceBannedSource: true, ...extra })
        const res = await healBlockedSlots(input(p, blocks), h.deps)
        expect(res.replaced).toEqual([])
        expect(res.cleared).toBeUndefined()
        expect(res.schedule).toBe(p.schedule)
        expect(h.writes).toEqual([])
        expect(String(day4(res.schedule).imageUrl)).toBe(WIKI.url)
      }
    }
  })

  it('후보가 Wikimedia 출처면 쓰지 않고 기존 사진을 유지한다(새 Wikimedia 0)', async () => {
    const { p, blocks } = pending(false)
    const wikiCand = { ...okPhoto, url: 'https://upload.wikimedia.org/wikipedia/commons/b/b1/X.jpg', source: 'Wikimedia Commons', originalLink: 'https://commons.wikimedia.org/wiki/File:X.jpg' }
    const h = makeDeps({ acquire: async () => ({ ok: true, tried: [], photo: wikiCand as never }), replaceBannedSource: true })
    const res = await healBlockedSlots(input(p, blocks), h.deps)
    expect(h.exceptions.map((e) => e.reason)).toContain('banned_source_candidate')
    expect(res.replaced).toEqual([])
    expect(h.writes).toEqual([])
    expect(res.schedule).toBe(p.schedule)
  })

  it('어느 일차든 출처만 문제인 칸은 못 바꿔도 비워지지 않는다(이동일 포함)', async () => {
    const f = FIX['pkg-nl-0029']!
    for (let i = 0; i < f.schedule.length; i++) {
      const p = factsOf('pkg-nl-0029', (rows) => {
        rows[i]!.imageUrl = WIKI.url
        rows[i]!.imageSource = { ...WIKI.imageSource }
      })
      const blocks = pendingWrongPhotoBlocks(gateBlocks(p)).filter((b) => b.kind === 'day' && b.day === i + 1 && b.reason === 'photo_banned_source')
      expect(blocks.length).toBe(1)
      const h = makeDeps({ acquire: failAcquire, replaceBannedSource: true })
      const res = await healBlockedSlots(input(p, blocks), h.deps)
      expect(res.cleared).toBeUndefined()
      expect(h.writes).toEqual([])
      expect(String((JSON.parse(res.schedule!) as Array<Record<string, unknown>>)[i]!.imageUrl)).toBe(WIKI.url)
    }
  })

  it('대표 Wikimedia 도 교체하되 못 찾으면 비우지 않는다', async () => {
    const cover = { bgImageUrl: 'https://upload.wikimedia.org/wikipedia/commons/c/c1/C.jpg', bgImageSource: 'wikimedia', bgImageSourceUrl: 'https://commons.wikimedia.org/wiki/File:C.jpg', bgImageExternalId: 'File:C.jpg' }
    const p = factsOf('pkg-nl-0029', undefined, cover)
    const blocks = pendingWrongPhotoBlocks(gateBlocks(p)).filter((b) => b.kind === 'cover')
    expect(blocks.map((b) => b.reason)).toContain('photo_banned_source')
    const heal = { productId: p.id, destinationTerms: ['발리'], cityTerms: ['Bali'], schedule: p.schedule, cover: { url: cover.bgImageUrl, externalId: cover.bgImageExternalId, source: cover.bgImageSource, originalLink: cover.bgImageSourceUrl, placeLabel: 'Tanah Lot' }, blocks }
    const ok = makeDeps({ acquire: async () => ({ ok: true, tried: [], photo: okPhoto as never }), replaceBannedSource: true })
    await healBlockedSlots(heal, ok.deps)
    expect(ok.covers.length).toBe(1)
    const none = makeDeps({ acquire: failAcquire, replaceBannedSource: true })
    const res = await healBlockedSlots(heal, none.deps)
    expect(none.covers).toEqual([])
    expect(res.cleared).toBeUndefined()
  })

  it('옵션이 없으면(공개 상품 경로) 기존 Wikimedia 는 그대로 둔다 — 등록대기 경로(runPhotoHealForProduct)만 옵션을 켠다', () => {
    const { p, blocks } = pending(false)
    return healBlockedSlots(input(p, blocks), makeDeps({ acquire: async () => ({ ok: true, tried: [], photo: okPhoto as never }) }).deps).then((res) => {
      expect(res.replaced).toEqual([])
      const runner = readFileSync(new URL('./photo-gate-runner.ts', import.meta.url), 'utf8')
      expect(runner).toContain('replaceBannedSource: true')
      expect((runner.match(/replaceBannedSource/g) ?? []).length).toBe(1)
    })
  })
})

describe('확정 불일치 비우기 범위', () => {
  it('저장 명소 불일치(STORED_SIGHT_MISMATCH)는 못 찾으면 비우고, 출처 메타 불일치(SOURCE_META)는 확정 목록에 있을 때만 비운다', async () => {
    // pkg-nl-0029 D4: 저장 명소가 그날 정답 명소에 없음(확정)
    const p29 = factsOf('pkg-nl-0029')
    const b29 = publicWrongPhotoBlocks(gateBlocks(p29)).filter((b) => b.day === 4)
    expect(b29.length).toBeGreaterThan(0)
    const h29 = makeDeps({ acquire: failAcquire, clearUnreplaceable: shouldClearWhenUnreplaceable })
    const r29 = await healBlockedSlots({ productId: p29.id, destinationTerms: ['발리', 'Bali'], cityTerms: ['Bali'], schedule: p29.schedule, cover: null, blocks: b29 }, h29.deps)
    expect(r29.cleared).toBe(1)
    expect((JSON.parse(r29.schedule!) as Array<Record<string, unknown>>)[3]!.imageUrl).toBe('')

    // pkg-nl-0036 D1: 확정 오답 목록(상품 ID·일차·사진 ID 일치) → 비운다
    const conf = CONFIRMED_WRONG_PHOTOS_1129[0]!
    const realId = conf.productId
    const p36 = factsOf('pkg-nl-0036', undefined, undefined, realId)
    const b36 = publicWrongPhotoBlocks(gateBlocks(p36)).filter((b) => b.day === 1)
    expect(b36.length).toBe(1)
    const h36 = makeDeps({ acquire: failAcquire, clearUnreplaceable: shouldClearWhenUnreplaceable })
    const r36 = await healBlockedSlots({ productId: realId, destinationTerms: [p36.destination!], cityTerms: [], schedule: p36.schedule, cover: null, blocks: b36 }, h36.deps)
    expect(r36.cleared).toBe(1)
    expect((JSON.parse(r36.schedule!) as Array<Record<string, unknown>>)[0]!.imageUrl).toBe('')

    // 같은 일반 출처 메타 불일치라도 확정 목록에 없는 상품은 비우지 않는다(유지 + 예외)
    const pOther = factsOf('pkg-nl-0036', undefined, undefined, 'some-other-product')
    const bOther = publicWrongPhotoBlocks(gateBlocks(pOther)).filter((b) => b.day === 1)
    const hOther = makeDeps({ acquire: failAcquire, clearUnreplaceable: shouldClearWhenUnreplaceable })
    const rOther = await healBlockedSlots({ productId: 'some-other-product', destinationTerms: [pOther.destination!], cityTerms: [], schedule: pOther.schedule, cover: null, blocks: bOther }, hOther.deps)
    expect(rOther.cleared).toBeUndefined()
    expect(hOther.writes).toEqual([])
  })

  it('확정 목록은 사진이 바뀌면 자동 해제된다', () => {
    const c = CONFIRMED_WRONG_PHOTOS_1129[0]!
    expect(photoIsConfirmedWrong(c.productId, c.day, c.externalId)).toBe(true)
    expect(photoIsConfirmedWrong(c.productId, c.day, 'other')).toBe(false)
    expect(photoIsConfirmedWrong(c.productId, c.day + 1, c.externalId)).toBe(false)
    expect(photoIsConfirmedWrong(c.productId, null, c.externalId)).toBe(false)
  })
})

describe('대량 교체가 등록대기 단계를 굶기지 않는다(가짜 시계)', () => {
  const MIN = 60 * 1000
  it('공개 단계 200상품(상품당 1분)은 45분에서 멈추고 남은 상품은 뒤로 넘기며, 등록대기는 자기 한도로 전부 처리된다', async () => {
    let t = 0
    const ids = Array.from({ length: 200 }, (_, i) => `pub${i}`)
    const done: string[] = []
    const pub = await runWrongPhotoRounds({
      productIds: ids,
      processOne: async (id) => (done.push(id), (t += MIN), { replaced: 1, quotaLimited: false }),
      quotaResumeAtMs: () => null,
      now: () => t,
      sleep: async () => {},
      deadlineAtMs: publicWrongPhotoDeadlineAtMs(0),
    })
    expect(pub.stopReason).toBe('time_budget')
    expect(done.length).toBe(45)
    expect(pub.remaining.length).toBe(155)
    const pendingDone: string[] = []
    const pend = await runWrongPhotoRounds({
      productIds: ['pe1', 'pe2', 'pe3'],
      processOne: async (id) => (pendingDone.push(id), (t += MIN), { replaced: 1, quotaLimited: false }),
      quotaResumeAtMs: () => null,
      now: () => t,
      sleep: async () => {},
      deadlineAtMs: pendingWrongPhotoDeadlineAtMs(t),
    })
    expect(pend.stopReason).toBe('done')
    expect(pendingDone).toEqual(['pe1', 'pe2', 'pe3'])
  })
})

describe('소스 확인', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
  it('공개 교체 단계만 비우기 옵션을 넘기고 등록대기 단계는 넘기지 않는다', () => {
    const runner = read('./photo-gate-runner.ts')
    expect(runner.match(/clearUnreplaceable: shouldClearWhenUnreplaceable/g)?.length).toBe(1)
    const pendingFn = runner.slice(runner.indexOf('export async function runPendingWrongPhotoReplaceLive'))
    expect(pendingFn).not.toContain('clearUnreplaceable')
  })
})
