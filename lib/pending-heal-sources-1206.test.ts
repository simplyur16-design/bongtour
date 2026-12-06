/**
 * REGRESSION-FREEZE[pending-heal-sources-1206] · REGRESSION-FREEZE[pending-heal-gate-trial-1206]
 * 사장님 2026-12-06 12:30~12:32 '자동힐로 교정해서 등록되게하라' — 등록대기 틀린 칸 힐이 사진을 못 가져오거나,
 * 넣은 사진을 다음 판정에서 게이트가 다시 막던 원인 교정.
 * - 힐이 넣는 사진에 후보 판정 근거(title·tags)를 저장 → 게이트가 같은 근거로 본다(원본 주소 slug 만 보고 다시 불일치로 막던 것)
 * - 넣기 전 게이트 시험 판정(dayPhotoGateTrial) — 게이트가 막을 후보는 건너뛰고 다음 후보
 * - 가진 사진은 원본 주소가 없어도 후보(사장님 12/05 22:47), 풀 재사용 칸(source PhotoPool)도 가진 사진 목록에
 * - 검색어는 imageKeyword 의 '/ 묘사' 꼬리를 뗀 첫 구간 우선, 후보 0건 사유는 부르지도 않은 Pexels 가 아니라 no_candidates
 * - 등록대기 힐(runPhotoHealForProduct)도 자동 채움과 같이 lookupOwned·countryKey 를 넘긴다
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/pexels-pause', () => ({ isPexelsPaused: () => true, PEXELS_PAUSED_UNTIL_MS: Number.MAX_SAFE_INTEGER }))

import { acquireVerifiedPhoto, slashHeadFirst, isWikimediaNonPhoto, type AcquireDeps } from '@/lib/photo-autofill-acquire'
import { PublicPhotoUsage, type AutofillCandidate } from '@/lib/photo-autofill-gate'
import { healBlockedSlots, type HealDeps } from '@/lib/photo-heal'
import { buildOwnedPhotoIndex, ownedCandidatesForSight } from '@/lib/photo-owned-reuse-1205'
import { dayPhotoGateTrial } from '@/lib/photo-gate-trial-1206'
import { pendingWrongPhotoBlocks } from '@/lib/photo-replace-wrong-1128'
import { evaluateRegistrationPhotos } from '@/lib/register-photo-registration-gate'
import { photoIsBannedSource } from '@/lib/photo-banned-source-1129'
import { isBlockedAutoFillOrigin } from '@/lib/photo-autofill-blocked-origin'

const NCLOUD = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/'
const DEST = ['이스탄불', '터키', 'istanbul']

function day1(src: Record<string, unknown>, url = `${NCLOUD}old-d1.webp`) {
  return {
    day: 1,
    title: '이스탄불 · 블루모스크',
    routeText: '이스탄불 - 블루모스크 - 그랜드바자르',
    description: null,
    imageUrl: url,
    imageSource: src,
  }
}

/** 지금 칸: 다른 도시(에펠탑) 출처의 사진 → 게이트 '출처 메타 불일치' */
const WRONG = { source: 'Pexels', photographer: 'A', originalLink: 'https://www.pexels.com/photo/eiffel-tower-paris-night-111/', externalId: '111' }

function gate(schedule: string) {
  return evaluateRegistrationPhotos({ productId: 'p-1', destinationTerms: DEST, cover: null, schedule, usage: new PublicPhotoUsage(), probes: {} }).blocks.filter(
    (b) => !['photo_not_measured', 'photo_low_res', 'photo_over_bytes'].includes(b.reason),
  )
}

/** 원본 주소 slug 에는 명소가 없고 태그에만 있는 Pixabay 후보(실제 Pixabay 응답 모양) */
function pxCand(id: string, slug: string, tags: string[]): AutofillCandidate {
  const page = `https://pixabay.com/photos/${slug}-${id}/`
  return { id: `pb-${id}`, source: 'Pixabay', url: `https://pixabay.com/get/${id}_1280.jpg`, width: 1920, height: 1280, photographer: 'u', originalLink: page, pageUrl: page, altText: `${slug.replace(/-/g, ' ')} — ${tags.join(' ')}`, title: slug.replace(/-/g, ' '), tags }
}

function deps(stock: AutofillCandidate[], extra: Partial<AcquireDeps> = {}): AcquireDeps {
  return {
    search: async (tier) => (tier === 'pixabay' ? stock : []),
    stockStopped: (tier) => tier === 'pexels',
    commit: async (c) => ({ ok: true, url: `${NCLOUD}new-${c.id}.webp`, bytes: 150_000, width: 1920, source: c.source, photographer: String(c.photographer ?? ''), originalLink: String(c.originalLink ?? ''), externalId: c.id }),
    pause: async () => {},
    ...extra,
  }
}

async function heal(schedule: string, d: AcquireDeps) {
  let cur = schedule
  const blocks = pendingWrongPhotoBlocks(gate(schedule))
  const res = await healBlockedSlots(
    { productId: 'p-1', destinationTerms: DEST, cityTerms: ['istanbul'], schedule, cover: null, blocks },
    {
      acquire: (input) => acquireVerifiedPhoto(input, d),
      writeSchedule: async (_id, exp, next) => {
        if (exp !== cur) return false
        cur = next
        return true
      },
      writeCover: async () => true,
      recordException: async () => {},
      recordReplace: async () => {},
      usage: new PublicPhotoUsage(),
      replaceBannedSource: true,
    } satisfies HealDeps,
  )
  return { res, schedule: cur, blocksBefore: blocks }
}

describe('힐이 넣은 사진을 다음 판정에서 게이트가 다시 막지 않는다', () => {
  it('출처 메타 불일치 칸 → 태그로 명소가 확인된 Pixabay 사진으로 교체, 저장 칸에 title·tags 가 남아 게이트 통과', async () => {
    const schedule = JSON.stringify([day1(WRONG)])
    const before = gate(schedule)
    expect(before.map((b) => b.reason)).toContain('photo_sight_mismatch')
    const c = pxCand('5001', 'turkey-landmark-dome-architecture', ['blue mosque', 'istanbul', 'turkey', 'dome', 'architecture'])
    const { res, schedule: after } = await heal(schedule, deps([c]))
    expect(res.replaced.map((r) => r.day)).toEqual([1])
    const row = JSON.parse(after)[0]
    expect(row.imageSource.tags).toEqual(expect.arrayContaining(['blue mosque', 'istanbul']))
    expect(row.imageSource.title).toBe('turkey landmark dome architecture')
    expect(row.imageSource.via).toBe('pixabay')
    expect(String(row.imageSource.alt)).toContain('blue mosque')
    expect(row.imageSource.license).toBe('Pixabay Content License')
    expect(gate(after)).toEqual([])
  })

  it('게이트가 다시 막을 후보(다른 명소 출처 메타)는 넣지 않고 다음 후보를 쓴다', async () => {
    const schedule = JSON.stringify([day1(WRONG)])
    // 태그에 블루모스크가 있지만 출처 메타 근거가 다른 명소(성소피아만)인 후보 → 게이트 시험 판정이 막아야 한다
    const bad = pxCand('5002', 'hagia-sophia-istanbul', ['hagia sophia', 'istanbul', 'turkey'])
    const good = pxCand('5003', 'mosque-istanbul-sultanahmet', ['blue mosque', 'sultanahmet', 'istanbul'])
    const trialBad = dayPhotoGateTrial({ productId: 'p-1', destinationTerms: DEST, schedule, day: 1, photo: { url: bad.url, source: 'Pixabay', photographer: 'u', originalLink: String(bad.originalLink), sight: 'Blue Mosque', matched: 'blue mosque', title: bad.title, tags: bad.tags } })
    expect(trialBad.length).toBeGreaterThan(0)
    const { res, schedule: after } = await heal(schedule, deps([bad, good]))
    expect(res.replaced.map((r) => r.day)).toEqual([1])
    expect(JSON.parse(after)[0].imageSource.externalId).toBe('pb-5003')
    expect(gate(after)).toEqual([])
  })
})

describe('가진 사진(원본 주소 없음 포함)과 사유 표시', () => {
  it('원본 주소가 비어 있는 가진 사진도 같은 장소면 재사용 후보가 되고 힐이 넣는다', async () => {
    const owned = buildOwnedPhotoIndex([
      { id: 'other', schedule: JSON.stringify([{ day: 1, imageUrl: `${NCLOUD}blue-mosque-own.webp`, imageSource: { source: 'Pixabay', photographer: 'u', originalLink: '', sight: 'Blue Mosque', sightMatch: 'blue mosque', title: 'blue mosque istanbul', tags: ['blue mosque', 'istanbul'] } }]) },
    ])
    expect(owned).toHaveLength(1)
    const schedule = JSON.stringify([day1(WRONG)])
    const { res, schedule: after } = await heal(
      schedule,
      deps([], {
        lookupOwned: async (sight) => ownedCandidatesForSight(owned, sight).map((c) => ({ ...c, width: 1920, height: 1280, storedBytes: 150_000 })),
        commit: async (c) => ({ ok: true, url: c.url, bytes: 150_000, width: 1920, source: String(c.poolOriginSource ?? c.source), photographer: String(c.photographer ?? ''), originalLink: String(c.originalLink ?? ''), externalId: c.id }),
      }),
    )
    expect(res.replaced.map((r) => r.day)).toEqual([1])
    expect(JSON.parse(after)[0].imageUrl).toBe(`${NCLOUD}blue-mosque-own.webp`)
    expect(gate(after)).toEqual([])
  })

  it('풀 재사용으로 저장된 칸(source PhotoPool, pexels 원본)도 가진 사진 목록에 들어간다', () => {
    const idx = buildOwnedPhotoIndex([
      { id: 'o', schedule: JSON.stringify([{ day: 1, imageUrl: `${NCLOUD}x.webp`, imageSource: { source: 'PhotoPool', originalLink: 'https://www.pexels.com/photo/blue-mosque-222/', sight: 'Blue Mosque', sightMatch: 'blue mosque' } }]) },
    ])
    expect(idx.map((e) => e.origin)).toEqual(['Pexels'])
  })

  it('후보가 하나도 없으면 사유는 no_candidates(부르지 않은 Pexels 한도가 아님)', async () => {
    const r = await acquireVerifiedPhoto(
      { productId: 'p-1', kind: 'day', day: 1, sights: ['Blue Mosque'], cityTerms: ['istanbul'], destinationText: DEST.join(' '), usage: new PublicPhotoUsage(), origin: 'heal' },
      deps([]),
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.exception.reason).toBe('no_candidates')
  })

  it("검색어는 '/ 묘사 / 구도' 꼬리를 뗀 첫 구간을 먼저 쓴다(한글 첫 구간은 그대로)", () => {
    expect(slashHeadFirst('Bow Falls Banff / river cascade / wide angle', ['Bow Falls Banff river cascade wide angle', 'Bow Falls'])).toEqual(['Bow Falls Banff', 'Bow Falls'])
    expect(slashHeadFirst('Tai Kwun', ['Tai Kwun'])).toEqual(['Tai Kwun'])
    expect(slashHeadFirst('블루모스크 / 전경', ['Blue Mosque'])).toEqual(['Blue Mosque'])
  })
})

describe('등록대기 힐 배선', () => {
  it('runPhotoHealForProduct 는 자동 채움과 같이 가진 사진 조회(lookupOwned)와 상품 나라(countryKey)를 넘긴다', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'lib/photo-gate-runner.ts'), 'utf8')
    const fn = src.slice(src.indexOf('export async function runPhotoHealForProduct'), src.indexOf('export type PublicWrongPhotoReplaceResult'))
    expect(fn).toContain('countryKey: p.countryKey ?? null')
    expect(fn).toContain('lookupOwned: createOwnedPhotoLookup({ prisma, probe, excludeProductId: p.id })')
    expect(fn).toContain('countryKey: true')
  })
  it('힐 일차·대표 교체와 자동 채움 일차는 게이트 시험 판정(gateTrial)을 넘긴다', () => {
    const heal = fs.readFileSync(path.join(process.cwd(), 'lib/photo-heal.ts'), 'utf8')
    expect(heal).toContain('gateTrial: (ph) => dayPhotoGateTrial(')
    expect(heal).toContain('gateTrial: (ph) => coverPhotoGateTrial(')
    const route = fs.readFileSync(path.join(process.cwd(), 'app/api/travel/process-images/route.ts'), 'utf8')
    expect(route).toContain('dayPhotoGateTrial({ productId: String(product.id)')
    expect(route).toContain('title: res.photo.title,')
  })
})

/** Commons 후보(라이선스 메타 CC0 확인분, 마지막 단계 표시) */
function wikiCand(id: string, width: number, flag = true, lic = 'CC0'): AutofillCandidate {
  return {
    id: `wm-${id}`,
    source: 'CC0',
    url: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Blue_Mosque_Istanbul_${id}.jpg/2048px-Blue_Mosque_Istanbul_${id}.jpg`,
    width,
    height: Math.round(width * 0.66),
    photographer: 'Commons user',
    originalLink: `https://commons.wikimedia.org/wiki/File:Blue_Mosque_Istanbul_${id}.jpg`,
    altText: 'Blue Mosque Istanbul exterior',
    title: `Blue Mosque Istanbul ${id}`,
    description: lic,
    ...(flag ? { wikimediaPdLastResort: true } : {}),
  }
}

describe('④ 마지막 단계 Wikimedia(CC0·PD) — 사장님 2026-12-06 13:41 순서 확정(구글 스토리지 없음)', () => {
  it('가진 사진·Pixabay·Openverse 가 없으면 고해상도 CC0 Commons 사진으로 교체되고 게이트를 통과한다', async () => {
    const schedule = JSON.stringify([day1(WRONG)])
    const calls: string[] = []
    const { res, schedule: after } = await heal(
      schedule,
      deps([], {
        searchCc0: async () => (calls.push('openverse'), []),
        searchWikimediaPd: async () => (calls.push('wikimedia'), [wikiCand('lo', 1280), wikiCand('hi', 2048)]),
      }),
    )
    expect(calls[0]).toBe('openverse')
    expect(calls).toContain('wikimedia')
    expect(res.replaced.map((r) => r.day)).toEqual([1])
    const src = JSON.parse(after)[0].imageSource
    expect(src.externalId).toBe('wm-hi') // 1280 폭은 고해상도 기준 미달로 제외
    expect(src.via).toBe('wikimedia')
    expect(src.license).toBe('CC0')
    expect(gate(after)).toEqual([])
  })

  it('위성·옛 사진(19xx 이전)·지도 같은 현장 사진 아닌 Commons 파일은 마지막 단계에서도 버린다', () => {
    expect(isWikimediaNonPhoto({ url: '', originalLink: 'https://commons.wikimedia.org/wiki/File:Matsuyama_Castle_1906.jpg', title: 'Matsuyama Castle 1906' })).toBe(true)
    expect(isWikimediaNonPhoto({ url: '', originalLink: 'https://commons.wikimedia.org/wiki/File:Cam_Ranh_Bay_satellite_view.jpg', title: null })).toBe(true)
    expect(isWikimediaNonPhoto({ url: '', originalLink: 'https://commons.wikimedia.org/wiki/File:Griffith_Observatory_with_Downtown_Los_Angeles_-_54084315490.jpg', title: null })).toBe(false)
    expect(isWikimediaNonPhoto({ url: '', originalLink: 'https://commons.wikimedia.org/wiki/File:Banff_townsite_with_Cascade.JPG', title: null })).toBe(false)
  })

  it('앞 단계(Pixabay)에서 찾으면 Wikimedia 는 부르지 않는다', async () => {
    const schedule = JSON.stringify([day1(WRONG)])
    let wiki = 0
    const c = pxCand('5101', 'turkey-landmark-dome-architecture', ['blue mosque', 'istanbul', 'turkey'])
    const { res } = await heal(schedule, deps([c], { searchWikimediaPd: async () => (wiki++, [wikiCand('x', 2048)]) }))
    expect(res.replaced).toHaveLength(1)
    expect(wiki).toBe(0)
  })

  it('예외는 마지막 단계 CC0·PD 만: 표시 없는 Wikimedia 후보·CC BY·기록 없는 기존 Wikimedia 칸은 계속 막힌다', () => {
    expect(isBlockedAutoFillOrigin({ ...wikiCand('a', 2048, false) }).blocked).toBe(true)
    expect(isBlockedAutoFillOrigin({ ...wikiCand('b', 2048, true, 'CC BY-SA 4.0') }).blocked).toBe(true)
    expect(isBlockedAutoFillOrigin({ ...wikiCand('c', 2048, true, 'Public domain') }).blocked).toBe(false)
    const link = 'https://commons.wikimedia.org/wiki/File:Blue_Mosque.jpg'
    expect(photoIsBannedSource({ source: 'CC0', originalLink: link })).toBe(true)
    expect(photoIsBannedSource({ source: 'CC0', originalLink: link, via: 'cc0', license: 'CC0' })).toBe(true)
    expect(photoIsBannedSource({ source: 'CC0', originalLink: link, via: 'wikimedia', license: 'CC BY 4.0' })).toBe(true)
    expect(photoIsBannedSource({ source: 'CC0', originalLink: link, via: 'wikimedia', license: 'CC0' })).toBe(false)
  })

  it('등록대기 힐 배선은 wikimediaLastResort 를 켜고, 공개 상품(registered) 채움은 끈다', () => {
    const runner = fs.readFileSync(path.join(process.cwd(), 'lib/photo-gate-runner.ts'), 'utf8')
    const fn = runner.slice(runner.indexOf('export async function runPhotoHealForProduct'), runner.indexOf('export type PublicWrongPhotoReplaceResult'))
    expect(fn).toContain('wikimediaLastResort: true')
    const route = fs.readFileSync(path.join(process.cwd(), 'app/api/travel/process-images/route.ts'), 'utf8')
    expect(route).toContain("registrationStatus ?? '') !== 'registered'")
  })
})
