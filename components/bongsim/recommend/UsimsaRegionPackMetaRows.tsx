"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PlanCoverageCountriesPanel } from "@/components/bongsim/recommend/PlanCoverageCountriesPanel";
import { bongsimPath } from "@/lib/bongsim/constants";
import { listCoverageCountries } from "@/lib/bongsim/plan-coverage-display";
import { planNameForRegionPackCode } from "@/lib/bongsim/recommend/region-pack-plan";
import { regionPackIncludedCountriesToggleLabel } from "@/lib/bongsim/recommend/region-pack-mobile-coverage";

type Props = {
  regionCode: string;
};

type MobileToggleProps = {
  regionCode: string;
  open: boolean;
  onToggle: () => void;
};

/** usimsa 다국가 상품 헤더 — 사용기종 · 지원국가 (PC). 모바일은 컴팩트 토글 사용. */
export function UsimsaRegionPackMetaRows({ regionCode }: Props) {
  const [coverageOpen, setCoverageOpen] = useState(false);
  const planName = planNameForRegionPackCode(regionCode);

  return (
    <div className="mt-4 hidden space-y-3 border-t border-[#f0f0f6] pt-4 lg:block">
      <MetaRow
        label="사용기종"
        href={bongsimPath("/devices")}
        linkText="eSIM 사용 가능 기종 보기"
      />
      <div className="flex items-start justify-between gap-3">
        <span className="shrink-0 text-[14px] font-normal tracking-[-0.7px] text-[#767676]">
          지원국가
        </span>
        <button
          type="button"
          onClick={() => setCoverageOpen((v) => !v)}
          className="inline-flex items-center gap-0.5 text-[14px] tracking-[-0.7px] text-[#767676]"
        >
          사용 가능 국가 보기
          <Chevron />
        </button>
      </div>
      {coverageOpen ? (
        <PlanCoverageCountriesPanel
          destinationCode={regionCode}
          planName={planName}
          className="border-[#f0f0f6] bg-[#f9f9f9]"
        />
      ) : null}
    </div>
  );
}

/** 모바일 다국가: 제목 아래 '포함 국가 N개 보기' 한 줄. 펼치면 기종 링크·포함국가 목록. */
export function RegionPackMobileCoverageToggle({ regionCode, open, onToggle }: MobileToggleProps) {
  const planName = planNameForRegionPackCode(regionCode);
  const listedCount = useMemo(
    () => listCoverageCountries({ destinationCode: regionCode, planName }).length,
    [regionCode, planName],
  );
  const label = regionPackIncludedCountriesToggleLabel({ planName, listedCount, open });

  return (
    <button
      type="button"
      data-esim-region-coverage-toggle
      aria-expanded={open}
      onClick={onToggle}
      className="inline-flex max-w-full items-center gap-0.5 text-left text-[13px] font-medium leading-[1.4] tracking-[-0.4px] text-[#767676] lg:hidden"
    >
      {label}
      <MobileChevron open={open} />
    </button>
  );
}

export function RegionPackMobileCoveragePanel({ regionCode, open }: { regionCode: string; open: boolean }) {
  const planName = planNameForRegionPackCode(regionCode);
  if (!open) return null;

  return (
    <div
      data-esim-region-coverage-panel
      className="mt-3 space-y-2 lg:hidden"
    >
      <Link
        href={bongsimPath("/devices")}
        className="inline-flex items-center gap-0.5 text-[13px] tracking-[-0.4px] text-[#767676]"
      >
        eSIM 사용 가능 기종 보기
        <Chevron />
      </Link>
      <PlanCoverageCountriesPanel
        destinationCode={regionCode}
        planName={planName}
        defaultOpen
        className="border-[#f0f0f6] bg-[#f9f9f9]"
      />
    </div>
  );
}

function MetaRow({
  label,
  href,
  linkText,
}: {
  label: string;
  href: string;
  linkText: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 text-[14px] font-normal tracking-[-0.7px] text-[#767676]">
        {label}
      </span>
      <Link
        href={href}
        className="inline-flex items-center gap-0.5 text-[14px] tracking-[-0.7px] text-[#767676]"
      >
        {linkText}
        <Chevron />
      </Link>
    </div>
  );
}

function Chevron() {
  return (
    <svg className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}

function MobileChevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
    </svg>
  );
}
