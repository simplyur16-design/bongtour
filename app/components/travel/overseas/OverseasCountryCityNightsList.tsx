'use client'

import Link from 'next/link'
import type { OverseasCountryBlock, OverseasListCatalogItem } from '@/lib/overseas-country-city-nights-list'
import { formatPublicCardFromPrice } from '@/lib/public-card-from-price'

type Props = {
  blocks: OverseasCountryBlock<OverseasListCatalogItem>[]
}

/**
 * 해외여행 목록 — 나라별로 나누고, 나라 아래에 「도시 + N박M일」 묶음 카드 (사장님 2026-12-12 12:18).
 * 묶음 카드(여행사 2곳 이상) → 여행사별 비교 페이지 → 상품 상세. 상품 하나짜리 카드 → 상품 상세.
 */
export default function OverseasCountryCityNightsList({ blocks }: Props) {
  return (
    <div data-overseas-country-city-nights-list>
      {blocks.map((b) => (
        <section key={b.country} className="mt-8 scroll-mt-4 first:mt-4">
          <h2 className="border-b border-slate-200 pb-2 text-lg font-bold tracking-tight text-slate-900">{b.country}</h2>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {b.cards.map((c) => (
              <li key={c.key} className="min-w-0">
                <Link
                  href={c.href}
                  prefetch={false}
                  className="block overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                    {c.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : null}
                  </div>
                  <div className="p-2.5">
                    <p className="text-sm font-bold text-slate-900">{c.label}</p>
                    {c.title && c.title.replace(/\s+/g, '') !== c.label.replace(/\s+/g, '') ? <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{c.title}</p> : null}
                    {c.note ? <p className="mt-0.5 text-[11px] text-slate-500">{c.note}</p> : null}
                    <p className="mt-1.5 text-right text-sm font-black text-slate-900">
                      {formatPublicCardFromPrice(c.minPriceKrw)}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
