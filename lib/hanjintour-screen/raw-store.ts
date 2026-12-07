/**
 * 화면 원문 저장 — NCloud 비공개 `hanjintour/<코드>/<해시16>.json` (승인 경로 규칙, 스키마 변경 없음).
 * 해시는 lib/parse2/recollect/run-1206.ts rawObjectKey 와 같은 방식(sha256 앞 16자).
 */
import { rawObjectKey } from '@/lib/parse2/recollect/run-1206'
import type { HanjintourScreenBlockCapture, HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

export function hanjintourScreenRawKey(raw: HanjintourScreenRaw): { key: string; body: string } {
  const body = JSON.stringify(raw)
  return { key: rawObjectKey('hanjintour', raw.gdsNo, body), body }
}

export async function saveHanjintourScreenRaw(
  raw: HanjintourScreenRaw,
  put: (objectKey: string, value: unknown) => Promise<unknown>,
): Promise<string> {
  const { key } = hanjintourScreenRawKey(raw)
  await put(key, raw)
  return key
}

/** 막힘 화면 저장 키: hanjintour-screen-block/<코드>/<시각>.html·.png (시각은 UTC ISO, ':'·'.' → '-') */
export function hanjintourScreenBlockKeys(gdsNo: string | null, at: string): { html: string; png: string } {
  const code = (gdsNo ?? 'page').replace(/[^A-Za-z0-9._-]/g, '_')
  const ts = at.replace(/[:.]/g, '-')
  return { html: `hanjintour-screen-block/${code}/${ts}.html`, png: `hanjintour-screen-block/${code}/${ts}.png` }
}

export type BlockObjectPut = (objectKey: string, body: Buffer, contentType: string) => Promise<unknown>

/** 막힘 화면 HTML·스크린샷 + 사유 메타(json)를 비공개로 저장하고 키를 돌려준다 */
export function createHanjintourScreenBlockSink(put: BlockObjectPut) {
  return async (c: HanjintourScreenBlockCapture): Promise<string[]> => {
    const k = hanjintourScreenBlockKeys(c.gdsNo, c.at)
    const keys: string[] = []
    if (c.html != null) {
      await put(k.html, Buffer.from(c.html, 'utf8'), 'text/html; charset=utf-8')
      keys.push(k.html)
    }
    if (c.png) {
      await put(k.png, c.png, 'image/png')
      keys.push(k.png)
    }
    const meta = k.html.replace(/\.html$/, '.json')
    await put(
      meta,
      Buffer.from(JSON.stringify({ gdsNo: c.gdsNo, reason: c.reason, url: c.url, finalUrl: c.finalUrl, at: c.at, saved: keys, ...(c.diag?.length ? { diag: c.diag } : {}), ...(c.network?.length ? { network: c.network } : {}) }), 'utf8'),
      'application/json; charset=utf-8',
    )
    keys.push(meta)
    return keys
  }
}
