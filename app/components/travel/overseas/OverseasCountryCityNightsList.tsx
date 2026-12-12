'use client'

import Link from 'next/link'
import type { OverseasCountryBlock, OverseasListCatalogItem } from '@/lib/overseas-country-city-nights-list'
import { formatPublicCardFromPrice } from '@/lib/public-card-from-price'

type Props = {
  blocks: OverseasCountryBlock<OverseasListCatalogItem>[]
}

function CardGrid({ cards, top = 'mt-2' }: { cards: OverseasCountryBlock<OverseasListCatalogItem>['cards']; top?: string }) {
  return (
    <ul className={top + ' grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5'}>
      {cards.map((c) => (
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
              <p className="mt-1.5 text-right text-sm font-black text-slate-900">
                {formatPublicCardFromPrice(c.minPriceKrw)}
              </p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/**
 * 해외여행 목록 — 나라별로 나누고, 나라 아래에 「도시 + N박M일」 카드 (사장님 2026-12-11·12-12).
 * 묶음 카드(같은 나라·도시·박일, 여행사 2곳 이상) → 여행사별 비교 페이지 → 상품 상세. 상품 하나짜리 카드 → 상품 상세.
 */
export default function OverseasCountryCityNightsList({ blocks }: Props) {
  return (
    <div data-overseas-country-city-nights-list>
      {blocks.map((b) => (
        <section key={b.country} className="mt-8 scroll-mt-4 first:mt-4">
          <h2 className="border-b border-slate-200 pb-2 text-lg font-bold tracking-tight text-slate-900">{b.country}</h2>
          {b.regions ? (
            b.regions.map((r) => (
              <div key={r.name} data-overseas-list-region={r.name} className="mt-4 first:mt-3">
                <h3 className="text-sm font-bold text-slate-700">{r.name}</h3>
                {r.cities.map((c) => (
                  <div key={c.name} data-overseas-list-city={c.name} className="mt-2 pl-2">
                    <h4 className="text-xs font-semibold text-slate-500">{c.name}</h4>
                    <CardGrid cards={c.cards} top="mt-1.5" />
                  </div>
                ))}
              </div>
            ))
          ) : (
            <CardGrid cards={b.cards} top="mt-3" />
          )}
        </section>
      ))}
    </div>
  )
}
