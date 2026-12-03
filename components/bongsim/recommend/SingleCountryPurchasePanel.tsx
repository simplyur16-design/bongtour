"use client";

import { useState } from "react";
import SafeImage from "@/app/components/SafeImage";
import { CountryPurchaseNoticeList } from "@/components/bongsim/recommend/CountryPurchaseNotice";
import { DayChipPicker } from "@/components/bongsim/recommend/DayChipPicker";
import { pickDefaultTripDaysForDestination } from "@/lib/bongsim/recommend/default-trip-days";
import { PlanSelectPopup } from "@/components/bongsim/recommend/PlanSelectPopup";
import { TravelerVerificationProductBadge } from "@/components/bongsim/esim/TravelerVerificationProductBadge";
import {
  RegionPackMobileCoveragePanel,
  RegionPackMobileCoverageToggle,
  UsimsaRegionPackMetaRows,
} from "@/components/bongsim/recommend/UsimsaRegionPackMetaRows";
import { EsimFreeDataBenefitLine } from "@/components/bongsim/recommend/EsimFreeDataBenefitLine";
import {
  getKycLabelDistribution,
  shouldShowBadge,
  type KycLabelDistribution,
} from "@/lib/bongsim/esim/kyc-required";
import { isRegionPackCode, planNameForRegionPackCode } from "@/lib/bongsim/recommend/region-pack-plan";
import type { ProductOption } from "@/lib/bongsim/recommend/product-option";
import { RegionPackBadgeIcon } from "@/components/bongsim/recommend/RegionPackBadgeIcon";
import {
  RecommendPlansPlaceholder,
  type RecommendPlansPriceHint,
} from "@/components/bongsim/recommend/RecommendPlansPlaceholder";
import { resolveDestinationFlagImageUrl } from "@/lib/bongsim/recommend/destination-flag-image";
import type { CountryOption } from "@/lib/bongsim/types";

type PlanCtx = { tripDays: number; start: Date; end: Date };

type Props = {
  code: string;
  country: CountryOption | undefined;
  availableDays: number[];
  planCtx: PlanCtx | null;
  done: boolean;
  summaryLine: string;
  selection: { product: ProductOption; quantity: number; kycDistribution?: KycLabelDistribution } | null;
  onApplyTripDays: (days: number) => void;
  onBackFromPlan: () => void;
  onCompletePlan: (
    product: ProductOption,
    quantity: number,
    ctx?: { kycDistribution?: KycLabelDistribution; checkout?: boolean },
  ) => void;
  onChangeDays: () => void;
  priceHint?: RecommendPlansPriceHint | null;
};

function flagUrl(code: string) {
  return resolveDestinationFlagImageUrl(code);
}

/** 단일 국가 — usimsa 앱형: 일수 칩 → 플랜 (달력 없음). */
export function SingleCountryPurchasePanel({
  code,
  country,
  availableDays,
  planCtx,
  done,
  summaryLine,
  selection,
  onApplyTripDays,
  onBackFromPlan,
  onCompletePlan,
  onChangeDays,
  priceHint = null,
}: Props) {
  const isRegion = isRegionPackCode(code);
  const [mobileCoverageOpen, setMobileCoverageOpen] = useState(false);
  const countryName = isRegion
    ? (planNameForRegionPackCode(code) ?? country?.nameKr ?? code.toUpperCase())
    : (country?.nameKr ?? code.toUpperCase());
  const chipValue = planCtx?.tripDays ?? null;
  const recommendedDay = pickDefaultTripDaysForDestination(code, availableDays);

  return (
    <div className="pb-[9.5rem] lg:pb-32">
      <div className="border-b border-[#f0f0f6] px-4 pb-4 pt-2">
        <div className={`flex gap-3 ${isRegion ? "items-center max-lg:items-start" : "items-center"}`}>
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full ring-2 ring-[#f0f0f6]">
            {isRegion ? (
              <RegionPackBadgeIcon code={code} emoji={country?.flag} size={48} />
            ) : (
              <SafeImage
                src={flagUrl(code)}
                alt=""
                width={48}
                height={48}
                quality={90}
                className="h-full w-full object-cover"
                sizes="48px"
              />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h1 className="text-[26px] font-bold leading-[1.35] tracking-[-0.5px] text-[#111]">
                {countryName}
              </h1>
              {isRegion ? (
                <RegionPackMobileCoverageToggle
                  regionCode={code}
                  open={mobileCoverageOpen}
                  onToggle={() => setMobileCoverageOpen((v) => !v)}
                />
              ) : null}
            </div>
          </div>
        </div>
        {isRegion ? (
          <RegionPackMobileCoveragePanel regionCode={code} open={mobileCoverageOpen} />
        ) : null}

        {isRegion ? <UsimsaRegionPackMetaRows regionCode={code} /> : null}

        {/* 국가·권역 공통 — 플랜 팝업이 아닌 여기 1회만 (중국 VPN·개통 안내 중복 방지) */}
        <div className="mt-4">
          <CountryPurchaseNoticeList countryCode={code} compact collapsible />
        </div>

        {!done ? (
          <div className="mt-4">
            <DayChipPicker
              value={chipValue}
              options={availableDays}
              recommendedDay={recommendedDay}
              onChange={onApplyTripDays}
              label="며칠 쓰시나요?"
              concise
            />
          </div>
        ) : null}
      </div>

      {!done && !planCtx ? (
        <RecommendPlansPlaceholder priceHint={priceHint} />
      ) : null}

      {done && selection ? (
        <div className="mx-4 mt-4 rounded-xl border border-[#dbeafe] bg-[#f3f8ff] px-4 py-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-[#121417]" title={summaryLine}>
                {summaryLine}
              </p>
              <EsimFreeDataBenefitLine product={selection.product} variant="summary" />
            </div>
            <TravelerVerificationProductBadge
              state={shouldShowBadge(
                selection.product,
                selection.kycDistribution ?? getKycLabelDistribution([selection.product]),
              )}
              size="sm"
              showHelpIcon
            />
          </div>
          <button
            type="button"
            onClick={onChangeDays}
            className="mt-2 text-[12px] font-semibold text-[#767676] underline decoration-[#ccc]"
          >
            일수·플랜 변경
          </button>
        </div>
      ) : null}

      {planCtx && !done ? (
        <PlanSelectPopup
          inline
          open
          countryName={countryName}
          countryCode={code}
          allSelectedCodes={[code]}
          tripDays={planCtx.tripDays}
          onBack={onBackFromPlan}
          onComplete={onCompletePlan}
          dockCheckout
        />
      ) : null}
    </div>
  );
}
