import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/require-admin'

export type PexelsSearchPhoto = {
  id: number
  thumbnail: string
  medium: string
  large: string
  photographer: string
  sourceUrl: string
}

export type PexelsSearchResponse =
  | { ok: true; query: string; photos: PexelsSearchPhoto[] }
  | { ok: false; error: string }

/** 관리자 화면에 보이는 안내(사장님 2026-12-11 15:00 "Pexels는 계속 꺼 두고") */
export const PEXELS_ADMIN_SEARCH_DISABLED_MESSAGE = 'Pexels 검색은 꺼져 있습니다. 사진 풀·직접 올리기를 사용하세요.'

/**
 * GET /api/admin/pexels/search?q=...
 * REGRESSION-FREEZE[pexels-off-1211]: Pexels 영구 끔 — 외부 요청 없이 항상 503 disabled. `pexels` 패키지를 불러오지 않는다 — manifest
 * (REGRESSION-FREEZE[pexels-primary-single-ingest] 의 검색 보관은 호출이 없어져 지웠다. 대표 이미지 PATCH 쪽 규칙은 그대로.)
 * 관리자 화면(등록·등록대기)의 검색 버튼은 이 안내 문구를 보여 준다.
 */
export async function GET() {
  const admin = await requireAdmin()
  if (!admin) {
    console.warn('[api/admin/pexels/search] rejected: not admin')
    return NextResponse.json({ ok: false, error: '인증이 필요합니다.' } satisfies PexelsSearchResponse, { status: 401 })
  }
  return NextResponse.json({ ok: false, error: PEXELS_ADMIN_SEARCH_DISABLED_MESSAGE } satisfies PexelsSearchResponse, { status: 503 })
}
