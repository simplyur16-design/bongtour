import { describe, expect, it } from 'vitest'
import fixture from '@/lib/parse2/hanjintour/__fixtures__/screen-raw-KW41B17-trim.json'
import { stripHanjintourScreenImages, stripImagesFromHtml } from '@/lib/hanjintour-screen/strip-images'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

const base = (over: Partial<HanjintourScreenRaw>): HanjintourScreenRaw => ({ ...(fixture as unknown as HanjintourScreenRaw), ...over })

describe('공급사 사진 주소는 저장하지 않는다', () => {
  it('HTML 의 img·srcset·data-src·배경 이미지를 지우고 글자는 둔다', () => {
    const c = { jsonFields: 0, htmlTags: 0 }
    const out = stripImagesFromHtml('<div style="background:url(https://cdn.x.com/a.jpg)"><img src="https://cdn.x.com/b.png" alt="x"><span data-src="https://cdn.x.com/c.jpg">런던 호텔</span></div>', c)
    expect(out).not.toMatch(/cdn\.x\.com|<img/)
    expect(out).toContain('런던 호텔')
    expect(c.htmlTags).toBeGreaterThanOrEqual(3)
  })
  it('화면 JSON 의 사진 칸(값이 사진 주소)은 빠지고 일정·가격 칸은 그대로', () => {
    const raw = base({
      network: [
        {
          at: 't', method: 'GET', status: 200, path: '/api/v1/dp/display/event-detail', query: null, requestBody: null,
          json: { detail: { gdsNm: '영국', evtImgList: [{ imgUrl: 'https://cdn.x.com/a.jpg', alt: '대표' }], thumbS3Url: 'https://cdn.x.com/t.png', sglrmUseFare: 360000 } },
        },
      ],
    })
    const { raw: out, counts } = stripHanjintourScreenImages(raw)
    const s = JSON.stringify(out)
    expect(s).not.toMatch(/cdn\.x\.com/)
    expect(s).toContain('360000')
    expect(s).toContain('영국')
    expect(counts.jsonFields).toBeGreaterThanOrEqual(2)
    expect(JSON.stringify(raw)).toContain('cdn.x.com') // 원본은 바뀌지 않음
  })
  it('KW41B17 시험 원문에서 사진 주소가 하나도 남지 않는다', () => {
    const { raw } = stripHanjintourScreenImages(base({}))
    const hits = JSON.stringify(raw).match(/https?:\/\/[^"\\\s]+\.(?:jpe?g|png|gif|webp)/giu) ?? []
    expect(hits).toEqual([])
  })
})
