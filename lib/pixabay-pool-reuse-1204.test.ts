import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { findReusablePixabayPoolPhoto } from '@/lib/pixabay-pool-reuse-1204'

const prisma = {} as PrismaClient
const row = {
  filePath: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/a_pixabay__x.webp',
  attractionName: '보라카이 디몰',
  photographer: 'tttboram',
  sourceUrl: 'https://pixabay.com/photos/boracay-beach-2065643/',
  sourcePhotoId: 'pb-2065643',
}

describe('같은 sourcePhotoId 재사용(사장님 18:20)', () => {
  it('풀에 같은 원본이 있으면 그 파일을 돌려준다(다시 내려받지 않음)', async () => {
    const find = vi.fn(async () => row)
    const got = await findReusablePixabayPoolPhoto(prisma, ' pb-2065643 ', find)
    expect(find).toHaveBeenCalledWith(prisma, 'pb-2065643')
    expect(got?.filePath).toBe(row.filePath)
    expect(got?.photographer).toBe('tttboram')
  })

  it('풀에 없으면 null이라 내려받기로 간다', async () => {
    const find = vi.fn(async () => null)
    expect(await findReusablePixabayPoolPhoto(prisma, 'pb-1', find)).toBeNull()
  })

  it('id가 비었거나 파일 경로가 https가 아니면 재사용하지 않는다', async () => {
    const find = vi.fn(async () => ({ ...row, filePath: '/uploads/x.webp' }))
    expect(await findReusablePixabayPoolPhoto(prisma, 'pb-1', find)).toBeNull()
    const never = vi.fn(async () => row)
    expect(await findReusablePixabayPoolPhoto(prisma, '  ', never)).toBeNull()
    expect(await findReusablePixabayPoolPhoto(prisma, null, never)).toBeNull()
    expect(never).not.toHaveBeenCalled()
  })
})
