/**
 * 참좋은 가격 확인 실제 연결 — verygoodtour.com HTTP(전역 fetch 가 가드로 바뀐 동안). DB 는 읽기만(등록 상태·미래 출발·저장 가격 SELECT).
 */
import type { PrismaClient } from '@prisma/client'
import { uploadStorageObjectPrivate } from '@/lib/object-storage'
import { buildVerygoodProductCalendarSearchUrl } from '@/lib/verygoodtour-calendar-hxr'
import type { VerygoodPriceOps } from '@/lib/parse2/recollect/run-1207-verygoodtour-price'

const HEADERS = { accept: 'text/html,*/*', 'accept-language': 'ko-KR,ko;q=0.9' } as const

async function getText(url: string, referer: string): Promise<string> {
  const res = await fetch(url, { method: 'GET', headers: { ...HEADERS, referer }, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`http_${res.status}`)
  return res.text()
}

const ymdOf = (d: Date) => d.toISOString().slice(0, 10)

/**
 * 가격 확인 대상 출발일의 시작(포함): 한국 시간 '내일' 0시. 출발일은 UTC 자정으로 저장돼 있어 `gte: new Date()` 로는
 * 오늘(한국) 출발이 섞인다 — 2026-12-07 첫 시도가 당일 출발(12/7)을 골랐다. 당일 출발은 대상에서 뺀다.
 */
export function verygoodPriceFirstDepartureUtc(now: Date): Date {
  const kstToday = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10)
  const t = new Date(`${kstToday}T00:00:00.000Z`)
  t.setUTCDate(t.getUTCDate() + 1)
  return t
}

/** 저장 칸 값이 참좋은 전체 상품코드('APP1982-2612037C35')일 때만 그 값을 돌려준다 */
function fullProCodeOf(v: string | null | undefined): string | null {
  const t = (v ?? '').trim()
  return /^[A-Z0-9]+-\d{6}[A-Z0-9]+$/i.test(t) ? t : null
}

export function createLiveVerygoodPriceOps(prisma: PrismaClient, httpCalls: () => number): VerygoodPriceOps {
  return {
    now: () => new Date(),
    async productState(productId) {
      const p = await prisma.product.findUnique({ where: { id: productId }, select: { registrationStatus: true } })
      return p ? (p.registrationStatus ?? 'unknown') : null
    },
    async pickDates(productId) {
      const rows = await prisma.productDeparture.findMany({ where: { productId, departureDate: { gte: verygoodPriceFirstDepartureUtc(new Date()) } }, orderBy: { departureDate: 'asc' }, select: { departureDate: true } })
      const ds = [...new Set(rows.map((r) => ymdOf(r.departureDate)))]
      if (ds.length <= 3) return ds
      return [ds[0]!, ds[Math.floor(ds.length / 2)]!, ds[ds.length - 1]!]
    },
    async storedPrices(productId, dates) {
      const rows = await prisma.productDeparture.findMany({ where: { productId, departureDate: { in: dates.map((d) => new Date(`${d}T00:00:00.000Z`)) } }, select: { departureDate: true, adultPrice: true, childBedPrice: true, infantPrice: true, supplierDepartureCodeCandidate: true, supplierPriceKey: true } })
      return Object.fromEntries(rows.map((r) => [ymdOf(r.departureDate), { adult: r.adultPrice ?? null, child: r.childBedPrice ?? null, infant: r.infantPrice ?? null, ownCode: fullProCodeOf(r.supplierDepartureCodeCandidate) ?? fullProCodeOf(r.supplierPriceKey) }]))
    },
    fetchDetailHtml: (url) => getText(url, 'https://www.verygoodtour.com/'),
    fetchCalendarHtml: ({ masterCode, menuCode, year, month, referer }) => getText(buildVerygoodProductCalendarSearchUrl({ masterCode, menuCode, year, month }), referer),
    async putPrivateJson(objectKey, value) {
      await uploadStorageObjectPrivate({ objectKey, body: Buffer.from(JSON.stringify(value), 'utf8'), contentType: 'application/json; charset=utf-8' })
    },
    httpCalls,
  }
}
