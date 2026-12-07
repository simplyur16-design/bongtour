/**
 * 한진 내용 전용 수집 실제 연결 — 브라우저 1개(세션 1)로 상품을 차례로 연다. DB 는 읽기만(상품 존재·분류 힌트 SELECT).
 * 동작 간격·시간당 상한은 재수집 실행기와 같은 프로세스 공유 pacer(lib/hanjintour-screen/guard.ts getSharedScreenPacer).
 */
import type { PrismaClient } from '@prisma/client'
import { createHanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import { getSharedScreenPacer } from '@/lib/hanjintour-screen/guard'
import { createHanjintourScreenBlockSink } from '@/lib/hanjintour-screen/raw-store'
import { createHanjintourCategoryResolver, hintTokens } from '@/lib/hanjintour-screen/category-resolve'
import { uploadStorageObjectPrivate } from '@/lib/object-storage'
import { hanjinContentCollectOptions, type HanjinContentOps } from '@/lib/parse2/recollect/run-1206c-hanjin-content'

export function createLiveHanjinContentOps(prisma: PrismaClient): HanjinContentOps & { close(): Promise<void> } {
  const session = createHanjintourScreenSession({
    pacer: getSharedScreenPacer(),
    blockSink: createHanjintourScreenBlockSink((objectKey, body, contentType) => uploadStorageObjectPrivate({ objectKey, body, contentType })),
  })
  const categories = createHanjintourCategoryResolver()
  return {
    now: () => new Date(),
    async productState(productId) {
      const p = await prisma.product.findUnique({ where: { id: productId }, select: { registrationStatus: true } })
      return p ? (p.registrationStatus ?? 'unknown') : null
    },
    async putPrivateJson(objectKey, value) {
      await uploadStorageObjectPrivate({
        objectKey,
        body: Buffer.from(JSON.stringify(value), 'utf8'),
        contentType: 'application/json; charset=utf-8',
      })
    },
    async collect(target) {
      // 사람 경로: 메인 메뉴 → 목록(상품 카드 확인) → 상세. dspCtgNo 는 한진 페이지가 목록 화면에서 스스로 받은 목록 응답(goodsList)에 이 상품이 있을 때만 쓴다.
      // 힌트는 DB 값(읽기)으로 목록 칸을 고르는 순서에만 쓴다. 상세로 바로 들어가면(dspCtgNo 없음) 한진 페이지가 isDsp=false 로 메인으로 돌려보낸다(content3 03:55 실측).
      // 이 파일도 collect.ts 도 API 를 직접 부르지 않는다: 주소를 열고 화면 요소를 누를 뿐이고, 응답은 한진 페이지가 스스로 부른 것을 받아 적는다(lib/hanjintour-screen/collect.test.ts '우리가 API 를 따로 부르지 않는다').
      const p = await prisma.product.findUnique({
        where: { id: target.productId },
        select: { title: true, destination: true, primaryDestination: true, country: true, city: true },
      })
      const cat = await categories.resolve(session, target.code, hintTokens([p?.title, p?.destination, p?.primaryDestination, p?.country, p?.city]))
      if (!cat.ok) {
        const stopped = session.stopped()
        if (cat.reason === 'screen_stop' && stopped) return { stop: { reason: stopped.reason, url: stopped.url, blockKeys: stopped.artifacts ?? [] } }
        return { skipReason: `${cat.reason} tried=${cat.tried.join(',') || '-'}` }
      }
      const raw = await session.collect(hanjinContentCollectOptions(target, cat.source.dspCtgNo))
      const withCat = { ...raw, category: cat.source } as typeof raw
      return raw.stop ? { raw: withCat, stop: { reason: raw.stop.reason, url: raw.stop.url, blockKeys: raw.stop.artifacts ?? [] } } : { raw: withCat }
    },
    async close() {
      await session.close()
    },
  }
}
