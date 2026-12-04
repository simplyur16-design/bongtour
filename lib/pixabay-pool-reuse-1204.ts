/**
 * 같은 Pixabay 원본(sourcePhotoId)이 사진 풀에 이미 있으면 다시 내려받지 않고 재사용한다(사장님 18:20).
 * 17:30 회차: 같은 원본을 상품마다 다시 받는 패턴이 이미지 429와 겹쳤다.
 */
import type { PrismaClient } from '@prisma/client'

type FindBySourcePhotoId = (
  prisma: PrismaClient,
  sourcePhotoId: string,
) => Promise<{ filePath: string; attractionName: string; photographer?: string | null; sourceUrl?: string | null; sourcePhotoId?: string | null } | null>

export type ReusablePoolPhoto = {
  filePath: string
  attractionName: string
  photographer: string | null
  sourceUrl: string | null
  sourcePhotoId: string | null
}

/** 풀에 저장된 행이 https 파일을 가리킬 때만 재사용한다. */
export async function findReusablePixabayPoolPhoto(
  prisma: PrismaClient,
  sourcePhotoId: string | null | undefined,
  find?: FindBySourcePhotoId,
): Promise<ReusablePoolPhoto | null> {
  const sid = String(sourcePhotoId ?? '').trim()
  if (!sid) return null
  const lookup = find ?? (await import('@/lib/photo-pool')).findPhotoPoolBySourcePhotoId
  const hit = await lookup(prisma, sid)
  if (!hit?.filePath || !/^https:\/\//i.test(hit.filePath)) return null
  return {
    filePath: hit.filePath,
    attractionName: hit.attractionName,
    photographer: hit.photographer ?? null,
    sourceUrl: hit.sourceUrl ?? null,
    sourcePhotoId: hit.sourcePhotoId ?? sid,
  }
}
