/**
 * 사진 풀: 관리자 업로드 + Pexels/제미나이에서 가져온 사진 저장.
 * process-images 우선순위: PhotoPool → DestinationImageSet → Pexels → 제미나이
 *
 * 저장소: **Supabase Storage** (공개 HTTPS URL을 DB `filePath`에 저장).
 * 로컬 `public/uploads/photos`에는 더 이상 쓰지 않음 — URL이 바뀌며 깜빡이는 문제 방지.
 */

import { promises as fs } from 'fs'
import path from 'path'
import type { Prisma, PrismaClient } from '@prisma/client'
import { fitProductPhotoToMaxBytes } from '@/lib/image-to-webp'
import { AUTOFILL_COVER_MAX_BYTES } from '@/lib/photo-autofill-gate'
import { isUnsplashOrigin } from '@/lib/photo-autofill-blocked-origin'
import {
  COVER_IMAGE_WEBP_MAX_WIDTH,
  COVER_IMAGE_WEBP_QUALITY,
} from '@/lib/cover-image-quality'
import { buildWebpFilename } from '@/lib/webp-filename'
import {
  buildPhotoPoolObjectKey,
  isObjectStorageConfigured,
  removeStorageObject,
  tryParseObjectKeyFromPublicUrl,
  uploadStorageObjectRaw,
} from '@/lib/object-storage'

/** 레거시: 로컬 상대 경로 (마이그레이션·삭제용) */
const LEGACY_WEB_PATH_PREFIX = '/uploads/photos/'

export type PoolPhotoRecord = {
  id: string
  cityName: string
  attractionName: string
  source: string
  filePath: string
  photographer: string | null
  sourceUrl: string | null
  sourcePhotoId: string | null
  sortOrder: number
  createdAt: Date
}

/** Pexels 등 외부 출처 메타 — PhotoPool INSERT/UPDATE 시 함께 저장 */
export type PhotoPoolAttribution = {
  photographer?: string | null
  sourceUrl?: string | null
  sourcePhotoId?: string | null
}

function normalizeAttribution(attribution?: PhotoPoolAttribution) {
  const photographer = attribution?.photographer?.trim() || null
  const sourceUrl = attribution?.sourceUrl?.trim() || null
  const sourcePhotoId = attribution?.sourcePhotoId?.trim() || null
  return { photographer, sourceUrl, sourcePhotoId }
}

/**
 * 도시별 풀 사진 5장 (메인 1 + 일정 4) 반환. sortOrder 순, 없으면 빈 배열.
 */
export async function getPoolPhotosForDestination(
  prisma: { photoPool: { findMany: (args: { where: { cityName: string }; orderBy: { sortOrder: 'asc' }; take: number }) => Promise<PoolPhotoRecord[]> } },
  destination: string
): Promise<PoolPhotoRecord[]> {
  const city = (destination ?? '').trim()
  if (!city) return []
  const list = await prisma.photoPool.findMany({
    where: { cityName: city },
    orderBy: { sortOrder: 'asc' },
    take: 5,
  })
  return list as PoolPhotoRecord[]
}

/**
 * WebP 버퍼를 Supabase Storage에 올리고 PhotoPool 레코드 생성/갱신.
 * 같은 `buildWebpFilename`이면 동일 object key로 덮어쓰기 — 레거시 로컬 행이 있으면 URL로 교체.
 */
export async function savePhotoToPool(
  prisma: PrismaClient,
  buffer: Buffer,
  cityName: string,
  attractionName: string,
  source: string,
  options?: {
    convertToWebpFirst?: boolean
    maxWidth?: number
    quality?: number
    attribution?: PhotoPoolAttribution
    /** 파일명 맨 앞. 생성 이미지는 ai-generated (실사로 보이지 않게). */
    filenamePrefix?: string
    /** 대표 200,000B · 일차 400,000B. 없으면 대표 한도. */
    maxBytes?: number
  }
): Promise<PoolPhotoRecord> {
  // REGRESSION-FREEZE[unsplash-route-removed-1205]: 사장님 2026-12-05 13:25 "아예 가져오는 루트자체를 없애라" — Unsplash 사진은 풀에 저장하지 않는다 — manifest
  if (isUnsplashOrigin(source, options?.attribution?.sourceUrl)) {
    throw new Error('photo_pool_unsplash_blocked')
  }
  if (!isObjectStorageConfigured()) {
    throw new Error(
      'Supabase Storage가 설정되지 않았습니다. SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, 선택 SUPABASE_IMAGE_BUCKET을 .env에 설정하세요.'
    )
  }

  let data = buffer
  if (options?.convertToWebpFirst !== false) {
    // REGRESSION-FREEZE[cover-image-quality]: PhotoPool cover master — manifest
    const fitted = await fitProductPhotoToMaxBytes(buffer, {
      maxBytes: options?.maxBytes ?? AUTOFILL_COVER_MAX_BYTES,
      maxWidth: options?.maxWidth ?? COVER_IMAGE_WEBP_MAX_WIDTH,
      quality: options?.quality ?? COVER_IMAGE_WEBP_QUALITY,
    })
    if (!fitted) {
      throw new Error('사진이 기준 용량 이하로 줄지 않아 저장하지 않습니다.')
    }
    data = fitted.buffer
  }

  const built = buildWebpFilename(cityName, attractionName, source)
  const prefix = String(options?.filenamePrefix ?? '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 40)
  const filename = prefix ? `${prefix}-${built}` : built
  const objectKey = buildPhotoPoolObjectKey(filename)
  const storageLeaf = objectKey.startsWith('photo-pool/') ? objectKey.slice('photo-pool/'.length) : objectKey
  const { publicUrl } = await uploadStorageObjectRaw({
    objectKey,
    body: data,
    contentType: 'image/webp',
  })

  const legacyPath = LEGACY_WEB_PATH_PREFIX + filename
  const city = cityName.trim()
  const attribution = normalizeAttribution(options?.attribution)

  const existing = await prisma.photoPool.findFirst({
    where: {
      cityName: city,
      OR: [
        { filePath: legacyPath },
        { filePath: publicUrl },
        { filePath: { endsWith: filename } },
        { filePath: { endsWith: storageLeaf } },
      ],
    },
  })

  if (existing) {
    const oldPath = existing.filePath
    if (oldPath.startsWith('/uploads/')) {
      try {
        const abs = path.join(process.cwd(), 'public', oldPath.replace(/^\//, ''))
        await fs.unlink(abs)
      } catch {
        /* ignore */
      }
    } else {
      const oldKey = tryParseObjectKeyFromPublicUrl(oldPath)
      if (oldKey && oldKey !== objectKey) {
        try {
          await removeStorageObject(oldKey)
        } catch {
          /* ignore */
        }
      }
    }

    return prisma.photoPool.update({
      where: { id: existing.id },
      data: {
        cityName: city,
        attractionName: attractionName.trim(),
        source: (source || 'Upload').trim(),
        filePath: publicUrl,
        photographer: attribution.photographer,
        sourceUrl: attribution.sourceUrl,
        sourcePhotoId: attribution.sourcePhotoId,
      },
    }) as Promise<PoolPhotoRecord>
  }

  const lastInCity = await prisma.photoPool.findFirst({
    where: { cityName: city },
    orderBy: { sortOrder: 'desc' },
  })
  const nextOrder = (lastInCity?.sortOrder ?? -1) + 1

  return prisma.photoPool.create({
    data: {
      cityName: city,
      attractionName: attractionName.trim(),
      source: (source || 'Upload').trim(),
      filePath: publicUrl,
      photographer: attribution.photographer,
      sourceUrl: attribution.sourceUrl,
      sourcePhotoId: attribution.sourcePhotoId,
      sortOrder: nextOrder,
    },
  }) as Promise<PoolPhotoRecord>
}

/**
 * URL에서 이미지 다운로드 후 풀에 저장 (Pexels/제미나이 결과 보강용)
 */
const IMAGE_INGEST_FETCH_HEADERS: Record<string, string> = {
  Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
  'User-Agent': 'BongTour-ImageIngest/1.0',
}

/**
 * REGRESSION-FREEZE[pexels-primary-single-ingest]: same Pexels photo id → reuse pool row (skip download) — manifest
 */
/**
 * 같은 방문지 이름으로 사진 풀을 찾는다. 도시 이름만으로 찾지 않는다(풀에 도시만 적힌 행이 많다).
 * attractionName·파일명에 장소 이름이 들어 있는 행만 반환한다.
 */
export async function findPhotoPoolByPlaceName(
  prisma: PrismaClient,
  placeName: string,
  take = 8,
): Promise<PoolPhotoRecord[]> {
  const q = placeName.trim()
  if (q.length < 2) return []
  const or: Prisma.PhotoPoolWhereInput[] = [{ attractionName: { contains: q, mode: 'insensitive' } }]
  const compact = q.replace(/\s+/g, '')
  if (compact.length >= 2 && compact !== q) or.push({ attractionName: { contains: compact, mode: 'insensitive' } })
  const slug = q.replace(/[^0-9A-Za-z가-힣]+/g, '')
  if (slug.length >= 3) or.push({ filePath: { contains: slug, mode: 'insensitive' } })
  const list = await prisma.photoPool.findMany({
    where: { OR: or },
    orderBy: { createdAt: 'desc' },
    take,
  })
  return list as PoolPhotoRecord[]
}

export async function findPhotoPoolBySourcePhotoId(
  prisma: PrismaClient,
  sourcePhotoId: string
): Promise<PoolPhotoRecord | null> {
  const sid = sourcePhotoId.trim()
  if (!sid) return null
  const hit = await prisma.photoPool.findFirst({
    where: { sourcePhotoId: sid },
    orderBy: { createdAt: 'desc' },
  })
  return (hit as PoolPhotoRecord | null) ?? null
}

/** 저장된 풀 파일의 Content-Length. 모르면 null. */
async function storedObjectBytes(url: string): Promise<number | null> {
  if (!/^https:\/\//i.test(url)) return null
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) })
    const len = Number(res.headers.get('content-length') ?? '')
    if (res.ok && Number.isFinite(len) && len > 0) return len
    } catch {
    /* 용량을 모르면 있는 파일을 그대로 재사용한다 */
  }
  return null
}

export async function savePhotoFromUrl(
  prisma: Parameters<typeof savePhotoToPool>[0],
  imageUrl: string,
  cityName: string,
  attractionName: string,
  source: string,
  attribution?: PhotoPoolAttribution,
  maxBytes?: number,
): Promise<PoolPhotoRecord | null> {
  // REGRESSION-FREEZE[unsplash-route-removed-1205]: Unsplash 주소·출처는 받지도 저장하지도 않는다(가져오는 경로 없음) — manifest
  if (isUnsplashOrigin(imageUrl, source, attribution?.sourceUrl)) return null
  try {
    const sid = attribution?.sourcePhotoId?.trim()
    if (sid) {
      const existing = await findPhotoPoolBySourcePhotoId(prisma as PrismaClient, sid)
      if (existing?.filePath) {
        const limit = maxBytes ?? AUTOFILL_COVER_MAX_BYTES
        const bytes = await storedObjectBytes(existing.filePath)
        if (!(typeof bytes === 'number' && bytes > limit)) return existing
        const stored = await fetch(existing.filePath, {
          signal: AbortSignal.timeout(20000),
          headers: IMAGE_INGEST_FETCH_HEADERS,
          redirect: 'follow',
          cache: 'no-store',
        })
        if (stored.ok) {
          const same = Buffer.from(await stored.arrayBuffer())
          return await savePhotoToPool(prisma, same, cityName, attractionName, source, {
            convertToWebpFirst: true,
            maxWidth: COVER_IMAGE_WEBP_MAX_WIDTH,
            quality: COVER_IMAGE_WEBP_QUALITY,
            maxBytes: limit,
            attribution,
          })
        }
      }
    }
    const res = await fetch(imageUrl, {
      signal: AbortSignal.timeout(20000),
      headers: IMAGE_INGEST_FETCH_HEADERS,
      redirect: 'follow',
      cache: 'no-store',
    })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return savePhotoToPool(prisma, buf, cityName, attractionName, source, {
      convertToWebpFirst: true,
      maxWidth: COVER_IMAGE_WEBP_MAX_WIDTH,
      quality: COVER_IMAGE_WEBP_QUALITY,
      maxBytes,
      attribution,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.includes('기준 용량')) {
      console.warn('[photo-pool] 사진이 기준 용량 이하로 줄지 않아 저장하지 않습니다.', { imageUrl, message })
    }
    return null
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * 원격 URL → PhotoPool(Supabase) 저장. 일시 네트워크 실패에 대비한 소수 재시도.
 */
export async function savePhotoFromUrlWithRetry(
  prisma: Parameters<typeof savePhotoToPool>[0],
  imageUrl: string,
  cityName: string,
  attractionName: string,
  source: string,
  options?: { retries?: number; baseDelayMs?: number; attribution?: PhotoPoolAttribution; maxBytes?: number }
): Promise<PoolPhotoRecord | null> {
  const retries = Math.max(1, Math.min(6, options?.retries ?? 3))
  const baseDelayMs = options?.baseDelayMs ?? 450
  const attribution = options?.attribution
  for (let attempt = 1; attempt <= retries; attempt++) {
    const got = await savePhotoFromUrl(prisma, imageUrl, cityName, attractionName, source, attribution, options?.maxBytes)
    if (got) return got
    if (attempt < retries) await sleep(baseDelayMs * attempt)
  }
  return null
}
