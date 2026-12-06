/**
 * 화면 원문 저장 — NCloud 비공개 `hanjintour/<코드>/<해시16>.json` (승인 경로 규칙, 스키마 변경 없음).
 * 해시는 lib/parse2/recollect/run-1206.ts rawObjectKey 와 같은 방식(sha256 앞 16자).
 */
import { rawObjectKey } from '@/lib/parse2/recollect/run-1206'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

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
