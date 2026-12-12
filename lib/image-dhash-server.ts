/**
 * 저장 사진 내용 지문(dHash 64비트, 16진 16자리) — 목록 대표사진 중복(주소가 달라도 같은 사진) 판정용 (봉실장 12/12 20:57).
 * 우리 NCloud 저장소(bongtour 버킷) 주소만 읽는다 — 외부·공급사 요청 0. 주소별로 한 번만 계산해 메모리에 둔다.
 * 사진을 새로 가져오거나 바꾸지 않는다(읽기만). 서버(목록 서버·전체 검사 작업)에서만 부른다. #313·#314 같은 내용.
 */
export const DHASH_ALLOWED_PREFIX = 'https://kr.object.ncloudstorage.com/bongtour/'
const cache = new Map<string, string | null>()

/** 한 장 — 9×8 회색으로 줄인 뒤 옆 픽셀 밝기 비교 64비트 */
export async function imageDHash(url: string, timeoutMs = 8000): Promise<string | null> {
  if (!url.startsWith(DHASH_ALLOWED_PREFIX)) return null
  if (cache.has(url)) return cache.get(url) ?? null
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' })
    if (!res.ok) { cache.set(url, null); return null }
    const buf = Buffer.from(await res.arrayBuffer())
    const sharp = (await import('sharp')).default
    const px = await sharp(buf).grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer()
    let hex = ''
    for (let y = 0; y < 8; y++) {
      let nib = 0
      for (let x = 0; x < 8; x++) {
        nib = (nib << 1) | (px[y * 9 + x]! > px[y * 9 + x + 1]! ? 1 : 0)
        if (x === 3 || x === 7) { hex += nib.toString(16); nib = 0 }
      }
    }
    cache.set(url, hex)
    return hex
  } catch {
    return null
  }
}

/** 여러 장 — 동시 3장, 전체 시간 한도(넘으면 남은 것은 지문 없이 → 주소로만 중복 판정) */
export async function imageDHashMany(urls: readonly string[], budgetMs = 25_000): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const todo = [...new Set(urls)].filter((u) => u.startsWith(DHASH_ALLOWED_PREFIX))
  const until = Date.now() + budgetMs
  let i = 0
  async function worker() {
    while (i < todo.length && Date.now() < until) {
      const u = todo[i++]!
      const h = await imageDHash(u)
      if (h) out.set(u, h)
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return out
}
