/**
 * 한진 내용 전용 수집 실제 연결 — 브라우저 1개(세션 1)로 상품을 차례로 연다. DB 는 읽기만(상품 존재 SELECT).
 * 동작 간격·시간당 상한은 재수집 실행기와 같은 프로세스 공유 pacer(lib/hanjintour-screen/guard.ts getSharedScreenPacer).
 */
import type { PrismaClient } from '@prisma/client'
import { createHanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import { getSharedScreenPacer } from '@/lib/hanjintour-screen/guard'
import { createHanjintourScreenBlockSink } from '@/lib/hanjintour-screen/raw-store'
import { uploadStorageObjectPrivate } from '@/lib/object-storage'
import { hanjinContentCollectOptions, type HanjinContentOps } from '@/lib/parse2/recollect/run-1206c-hanjin-content'

export function createLiveHanjinContentOps(prisma: PrismaClient): HanjinContentOps & { close(): Promise<void> } {
  const session = createHanjintourScreenSession({
    pacer: getSharedScreenPacer(),
    blockSink: createHanjintourScreenBlockSink((objectKey, body, contentType) => uploadStorageObjectPrivate({ objectKey, body, contentType })),
  })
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
      // 상품 상세 주소로 바로 들어간다(2026-12-07 03:25 content2: 메인 화면 앱이 안 그려져 첫 화면에서 멈춤 → 메인·목록 경유 제거).
      // 이 파일도 collect.ts 도 API 를 직접 부르지 않는다: 주소를 열고 화면 요소를 누를 뿐이고, 응답은 한진 페이지가 스스로 부른 것을 받아 적는다(lib/hanjintour-screen/collect.test.ts '우리가 API 를 따로 부르지 않는다').
      const raw = await session.collect(hanjinContentCollectOptions(target))
      return raw.stop ? { raw, stop: { reason: raw.stop.reason, url: raw.stop.url, blockKeys: raw.stop.artifacts ?? [] } } : { raw }
    },
    async close() {
      await session.close()
    },
  }
}
