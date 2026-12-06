/**
 * 공급사 사진 주소는 가져오지도 저장하지도 않는다(사장님 00:55 「공급사 사진을 가져오면안된다」, 사진은 파서 칸이 아님).
 * 화면 원문(HanjintourScreenRaw)을 NCloud 에 저장하기 직전에 이 함수로 사진 주소를 제거한다 — 화면이 받은 JSON 의 사진 칸(키 이름·값이 사진 주소)과
 * HTML 의 <img>·srcset·data-src·배경 이미지. 글자(pageText)·일정·호텔·가격 칸은 건드리지 않는다. 원본 객체는 바꾸지 않는다.
 */
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

export type StripImageCounts = { jsonFields: number; htmlTags: number }

/** 사진 파일 주소(절대·상대 경로 모두): 공백 없는 값이 사진 확장자로 끝남 */
const IMG_EXT_URL = /^[^\n]{0,300}\.(?:jpe?g|png|gif|webp|avif|bmp|svg|ico)(?:\?\S*)?$/iu
const IMG_KEY = /(?:img|image|thumb|photo|pic|s3url|cdnurl|poster)/iu
const IMG_PATH_VALUE = /^(?:https?:)?\/\/\S+\/(?:img|image|images|upload|uploads|cdn|attach|file)\S*$/iu

function looksLikeImageValue(v: unknown): boolean {
  if (typeof v === 'string') return IMG_EXT_URL.test(v.trim()) || IMG_PATH_VALUE.test(v.trim())
  if (Array.isArray(v)) return v.length > 0 && v.every((x) => looksLikeImageValue(x) || (x && typeof x === 'object'))
  return false
}

function stripJson(v: unknown, c: StripImageCounts): unknown {
  if (Array.isArray(v)) return v.map((x) => stripJson(x, c))
  if (!v || typeof v !== 'object') return v
  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'string' && (IMG_EXT_URL.test(val.trim()) || (IMG_KEY.test(k) && IMG_PATH_VALUE.test(val.trim())))) {
      c.jsonFields += 1
      continue
    }
    if (IMG_KEY.test(k) && Array.isArray(val) && val.length > 0) {
      // 사진 목록 칸(evtImgList·imgList 등): 안의 사진 주소 칸만 지우고 나머지 칸은 둔다
      const cleaned = stripJson(val, c)
      const anyLeft = (cleaned as unknown[]).some((x) => x && typeof x === 'object' && Object.keys(x as object).length > 0)
      if (anyLeft) out[k] = cleaned
      else c.jsonFields += 1
      continue
    }
    if (typeof val === 'string' && IMG_KEY.test(k) && looksLikeImageValue(val)) {
      c.jsonFields += 1
      continue
    }
    out[k] = stripJson(val, c)
  }
  return out
}

export function stripImagesFromHtml(html: string, c: StripImageCounts = { jsonFields: 0, htmlTags: 0 }): string {
  let out = html
  const bump = (re: RegExp, to: string) => {
    out = out.replace(re, () => {
      c.htmlTags += 1
      return to
    })
  }
  bump(/<img\b[^>]*>/giu, '')
  bump(/<meta\b[^>]*(?:og:image|twitter:image|TileImage|\.(?:png|jpe?g|gif|webp|ico|svg))[^>]*>/giu, '')
  bump(/<link\b[^>]*\.(?:png|jpe?g|gif|webp|ico|svg)[^>]*>/giu, '')
  bump(/<source\b[^>]*\bsrcset\s*=\s*(?:"[^"]*"|'[^']*')[^>]*>/giu, '')
  bump(/\s(?:data-src|data-original|data-lazy|srcset)\s*=\s*(?:"[^"]*"|'[^']*')/giu, '')
  bump(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/giu, 'none')
  return out
}

export function stripHanjintourScreenImages(raw: HanjintourScreenRaw): { raw: HanjintourScreenRaw; counts: StripImageCounts } {
  const counts: StripImageCounts = { jsonFields: 0, htmlTags: 0 }
  const h = (s: string | null) => (s == null ? s : stripImagesFromHtml(s, counts))
  const next: HanjintourScreenRaw = {
    ...raw,
    pageHtml: h(raw.pageHtml),
    modalHtml: h(raw.modalHtml),
    network: raw.network.map((n) => ({ ...n, json: stripJson(n.json, counts) })),
    ...(raw.tabs ? { tabs: raw.tabs.map((t) => ({ ...t, html: h(t.html) })) } : {}),
  }
  return { raw: next, counts }
}
