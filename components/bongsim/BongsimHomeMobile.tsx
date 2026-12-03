"use client";

import { ESIM_COUNTRY_PICKER_HASH, bongsimPath } from "@/lib/bongsim/constants";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HomeDestinationGrid } from "@/components/bongsim/HomeDestinationGrid";
import { COUNTRY_OPTIONS } from "@/lib/bongsim/country-options";
import { pushRecentCountry } from "@/lib/bongsim/country-history";
import { HOME_POPULAR_CODES } from "@/lib/bongsim/home-data";
import { getCountryById } from "@/lib/bongsim/mock-data";
import { REGION_PACK_OPTIONS } from "@/lib/bongsim/region-packs";
import { USIMSA_MULTI_TAB_ORDER } from "@/lib/bongsim/recommend/region-pack-plan";
import type { CountryOption } from "@/lib/bongsim/types";

/** 첫 화면 인기 국가 칸 수(모바일 3열×3 중 8칸 + 더보기, PC 4열×2) */
const POPULAR_FIRST_SCREEN = 8;

function matchesQuery(
  c: { nameKr: string; code: string; subtitleKr?: string; searchTerms?: string[] },
  q: string,
) {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  if (c.nameKr.toLowerCase().includes(t)) return true;
  if (c.subtitleKr?.toLowerCase().includes(t)) return true;
  if (c.code.toLowerCase().includes(t)) return true;
  return false;
}

/** 다국가 — USIMSA 노출 순 + 국기 카드 SSOT */
function multiTabRegionItems(): CountryOption[] {
  const byCode = new Map(REGION_PACK_OPTIONS.map((c) => [c.code, c]));
  return USIMSA_MULTI_TAB_ORDER.map((code) => byCode.get(code)).filter(Boolean) as CountryOption[];
}

function MoreCountriesButton({ onClick, expanded }: { onClick: () => void; expanded?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      className="flex min-h-11 w-full items-center justify-center rounded-2xl border border-slate-200 bg-white px-2 text-[15px] font-semibold text-[#1F1B2D] transition hover:border-[#D85A30] hover:text-[#D85A30] lg:min-h-[3.5rem] lg:text-[17px]"
    >
      {expanded ? "접기" : "더보기"}
    </button>
  );
}

/**
 * eSIM 랜딩 나라 고르기 — 12/03 시안: 검색 + 인기 국가 큰 버튼 + 더보기(나머지 나라·다국가).
 * 모바일은 히어로 아래 본문, PC는 히어로 오른쪽 패널.
 */
export function BongsimHomeMobile() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [q, setQ] = useState("");
  const [showAllCountries, setShowAllCountries] = useState(false);

  const recordVisit = (code: string) => {
    pushRecentCountry(code);
  };

  const popular = useMemo(() => {
    return HOME_POPULAR_CODES.map((code) => getCountryById(code)).filter(Boolean) as CountryOption[];
  }, []);

  const popularFirst = useMemo(() => popular.slice(0, POPULAR_FIRST_SCREEN), [popular]);

  const extraCountries = useMemo(() => {
    const shown = new Set(popularFirst.map((c) => c.code));
    const rest = [...popular, ...COUNTRY_OPTIONS].filter((c) => !shown.has(c.code));
    const seen = new Set<string>();
    return rest.filter((c) => (seen.has(c.code) ? false : (seen.add(c.code), true)));
  }, [popular, popularFirst]);

  const regionItems = useMemo(() => multiTabRegionItems(), []);

  const searchResults = useMemo(() => {
    if (!q.trim()) return [];
    return [...COUNTRY_OPTIONS.filter((c) => matchesQuery(c, q)), ...regionItems.filter((c) => matchesQuery(c, q))];
  }, [q, regionItems]);

  const onPrimary = () => {
    const first = searchResults[0];
    if (first) {
      recordVisit(first.code);
      router.push(bongsimPath(`/recommend?country=${encodeURIComponent(first.code)}`));
      return;
    }
    setShowAllCountries(true);
    inputRef.current?.focus();
  };

  return (
    <div id={ESIM_COUNTRY_PICKER_HASH} className="w-full scroll-mt-24">
      {/* REGRESSION-FREEZE[bongsim-esim-hero-country-picker-landing]: 히어로→랜딩 피커 — manifest */}
      <section className="lg:rounded-3xl lg:border lg:border-slate-200/80 lg:bg-white lg:p-7 lg:shadow-[0_16px_48px_rgba(31,27,45,0.08)]">
        <h2 className="hidden text-[22px] font-bold leading-[1.4] text-[#1F1B2D] lg:block">어디로 떠나시나요?</h2>

        <label className="relative block lg:mt-4">
          <span className="sr-only">나라 이름 검색</span>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onPrimary();
              }
            }}
            placeholder="어디로 떠나시나요? 나라 이름 입력"
            className="w-full rounded-2xl border-2 border-[#1F1B2D] bg-white px-4 py-2.5 text-[16px] leading-[1.4] text-[#1F1B2D] outline-none transition placeholder:text-slate-400 focus:border-[#D85A30] focus:ring-2 focus:ring-[#D85A30]/20 md:py-3.5 md:text-[17px]"
            autoComplete="off"
            enterKeyHint="search"
          />
        </label>

        {q.trim() ? (
          <div className="mt-5">
            {searchResults.length === 0 ? (
              <p className="py-8 text-center text-[16px] leading-[1.5] text-slate-600">
                검색 결과가 없습니다. 다른 나라 이름으로 찾아 주세요.
              </p>
            ) : (
              <HomeDestinationGrid items={searchResults} onBeforeNavigate={recordVisit} variant="chip" />
            )}
          </div>
        ) : (
          <>
            <h3 className="mt-3 text-[16px] font-bold leading-[1.4] text-[#1F1B2D] lg:hidden lg:mt-6 lg:text-[20px]">인기 국가</h3>
            <div className="mt-3 lg:mt-4">
              <HomeDestinationGrid
                items={popularFirst}
                onBeforeNavigate={recordVisit}
                variant="chip"
                trailing={
                  <MoreCountriesButton
                    expanded={showAllCountries}
                    onClick={() => setShowAllCountries((v) => !v)}
                  />
                }
                trailingClassName="lg:hidden"
              />
            </div>
            {showAllCountries ? (
              <div className="mt-6 space-y-6">
                <div>
                  <h3 className="text-[18px] font-bold leading-[1.4] text-[#1F1B2D]">다른 나라</h3>
                  <div className="mt-3">
                    <HomeDestinationGrid items={extraCountries} onBeforeNavigate={recordVisit} variant="chip" />
                  </div>
                </div>
                {regionItems.length > 0 ? (
                  <div>
                    <h3 className="text-[18px] font-bold leading-[1.4] text-[#1F1B2D]">여러 나라 함께 (다국가)</h3>
                    <div className="mt-3">
                      <HomeDestinationGrid items={regionItems} onBeforeNavigate={recordVisit} variant="chip" />
                    </div>
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => setShowAllCountries(false)}
                  className="hidden min-h-12 w-full rounded-2xl border border-slate-200 bg-white text-[16px] font-semibold text-slate-700 transition hover:bg-slate-50 lg:block"
                >
                  접기
                </button>
              </div>
            ) : null}
          </>
        )}

        <button
          type="button"
          onClick={onPrimary}
          className="mt-5 hidden min-h-[3.5rem] w-full items-center justify-center rounded-full bg-[#D85A30] px-6 text-[17px] font-bold text-white transition hover:bg-[#C04A20] lg:flex"
        >
          {q.trim() && searchResults[0] ? `${searchResults[0].nameKr} 요금 보기` : showAllCountries ? "나라를 눌러 요금 보기" : "나라 고르고 요금 보기"}
        </button>
        {!showAllCountries && !q.trim() ? (
          <button
            type="button"
            onClick={() => setShowAllCountries(true)}
            className="mt-3 hidden w-full text-center text-[16px] font-semibold text-slate-600 underline underline-offset-4 hover:text-[#D85A30] lg:block"
          >
            다른 나라·다국가 보기
          </button>
        ) : null}
      </section>
    </div>
  );
}
