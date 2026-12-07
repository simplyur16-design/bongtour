/**
 * 상품 상세 속도(사장님 2026-12-08 00:19) — 사진은 화면 크기만 맞추고(원본 불변·q90), 히어로는 지금+다음 1장만, 비슷한 일정 후보는 가벼운 칸만 먼저.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ncloudOptimizedSrcSet, NCLOUD_DETAIL_SRCSET_WIDTHS } from '@/lib/responsive-image-srcset'

const nextConfig = readFileSync('next.config.js', 'utf8')

describe('Ncloud 사진 srcset', () => {
  const u = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/%EC%B2%B4%EC%BD%94_Prague_Charles_Bridge_Dawn_Pexels__mvwqi2cp.webp'
  it('허용 폭만, q=90, 원본 URL 그대로 인코딩', () => {
    const s = ncloudOptimizedSrcSet(u)!
    const parts = s.split(', ')
    expect(parts).toHaveLength(NCLOUD_DETAIL_SRCSET_WIDTHS.length)
    for (const [i, w] of NCLOUD_DETAIL_SRCSET_WIDTHS.entries()) {
      expect(parts[i]).toBe(`/_next/image?url=${encodeURIComponent(u)}&w=${w}&q=90 ${w}w`)
    }
  })
  it('폭은 next.config deviceSizes·imageSizes 안에 있다', () => {
    const nums = (re: RegExp) => (re.exec(nextConfig)?.[1] ?? '').split(',').map((x) => Number(x.trim())).filter(Boolean)
    const allowed = new Set([...nums(/deviceSizes:\s*\[([^\]]+)\]/), ...nums(/imageSizes:\s*\[([^\]]+)\]/)])
    for (const w of NCLOUD_DETAIL_SRCSET_WIDTHS) expect(allowed.has(w)).toBe(true)
    expect(nextConfig).toMatch(/formats:\s*\['image\/avif', 'image\/webp'\]/)
  })
  it('Ncloud 가 아니거나 https 가 아니면 만들지 않는다', () => {
    expect(ncloudOptimizedSrcSet('https://images.pexels.com/photos/1.jpeg?w=1200')).toBeNull()
    expect(ncloudOptimizedSrcSet('/images/x.webp')).toBeNull()
    expect(ncloudOptimizedSrcSet('http://kr.object.ncloudstorage.com/a.webp')).toBeNull()
  })
})

describe('화면 코드', () => {
  it('히어로는 지금 슬라이드와 다음 1장만 붙이고 첫 장만 priority', () => {
    const src = readFileSync('app/components/detail/ProductHeroCarousel.tsx', 'utf8')
    expect(src).toContain('!mounted.has(i) ? null :')
    expect(src).toContain('new Set([0, 1])')
    expect(src).toContain('priority={i === 0}')
    expect(src).toContain('responsiveNcloud')
  })
  it('일차 사진은 srcset·배경색 자리', () => {
    const a = readFileSync('components/itinerary/ScheduleDayItineraryBlocks.tsx', 'utf8')
    expect(a).toContain('responsiveNcloud')
    expect(a).not.toContain('bg-[#F5F2EA] focus')
    expect(readFileSync('components/itinerary/ItineraryView.tsx', 'utf8')).toContain('responsiveNcloud')
  })
  it('비슷한 일정 후보 400개는 가벼운 칸만, 무거운 칸은 고른 상품만', () => {
    const src = readFileSync('lib/similar-itinerary-detail-shelf.ts', 'utf8')
    expect(src).toContain('select: shelfLightSelect')
    expect(src).toContain('where: { id: { in: pickedLight.items.map((x) => x.row.id) } }')
    const light = /const shelfLightSelect = \{([\s\S]*?)\} as const/.exec(src)?.[1] ?? ''
    expect(light).not.toMatch(/rawMeta|departures|prices|includedText/)
  })
})
