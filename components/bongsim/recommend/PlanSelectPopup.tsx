"use client";

import {
  planGridColsClass,
  planTabsWithSellablePlans,
} from "@/lib/bongsim/catalog/esim-sellable-visibility";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { DayUsageSummary } from "@/components/bongsim/recommend/DayUsageSummary";
import { formatEsimTripDaysPlanPickTitle } from "@/lib/bongsim/recommend/duration-from-days";
// REGRESSION-FREEZE[bongsim-esim-duration-activation-copy]: 플랜 헤더 개통 후 시간 — manifest
import { KycPlanSelectNotice } from "@/components/bongsim/recommend/KycPlanSelectNotice";
import { PlanCoverageCountriesPanel } from "@/components/bongsim/recommend/PlanCoverageCountriesPanel";
import { RecommendModalShell } from "@/components/bongsim/recommend/RecommendModalShell";
import { isRegionPackCode } from "@/lib/bongsim/recommend/region-pack-plan";
import {
  extractDaysFromDaysRaw,
  formatKrw,
  type ProductOption,
} from "@/lib/bongsim/recommend/product-option";
import { parseAllowance } from "@/lib/bongsim/recommend/parse-allowance";
import { EsimFreeDataBenefitLine } from "@/components/bongsim/recommend/EsimFreeDataBenefitLine";
import { EsimVerificationGuideBox } from "@/components/bongsim/esim/EsimVerificationGuideBox";
import {
  getKycLabelDistribution,
  getEffectiveKycLabelState,
  hasBinaryAuthDistribution,
  shouldShowBadge,
  type KycBadgeState,
  type KycLabelDistribution,
} from "@/lib/bongsim/esim/kyc-required";
import { sortPlanGroupsForDisplay } from "@/lib/bongsim/recommend/plan-display-sort";
import { filterPlanGroupsByTripDaysWindow } from "@/lib/bongsim/recommend/plan-display-filter";
import {
  otherPlanTypeCount,
  shouldShowOtherPlanTypesSeeMore,
  visiblePlanTypeTabs,
} from "@/lib/bongsim/recommend/plan-type-see-more";
import {
  fetchPlans,
  readPrefetchedPlans,
} from "@/lib/bongsim/recommend/prefetch-plans";
import {
  classifyPlanSpeedTier,
  PLAN_SPEED_TIER_LABEL,
} from "@/lib/bongsim/recommend/plan-speed-tier";
import { AffiliationMemberPrice } from "@/components/bongsim/AffiliationMemberPrice";
import { useAffiliationVerified } from "@/lib/bongsim/press/use-affiliation-verified";
import { storefrontDisplayUnitKrw } from "@/lib/bongsim/press/affiliation-member-display-price";
import { PRESS_MEMBER_DISCOUNT_RATE_PCT } from "@/lib/bongsim/press/press-member-discount-rate";

type PlanTab = "unlimited" | "daily" | "fixed";

type RecommendedPlan = ProductOption & { rec_source: PlanTab };

type RecommendedByAuth = {
  required: RecommendedPlan | null;
  not_required: RecommendedPlan | null;
};

type AuthFilter = "required" | "not_required";

type PlanGroups = {
  unlimited: ProductOption[];
  daily: ProductOption[];
  fixed: ProductOption[];
};

const TAB_LABELS: Record<PlanTab, string> = {
  unlimited: "무제한",
  daily: "데일리",
  fixed: "종량제",
};

const ALL_PLAN_TABS: PlanTab[] = ["unlimited", "daily", "fixed"];

const PLAN_QUANTITY_MIN = 1;
const PLAN_QUANTITY_MAX = 15;

function filterGroupsByAuth(groups: PlanGroups, auth: AuthFilter): PlanGroups {
  const match = (p: ProductOption) => {
    const state = getEffectiveKycLabelState(p);
    return auth === "required" ? state === "required" : state === "not_required";
  };
  return {
    unlimited: groups.unlimited.filter(match),
    daily: groups.daily.filter(match),
    fixed: groups.fixed.filter(match),
  };
}

function displayRecommended(p: ProductOption): number | null {
  if (typeof p.recommended_price === "number" && Number.isFinite(p.recommended_price)) {
    return p.recommended_price;
  }
  return null;
}

function productBillableDays(p: ProductOption, fallback: number): number {
  return extractDaysFromDaysRaw(p.days_raw) ?? fallback;
}

function allowanceCapacityGbKey(label: string | null | undefined): number {
  const parsed = parseAllowance(label);
  if (parsed.kind === "mb") return parsed.mb / 1024;
  if (parsed.kind === "unlimited") return Number.POSITIVE_INFINITY;
  return -1;
}

function sortDailyGroupDescByCapacity(plans: ProductOption[]): ProductOption[] {
  return [...plans].sort((a, b) => {
    const ka = allowanceCapacityGbKey(a.allowance_label);
    const kb = allowanceCapacityGbKey(b.allowance_label);
    if (ka !== kb) return kb - ka;
    const pa = displayRecommended(a) ?? Number.POSITIVE_INFINITY;
    const pb = displayRecommended(b) ?? Number.POSITIVE_INFINITY;
    return pa - pb;
  });
}

function parseMbpsFromQos(qos_raw: string | null | undefined): string | null {
  const low = (qos_raw || "").trim().toLowerCase();
  if (!low) return null;
  const kb = low.match(/(\d+(?:\.\d+)?)\s*kbps/);
  if (kb) {
    const n = parseFloat(kb[1]!);
    if (Number.isFinite(n)) {
      const m = n / 1000;
      const rounded = m >= 1 ? String(Math.round(m)) : m.toFixed(2).replace(/\.?0+$/, "");
      return `${rounded}Mbps`;
    }
  }
  const mb = low.match(/(\d+(?:\.\d+)?)\s*mbps/);
  if (mb) {
    const n = parseFloat(mb[1]!);
    if (Number.isFinite(n)) {
      const rounded = n >= 1 ? String(Math.round(n)) : n.toFixed(2).replace(/\.?0+$/, "");
      return `${rounded}Mbps`;
    }
  }
  return null;
}

/** mockup card sub line (12px secondary) */
function cardSubLine(product: ProductOption): string {
  const pt = (product.plan_type || "").trim().toLowerCase();
  const allowance = (product.allowance_label || "").trim() || "—";
  if (pt === "unlimited") {
    const mbps = parseMbpsFromQos(product.qos_raw);
    return mbps ? `무제한 · 최대 ${mbps}` : "무제한";
  }
  if (pt === "daily") return `매일 ${allowance}`;
  if (pt === "fixed") return `총 ${allowance}`;
  return allowance;
}

function cardCarrierLabel(product: ProductOption): string {
  const opt = (product.option_label || "").trim();
  if (opt) return opt;
  return (product.network_family || "").trim() || "—";
}

function orderWithRecommendedFirst(
  plans: ProductOption[],
  recommendedId: string | null,
): ProductOption[] {
  if (!recommendedId) return plans;
  const pinned = plans.find((p) => p.option_api_id === recommendedId);
  if (!pinned) return plans;
  return [pinned, ...plans.filter((p) => p.option_api_id !== recommendedId)];
}

function cardsForTab(
  tab: PlanTab,
  groups: PlanGroups,
  activeRecommended: RecommendedPlan | null,
): Array<{ product: ProductOption; isPinned: boolean }> {
  const list = groups[tab] ?? [];
  const recId =
    activeRecommended?.rec_source === tab ? activeRecommended.option_api_id : null;
  return orderWithRecommendedFirst(list, recId).map((product) => ({
    product,
    isPinned: recId === product.option_api_id,
  }));
}

function cardSpeedSubLine(product: ProductOption): string {
  const tier = classifyPlanSpeedTier(product);
  if (tier != null) return PLAN_SPEED_TIER_LABEL[tier];
  return cardSubLine(product);
}

type Props = {
  open: boolean;
  inline?: boolean;
  countryName: string;
  countryCode: string;
  allSelectedCodes: string[];
  tripDays: number;
  onBack: () => void;
  onComplete: (
    product: ProductOption,
    quantity: number,
    ctx?: { kycDistribution: KycLabelDistribution; checkout?: boolean },
  ) => void;
  /**
   * 단일 국가 요금 화면(12/03 시안): 추천 플랜 기본 선택 + 하단 고정 「총 금액 + 결제하기」.
   * 결제하기는 onComplete(…, { checkout: true }) → 상위의 기존 goToCheckout(router.push) 그대로.
   */
  dockCheckout?: boolean;
};

type PlanCardProps = {
  product: ProductOption;
  isRecommended: boolean;
  isSelected: boolean;
  displayMatchedDays: number;
  kycDistribution: KycLabelDistribution;
  layout: "mobile" | "desktop";
  quantity: number;
  affiliationVerified: boolean;
  onQuantityDecrease: (e: MouseEvent) => void;
  onQuantityIncrease: (e: MouseEvent) => void;
  onSelect: () => void;
};

function onPlanCardSelectKeyDown(onSelect: () => void) {
  return (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect();
    }
  };
}

function CardQuantityControls({
  quantity,
  onDecrease,
  onIncrease,
}: {
  quantity: number;
  onDecrease: (e: MouseEvent) => void;
  onIncrease: (e: MouseEvent) => void;
}) {
  return (
    <div className="mt-[8px] flex items-center justify-end gap-[6px]">
      <button
        type="button"
        aria-label="수량 감소"
        onClick={onDecrease}
        disabled={quantity <= PLAN_QUANTITY_MIN}
        className="h-[28px] w-[28px] rounded-md border border-[#E5E5E5] bg-[#FFFFFF] text-[14px] text-[#1F1B2D] disabled:cursor-not-allowed disabled:text-[#9CA3AF]"
      >
        −
      </button>
      <span className="min-w-[20px] text-center text-[14px] font-medium text-[#1F1B2D]">
        {quantity}
      </span>
      <button
        type="button"
        aria-label="수량 증가"
        onClick={onIncrease}
        disabled={quantity >= PLAN_QUANTITY_MAX}
        className="h-[28px] w-[28px] rounded-md border border-[#E5E5E5] bg-[#FFFFFF] text-[14px] text-[#1F1B2D] disabled:cursor-not-allowed disabled:text-[#9CA3AF]"
      >
        +
      </button>
    </div>
  );
}

function AuthChipMobile({ badge }: { badge: KycBadgeState }) {
  if (badge == null) return null;
  if (badge === "not_required") {
    return (
      <span
        className="inline-flex items-center gap-[3px] rounded-md px-[7px] py-0.5 text-[11px]"
        style={{
          background: "#E1F5EE",
          color: "#04342C",
          border: "0.5px solid #5DCAA5",
        }}
      >
        <ShieldCheck className="h-[11px] w-[11px]" aria-hidden />
        인증 필요없음
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-[3px] rounded-md px-[7px] py-0.5 text-[11px]"
      style={{
        background: "#FAEEDA",
        color: "#412402",
        border: "0.5px solid #EF9F27",
      }}
    >
      <ShieldAlert className="h-[11px] w-[11px]" aria-hidden />
      인증 필요
    </span>
  );
}

function PlanInlineConfirmBar({
  totalKrw,
  listTotalKrw,
  affiliationVerified,
  canComplete,
  onConfirm,
  barRef,
}: {
  totalKrw: number | null;
  listTotalKrw: number | null;
  affiliationVerified: boolean;
  canComplete: boolean;
  onConfirm: () => void;
  barRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={barRef}
      className="rounded-2xl border-2 border-teal-300 bg-teal-50/95 p-4 shadow-[0_8px_24px_-8px_rgba(15,118,110,0.35)] ring-1 ring-teal-100"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-slate-700">선택한 플랜</span>
        {totalKrw != null ? (
          <div className="text-right">
            {affiliationVerified && listTotalKrw != null && listTotalKrw > totalKrw ? (
              <>
                <p className="text-[11px] font-semibold text-teal-700">
                  소속 {PRESS_MEMBER_DISCOUNT_RATE_PCT}%
                </p>
                <p className="text-sm text-slate-400 line-through tabular-nums">{formatKrw(listTotalKrw)}</p>
                <p className="text-lg font-bold tabular-nums text-teal-700">{formatKrw(totalKrw)}</p>
              </>
            ) : (
              <span className="text-lg font-bold tabular-nums text-slate-900">{formatKrw(totalKrw)}</span>
            )}
          </div>
        ) : (
          <span className="text-sm text-slate-500">금액 확인 중</span>
        )}
      </div>
      <button
        type="button"
        disabled={!canComplete}
        onClick={onConfirm}
        className={`min-h-[3rem] w-full rounded-xl text-sm font-bold transition lg:text-base ${
          canComplete
            ? "bg-teal-700 text-white shadow-md hover:bg-teal-800"
            : "cursor-not-allowed bg-slate-200 text-slate-400"
        }`}
      >
        선택완료
      </button>
    </div>
  );
}

function AuthChipDesktop({ badge }: { badge: KycBadgeState }) {
  if (badge == null) return null;
  if (badge === "not_required") {
    return (
      <span className="inline-flex items-center gap-[3px] rounded-md border-[0.5px] border-[#5DCAA5] bg-[#E1F5EE] px-[7px] py-0.5 text-[10px] text-[#04342C]">
        <ShieldCheck className="h-[10px] w-[10px]" aria-hidden />
        인증 필요없음
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-[3px] rounded-md border-[0.5px] border-[#BA7517] bg-[#FAEEDA] px-[7px] py-0.5 text-[10px] text-[#412402]">
      <ShieldAlert className="h-[10px] w-[10px]" aria-hidden />
      인증 필요
    </span>
  );
}

function PlanCard({
  product,
  isRecommended,
  isSelected,
  displayMatchedDays,
  kycDistribution,
  layout,
  quantity,
  affiliationVerified,
  onQuantityDecrease,
  onQuantityIncrease,
  onSelect,
}: PlanCardProps) {
  const kycBadge = shouldShowBadge(product, kycDistribution);
  const packageTotal = displayRecommended(product);
  const allowance = (product.allowance_label || "").trim() || "—";
  const country = product.plan_name.trim() || "—";
  const carrier = cardCarrierLabel(product);
  const planType = (product.plan_type || "").trim().toLowerCase();
  const fixedDays = planType === "fixed" ? extractDaysFromDaysRaw(product.days_raw) : null;
  const billableDays = productBillableDays(product, displayMatchedDays);

  const priceBlock =
    packageTotal != null && Number.isFinite(packageTotal) ? (
      <AffiliationMemberPrice
        consumerKrw={packageTotal}
        affiliationVerified={affiliationVerified}
        billableDays={billableDays}
        size="lg"
      />
    ) : null;

  if (layout === "desktop") {
    const borderClass = isSelected
      ? "border-2 border-[#D85A30] bg-[#FFF6F2]"
      : isRecommended
        ? "border-2 border-[#F2B8A2] bg-[#FFFFFF]"
        : "border border-[#E5E5E5] bg-[#FFFFFF]";
    const desktopSubLine =
      planType === "fixed"
        ? fixedDays != null
          ? `${fixedDays}일 이내 사용`
          : "—"
        : cardSpeedSubLine(product);

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={onPlanCardSelectKeyDown(onSelect)}
        className={`flex w-full cursor-pointer flex-col rounded-xl p-[14px_16px] text-left transition hover:opacity-95 ${borderClass}`}
        aria-pressed={isSelected}
      >
        {isRecommended ? (
          <span className="mb-1.5 inline-block self-start rounded-md border-0 bg-[#D85A30] px-2 py-0.5 text-[14px] font-bold text-white">
            추천
          </span>
        ) : null}

        <div className="flex gap-[8px]">
          <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
            <div className="text-[20px] font-bold leading-[1.3] text-[#1F1B2D]">{allowance}</div>
            <div className="text-[16px] font-medium leading-[1.5] text-[#1F1B2D]">{desktopSubLine}</div>
            <div className="truncate text-[14px] leading-[1.5] text-[#6B7280]">{country}</div>
          </div>

          <div className="flex shrink-0 flex-col items-end justify-center gap-[2px]">
            {priceBlock}
            {isSelected ? (
              <CardQuantityControls
                quantity={quantity}
                onDecrease={onQuantityDecrease}
                onIncrease={onQuantityIncrease}
              />
            ) : null}
          </div>
        </div>

        <EsimFreeDataBenefitLine product={product} variant="plan-line" />

        {kycBadge != null ? (
          <div className="mt-[6px]">
            <AuthChipDesktop badge={kycBadge} />
          </div>
        ) : null}
      </div>
    );
  }

  const borderStyle = isSelected
    ? { border: "2px solid #D85A30", background: "#FFF6F2" }
    : isRecommended
      ? { border: "2px solid #F2B8A2" }
      : { border: "1px solid var(--color-border-tertiary, #e2e8f0)" };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={onPlanCardSelectKeyDown(onSelect)}
      className="flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-white px-4 py-4 text-left transition hover:opacity-95"
      style={borderStyle}
      aria-pressed={isSelected}
    >
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-[5px]">
          {isRecommended ? (
            <span
              className="inline-block rounded-md px-2 py-0.5 text-[14px] font-bold"
              style={{ background: "#D85A30", color: "#FFFFFF" }}
            >
              추천
            </span>
          ) : null}
          <AuthChipMobile badge={kycBadge} />
        </div>
        {planType === "fixed" ? (
          <>
            <div className="mb-1 text-[19px] font-bold leading-[1.3] text-slate-900">{allowance}</div>
            {fixedDays != null ? (
              <div className="mb-1 text-[16px] leading-[1.5] text-slate-600">{fixedDays}일 이내 사용</div>
            ) : null}
            <div className="text-[14px] leading-[1.5] text-slate-500">
              {country} · {carrier}
            </div>
          </>
        ) : (
          <>
            <div className="text-[19px] font-bold leading-[1.3] text-slate-900">{allowance}</div>
            <div className="mt-0.5 text-[16px] leading-[1.5] text-slate-600">{cardSubLine(product)}</div>
            <div className="text-[14px] leading-[1.5] text-slate-500">
              {country} · {carrier}
            </div>
          </>
        )}
        <EsimFreeDataBenefitLine product={product} variant="plan-line" />
      </div>
      <div className="shrink-0 text-right">
        {priceBlock}
        {isSelected ? (
          <CardQuantityControls
            quantity={quantity}
            onDecrease={onQuantityDecrease}
            onIncrease={onQuantityIncrease}
          />
        ) : null}
      </div>
    </div>
  );
}

export function PlanSelectPopup({
  open,
  inline = false,
  countryName,
  countryCode,
  allSelectedCodes,
  tripDays,
  onBack,
  onComplete,
  dockCheckout = false,
}: Props) {
  const { affiliationVerified } = useAffiliationVerified();
  const [loading, setLoading] = useState(false);
  const [recommended, setRecommended] = useState<RecommendedPlan | null>(null);
  const [recommendedByAuth, setRecommendedByAuth] = useState<RecommendedByAuth | null>(null);
  const [kycDistribution, setKycDistribution] = useState<KycLabelDistribution>("none");
  const [authFilter, setAuthFilter] = useState<AuthFilter>("not_required");
  const [rawGroups, setRawGroups] = useState<PlanGroups>({ unlimited: [], daily: [], fixed: [] });
  const [activeTab, setActiveTab] = useState<PlanTab>("unlimited");
  const [showOtherPlanTypes, setShowOtherPlanTypes] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  const [matchedDays, setMatchedDays] = useState<number | null>(null);
  const skipClearSelectionRef = useRef(false);
  const inlineConfirmRef = useRef<HTMLDivElement | null>(null);

  const tripDaysFloored = Math.max(1, Math.floor(tripDays));
  const displayMatchedDays = matchedDays ?? tripDaysFloored;
  const showDayMatchNotice =
    activeTab !== "fixed" && matchedDays != null && tripDaysFloored !== matchedDays;

  useEffect(() => {
    if (!open) {
      setRecommended(null);
      setRecommendedByAuth(null);
      setKycDistribution("none");
      setAuthFilter("not_required");
      setRawGroups({ unlimited: [], daily: [], fixed: [] });
      setActiveTab("unlimited");
      setShowOtherPlanTypes(false);
      setSelectedId(null);
      setQuantity(1);
      setErr(null);
      setMatchedDays(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErr(null);
      try {
        const codes =
          allSelectedCodes.length > 0
            ? allSelectedCodes.map((c) => c.toLowerCase())
            : [countryCode.toLowerCase()];
        const prefetched = readPrefetchedPlans(countryCode, tripDaysFloored, codes);
        const json = (prefetched ??
          (await fetchPlans(countryCode, tripDaysFloored, codes))) as {
          recommended?: RecommendedPlan | null;
          recommended_by_auth?: RecommendedByAuth | null;
          kyc_distribution?: KycLabelDistribution;
          groups?: Partial<PlanGroups>;
          matched_days?: number;
          error?: string;
        } | null;
        if (!json || json.error) throw new Error("fetch failed");
        if (cancelled) return;
        const mdRaw = json.matched_days;
        const md =
          typeof mdRaw === "number" && Number.isFinite(mdRaw) && mdRaw >= 1
            ? Math.trunc(mdRaw)
            : tripDaysFloored;
        setMatchedDays(md);
        const dist = json.kyc_distribution ?? "none";
        setKycDistribution(dist);
        const rawDaily = json.groups?.daily ?? [];
        const nextGroups: PlanGroups = {
          unlimited: json.groups?.unlimited ?? [],
          daily:
            allSelectedCodes.length >= 2
              ? sortDailyGroupDescByCapacity(rawDaily)
              : rawDaily,
          fixed: json.groups?.fixed ?? [],
        };
        setRawGroups(nextGroups);
        setRecommendedByAuth(json.recommended_by_auth ?? null);
        const nextRecommended =
          json.recommended && json.recommended.option_api_id ? json.recommended : null;
        setRecommended(nextRecommended);
        const defaultAuth: AuthFilter = "not_required";
        setAuthFilter(defaultAuth);
        const showBinary = hasBinaryAuthDistribution([
          ...nextGroups.unlimited,
          ...nextGroups.daily,
          ...nextGroups.fixed,
        ]);
        const windowed = filterPlanGroupsByTripDaysWindow(nextGroups, tripDaysFloored, undefined, md);
        const visibleGroups = showBinary
          ? filterGroupsByAuth(windowed, defaultAuth)
          : windowed;
        const visibleTabs = ALL_PLAN_TABS.filter((t) => (visibleGroups[t]?.length ?? 0) > 0);
        const unlimitedCount = visibleGroups.unlimited.length;
        setShowOtherPlanTypes(false);
        // REGRESSION-FREEZE[bongsim-recommend-country-unlimited-first]: 무제한 탭 우선 — manifest
        setActiveTab(unlimitedCount > 0 ? "unlimited" : (visibleTabs[0] ?? "unlimited"));
        setSelectedId(null);
      } catch {
        if (!cancelled) {
          setErr("플랜을 불러오지 못했습니다.");
          setRecommended(null);
          setRecommendedByAuth(null);
          setRawGroups({ unlimited: [], daily: [], fixed: [] });
          setMatchedDays(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, countryCode, tripDaysFloored, allSelectedCodes.join(",")]);

  const allCatalogProducts = useMemo(
    () => [...rawGroups.unlimited, ...rawGroups.daily, ...rawGroups.fixed],
    [rawGroups],
  );

  const showAuthToggle = hasBinaryAuthDistribution(allCatalogProducts);

  const windowFilteredGroups = useMemo(
    () => filterPlanGroupsByTripDaysWindow(rawGroups, tripDaysFloored, undefined, matchedDays),
    [rawGroups, tripDaysFloored, matchedDays],
  );

  const groups = useMemo(() => {
    const filtered = !showAuthToggle
      ? windowFilteredGroups
      : filterGroupsByAuth(windowFilteredGroups, authFilter);
    return sortPlanGroupsForDisplay(filtered, tripDaysFloored);
  }, [windowFilteredGroups, authFilter, showAuthToggle, tripDaysFloored]);

  const authCounts = useMemo(() => {
    const countFor = (auth: AuthFilter) => {
      const g = filterGroupsByAuth(windowFilteredGroups, auth);
      return g.unlimited.length + g.daily.length + g.fixed.length;
    };
    return {
      not_required: countFor("not_required"),
      required: countFor("required"),
    };
  }, [windowFilteredGroups]);

  const tabCounts = useMemo(
    () => ({
      unlimited: groups.unlimited.length,
      daily: groups.daily.length,
      fixed: groups.fixed.length,
    }),
    [groups],
  );

  const otherCount = otherPlanTypeCount({ daily: tabCounts.daily, fixed: tabCounts.fixed });
  const shownPlanTabs = useMemo(
    () =>
      visiblePlanTypeTabs({
        expanded: showOtherPlanTypes,
        unlimitedCount: tabCounts.unlimited,
        otherCount,
      }),
    [showOtherPlanTypes, tabCounts.unlimited, otherCount],
  );
  const showOtherPlansSeeMore = shouldShowOtherPlanTypesSeeMore({
    expanded: showOtherPlanTypes,
    unlimitedCount: tabCounts.unlimited,
    otherCount,
  });
  const planTypesCollapsed = shownPlanTabs.length === 1 && shownPlanTabs[0] === "unlimited";

  const activeRecommended = useMemo(() => {
    const pin = showAuthToggle ? recommendedByAuth?.[authFilter] ?? null : recommended;
    if (!pin?.option_api_id) return null;
    const inView = (groups[pin.rec_source as PlanTab] ?? []).some(
      (p) => p.option_api_id === pin.option_api_id,
    );
    return inView ? pin : null;
  }, [showAuthToggle, recommendedByAuth, authFilter, recommended, groups]);

  const tabCards = useMemo(
    () => cardsForTab(activeTab, groups, activeRecommended),
    [groups, activeTab, activeRecommended],
  );

  /** PC 탭·열 — 판매 플랜 0건 유형은 열째로 숨김 (「없음」 표기 금지) */
  const desktopPlanTabs = useMemo(
    () => planTabsWithSellablePlans(shownPlanTabs, tabCounts),
    [shownPlanTabs, tabCounts],
  );

  const gridColumns = useMemo(
    () =>
      desktopPlanTabs.map((tab) => ({
        tab,
        cards: cardsForTab(tab, groups, activeRecommended),
      })),
    [groups, activeRecommended, desktopPlanTabs],
  );

  const allVisibleProducts = useMemo(() => tabCards.map((r) => r.product), [tabCards]);

  const hasAnyPlansAtAll =
    windowFilteredGroups.unlimited.length > 0 ||
    windowFilteredGroups.daily.length > 0 ||
    windowFilteredGroups.fixed.length > 0;

  const hasVisiblePlans =
    groups.unlimited.length > 0 || groups.daily.length > 0 || groups.fixed.length > 0;

  const selectedProduct = useMemo(
    () =>
      selectedId != null
        ? allVisibleProducts.find((p) => p.option_api_id === selectedId) ?? null
        : null,
    [allVisibleProducts, selectedId],
  );

  const unitKrw = useMemo(() => {
    if (!selectedProduct) return null;
    return displayRecommended(selectedProduct);
  }, [selectedProduct]);

  const listTotalKrw = unitKrw != null && Number.isFinite(unitKrw) ? unitKrw * quantity : null;
  const totalKrw =
    listTotalKrw != null
      ? storefrontDisplayUnitKrw(listTotalKrw, affiliationVerified)
      : null;
  const canComplete = Boolean(selectedId && selectedProduct && quantity >= 1);

  const handleComplete = () => {
    if (!selectedProduct || !canComplete) return;
    onComplete(selectedProduct, quantity, { kycDistribution });
  };

  /** 하단 고정 결제하기 — 선택 확정 후 상위에서 기존 체크아웃 이동 */
  const handleDockCheckout = () => {
    if (!selectedProduct || !canComplete) return;
    onComplete(selectedProduct, quantity, { kycDistribution, checkout: true });
  };

  const handleQuantityDecrease = (e: MouseEvent) => {
    e.stopPropagation();
    setQuantity((q) => Math.max(PLAN_QUANTITY_MIN, q - 1));
  };

  const handleQuantityIncrease = (e: MouseEvent) => {
    e.stopPropagation();
    setQuantity((q) => Math.min(PLAN_QUANTITY_MAX, q + 1));
  };

  useEffect(() => {
    setQuantity(1);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const frame = requestAnimationFrame(() => {
      inlineConfirmRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId]);

  useEffect(() => {
    if (skipClearSelectionRef.current) {
      skipClearSelectionRef.current = false;
      return;
    }
    setSelectedId(null);
  }, [activeTab, authFilter]);

  // 하단 고정 결제 바가 푸터·마지막 카드를 가리지 않게 페이지 아래 여백 확보(언마운트 시 원복)
  useEffect(() => {
    if (!dockCheckout || !open) return;
    const prev = document.body.style.paddingBottom;
    document.body.style.paddingBottom = "calc(9rem + env(safe-area-inset-bottom))";
    return () => {
      document.body.style.paddingBottom = prev;
    };
  }, [dockCheckout, open]);

  // 요금 화면: 선택이 비면 현재 목록의 추천(없으면 첫 카드)을 기본 선택
  useEffect(() => {
    if (!dockCheckout || !open || loading || err) return;
    if (selectedId) return;
    if (tabCards.length === 0) return;
    const pinned = tabCards.find((c) => c.isPinned) ?? tabCards[0]!;
    setSelectedId(pinned.product.option_api_id);
  }, [dockCheckout, open, loading, err, selectedId, tabCards]);

  useEffect(() => {
    if (!showAuthToggle || !open || loading) return;
    if (planTypesCollapsed) return;
    const pin = recommendedByAuth?.[authFilter] ?? null;
    const recTab = pin?.rec_source;
    if (recTab && tabCounts[recTab] > 0) {
      setActiveTab(recTab);
    }
  }, [authFilter, showAuthToggle, recommendedByAuth, tabCounts, open, loading, planTypesCollapsed]);

  useEffect(() => {
    if (!open || loading) return;
    if (planTypesCollapsed && tabCounts.unlimited > 0 && activeTab !== "unlimited") {
      setActiveTab("unlimited");
      return;
    }
    if (tabCounts[activeTab] > 0) return;
    const next = shownPlanTabs.find((t) => tabCounts[t] > 0);
    if (next) setActiveTab(next);
  }, [open, loading, tabCounts, activeTab, authFilter, planTypesCollapsed, shownPlanTabs]);

  if (!open) return null;

  const panel = (
    <div className={inline ? "flex flex-col text-slate-900" : "flex max-h-[92vh] flex-col"}>
      <div className={dockCheckout ? "px-5 pt-1 empty:hidden" : "border-b border-slate-100 px-5 pb-4 pt-5"}>
        {dockCheckout ? null : (
          <p className="text-[13px] text-slate-500">
            {countryName} · {tripDaysFloored}일
          </p>
        )}
        {showDayMatchNotice ? (
          <p className="mt-1.5 rounded-lg border border-blue-100 bg-blue-50/90 px-3 py-2 text-xs font-medium leading-snug text-blue-900 lg:text-sm">
            {tripDaysFloored}일 여정에 맞는 {displayMatchedDays}일 플랜입니다
          </p>
        ) : null}
        <h2
          className={
            dockCheckout
              ? "sr-only"
              : "mt-1 text-[1.05rem] font-bold leading-snug text-slate-900 lg:text-xl"
          }
        >
          {formatEsimTripDaysPlanPickTitle(tripDaysFloored)}
        </h2>
        {/* 국가 구매 안내는 국가 패널·다국가 상단에만 — 플랜 선택 영역 중복 금지 */}
        {/* REGRESSION-FREEZE[bongsim-cn-purchase-notices-user-facing]: 플랜 팝업에 구매 안내 카드 금지 — manifest */}
        <KycPlanSelectNotice distribution={kycDistribution} compact />
        {dockCheckout ? null : (
          <DayUsageSummary
            className="mt-3"
            tripDays={tripDaysFloored}
            product={selectedProduct}
            priceKrw={unitKrw}
          />
        )}
        {isRegionPackCode(countryCode) ? (
          <PlanCoverageCountriesPanel destinationCode={countryCode} className="mt-3" />
        ) : null}
        {dockCheckout ? null : (
          <p className="mt-2 text-[11px] leading-relaxed text-[#767676]">
            상품마다 활성화 정책·망(로밍/로컬)이 다릅니다. 선택한 카드의 조건을 확인해 주세요.
          </p>
        )}
      </div>

      {showAuthToggle ? (
        <div className="border-b border-slate-100 px-5 pb-3 pt-3">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="여행자 인증 필터">
            <button
              type="button"
              onClick={() => setAuthFilter("not_required")}
              className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition"
              style={
                authFilter === "not_required"
                  ? {
                      background: "#E1F5EE",
                      color: "#04342C",
                      border: "0.5px solid #0F6E56",
                    }
                  : {
                      background: "var(--color-background-primary, #fff)",
                      color: "var(--color-text-secondary, #64748b)",
                      border: "0.5px solid var(--color-border-tertiary, #e2e8f0)",
                    }
              }
            >
              <ShieldCheck className="h-[18px] w-[18px]" aria-hidden />
              인증 필요없음
              <span className="font-normal opacity-75">({authCounts.not_required})</span>
            </button>
            <button
              type="button"
              onClick={() => setAuthFilter("required")}
              className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition"
              style={
                authFilter === "required"
                  ? {
                      background: "#FAEEDA",
                      color: "#412402",
                      border: "0.5px solid #BA7517",
                    }
                  : {
                      background: "var(--color-background-primary, #fff)",
                      color: "var(--color-text-secondary, #64748b)",
                      border: "0.5px solid var(--color-border-tertiary, #e2e8f0)",
                    }
              }
            >
              <ShieldAlert className="h-[18px] w-[18px]" aria-hidden />
              인증 필요
              <span className="font-normal opacity-75">({authCounts.required})</span>
            </button>
          </div>
          {authFilter === "required" ? <EsimVerificationGuideBox /> : null}
        </div>
      ) : kycDistribution === "required_only" ? (
        <div className="border-b border-slate-100 px-5 pb-3 pt-3">
          <KycPlanSelectNotice distribution={kycDistribution} />
        </div>
      ) : null}

      {hasAnyPlansAtAll && !planTypesCollapsed ? (
        <div className="border-b border-slate-100 px-5 lg:hidden">
          <div className="flex gap-1 py-3" role="tablist" aria-label="플랜 유형">
            {/* REGRESSION-FREEZE[bongsim-esim-hide-unavailable]: 0건 탭은 비활성 표시 없이 숨김 — manifest */}
            {planTabsWithSellablePlans(ALL_PLAN_TABS, tabCounts).map((tab) => {
              const selected = activeTab === tab;
              const count = tabCounts[tab];
              const disabled = count === 0;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-disabled={disabled}
                  disabled={disabled}
                  onClick={() => {
                    if (!disabled) setActiveTab(tab);
                  }}
                  className={`min-h-10 flex-1 rounded-lg px-2 text-sm font-bold transition ${
                    disabled
                      ? "cursor-not-allowed bg-slate-100 !text-slate-400 opacity-60"
                      : selected
                        ? "bg-teal-700 !text-white shadow-sm"
                        : "bg-slate-100 !text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {TAB_LABELS[tab]}
                  <span
                    className={`ml-1 text-xs font-semibold ${
                      disabled
                        ? "!text-slate-400"
                        : selected
                          ? "!text-white/90"
                          : "!text-slate-700"
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div
        className={
          inline && dockCheckout
            ? "px-4 py-4 lg:px-5"
            : inline
              ? "max-h-[min(55vh,520px)] overflow-y-auto px-5 py-4 lg:max-h-[min(70vh,640px)]"
              : "flex-1 overflow-y-auto px-5 py-4"
        }
      >
        {loading && (
          <div className="py-10 text-center text-sm text-slate-600 lg:text-base">불러오는 중…</div>
        )}
        {!loading && err && <p className="text-center text-sm text-red-600 lg:text-base">{err}</p>}
        {!loading && !err && !hasAnyPlansAtAll && (
          <p className="py-8 text-center text-sm text-slate-600 lg:text-base">
            해당 조건의 상품이 없습니다.
          </p>
        )}
        {!loading && !err && hasAnyPlansAtAll && !hasVisiblePlans && (
          <p className="py-8 text-center text-sm text-slate-600 lg:text-base">
            선택한 인증 조건의 플랜이 없습니다.
          </p>
        )}

        {/* 무제한만 먼저(접힘) — PC도 한 열. 더보기 후 모바일 탭·PC 3열 */}
        <div className={planTypesCollapsed ? "space-y-3" : "space-y-3 lg:hidden"}>
          {/* 0건 유형은 탭째 숨김 + 자동 전환 — 빈 유형 안내 문구 없음 (bongsim-esim-hide-unavailable) */}
          {!loading &&
            !err &&
            tabCards.map(({ product, isPinned }) => {
              const isCardSelected = selectedId === product.option_api_id;
              return (
                <Fragment key={`m-${activeTab}-${product.option_api_id}${isPinned ? "-pin" : ""}`}>
                  <PlanCard
                    product={product}
                    isRecommended={isPinned}
                    isSelected={isCardSelected}
                    displayMatchedDays={displayMatchedDays}
                    kycDistribution={kycDistribution}
                    layout="mobile"
                    quantity={quantity}
                    affiliationVerified={affiliationVerified}
                    onQuantityDecrease={handleQuantityDecrease}
                    onQuantityIncrease={handleQuantityIncrease}
                    onSelect={() => setSelectedId(product.option_api_id)}
                  />
                  {isCardSelected && !dockCheckout ? (
                    <PlanInlineConfirmBar
                      barRef={inlineConfirmRef}
                      totalKrw={totalKrw}
                      listTotalKrw={listTotalKrw}
                      affiliationVerified={affiliationVerified}
                      canComplete={canComplete}
                      onConfirm={handleComplete}
                    />
                  ) : null}
                </Fragment>
              );
            })}
          {showOtherPlansSeeMore ? (
            <button
              type="button"
              onClick={() => setShowOtherPlanTypes(true)}
              className="flex w-full flex-col items-center justify-center gap-0.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 py-4 transition hover:border-teal-300 hover:bg-teal-50/40"
            >
              <span className={dockCheckout ? "text-[16px] font-bold text-slate-800" : "text-[14px] font-bold text-slate-700"}>더보기</span>
              <span className={dockCheckout ? "text-[15px] font-medium text-slate-600" : "text-[12px] font-medium text-slate-500"}>종량제·데일리 플랜</span>
            </button>
          ) : null}
        </div>

        {/* PC (lg+): 3-column grid with tab headers + column emphasis */}
        {!loading && !err && hasVisiblePlans && !planTypesCollapsed ? (
          <div className="hidden lg:block">
            <div
              className={`mb-[8px] grid ${planGridColsClass(desktopPlanTabs.length)} gap-[8px]`}
              role="tablist"
              aria-label="플랜 유형"
            >
              {desktopPlanTabs.map((tab) => {
                const selected = activeTab === tab;
                const count = tabCounts[tab];
                const disabled = count === 0;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-disabled={disabled}
                    disabled={disabled}
                    onClick={() => {
                      if (!disabled) setActiveTab(tab);
                    }}
                    className={`min-h-10 rounded-lg px-2 text-[13px] font-medium transition ${
                      disabled
                        ? "cursor-not-allowed border-[0.5px] border-[#E5E5E5] bg-[#F3F4F6] text-[#9CA3AF]"
                        : selected
                          ? "border-2 border-[#0F6E56] bg-[#E1F5EE] text-[#04342C]"
                          : "border-[0.5px] border-[#E5E5E5] bg-[#FFFFFF] text-[#6B7280]"
                    }`}
                  >
                    {TAB_LABELS[tab]}
                    <span className="ml-1 font-normal">({count})</span>
                  </button>
                );
              })}
            </div>
            <div className={`grid ${planGridColsClass(desktopPlanTabs.length)} items-start gap-[8px]`}>
              {gridColumns.map(({ tab, cards }) => {
                const isActiveColumn = activeTab === tab;
                return (
                  <div
                    key={tab}
                    className={`flex flex-col gap-[8px] ${
                      isActiveColumn
                        ? "opacity-100"
                        : "opacity-[0.35] transition-opacity duration-150 hover:opacity-70"
                    }`}
                  >
                    {cards.length === 0 ? null : (
                      cards.map(({ product, isPinned }) => {
                        const isCardSelected = selectedId === product.option_api_id;
                        return (
                          <Fragment key={`d-${tab}-${product.option_api_id}${isPinned ? "-pin" : ""}`}>
                            <PlanCard
                              product={product}
                              isRecommended={isPinned}
                              isSelected={isCardSelected}
                              displayMatchedDays={displayMatchedDays}
                              kycDistribution={kycDistribution}
                              layout="desktop"
                              quantity={quantity}
                              affiliationVerified={affiliationVerified}
                              onQuantityDecrease={handleQuantityDecrease}
                              onQuantityIncrease={handleQuantityIncrease}
                              onSelect={() => {
                                if (isActiveColumn) {
                                  setSelectedId(product.option_api_id);
                                  return;
                                }
                                skipClearSelectionRef.current = true;
                                setActiveTab(tab);
                                setSelectedId(product.option_api_id);
                              }}
                            />
                            {isCardSelected && !dockCheckout ? (
                              <PlanInlineConfirmBar
                                barRef={inlineConfirmRef}
                                totalKrw={totalKrw}
                                listTotalKrw={listTotalKrw}
                                affiliationVerified={affiliationVerified}
                                canComplete={canComplete}
                                onConfirm={handleComplete}
                              />
                            ) : null}
                          </Fragment>
                        );
                      })
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {dockCheckout ? (
        <>
          <p className="px-5 pb-2 text-[15px] leading-[1.5] text-slate-600">
            상품마다 활성화 정책·망(로밍/로컬)이 다릅니다. 선택한 카드의 조건을 확인해 주세요.
          </p>
          <div
            data-esim-pay-dock
            className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-200 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-6px_24px_rgba(15,23,42,0.08)] backdrop-blur"
          >
            <div className="mx-auto w-full max-w-[468px] lg:flex lg:max-w-4xl lg:items-center lg:gap-8">
              <div className="flex items-baseline justify-between gap-3 lg:flex-1 lg:justify-end">
                <span className="text-[16px] font-medium text-slate-600">총 금액</span>
                {totalKrw != null ? (
                  <span className="text-right">
                    {affiliationVerified && listTotalKrw != null && listTotalKrw > totalKrw ? (
                      <span className="mr-2 text-[15px] text-slate-400 line-through tabular-nums">
                        {formatKrw(listTotalKrw)}
                      </span>
                    ) : null}
                    <span className="text-[26px] font-bold tabular-nums tracking-tight text-[#1F1B2D]">
                      {formatKrw(totalKrw)}
                    </span>
                  </span>
                ) : (
                  <span className="text-[16px] font-semibold text-slate-500">
                    {loading ? "불러오는 중…" : "요금제를 골라 주세요"}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={!canComplete}
                onClick={handleDockCheckout}
                className={`mt-2 flex min-h-[3.5rem] w-full items-center justify-center rounded-full text-[18px] font-bold transition lg:mt-0 lg:w-[22rem] ${
                  canComplete
                    ? "bg-[#D85A30] text-white shadow-md hover:bg-[#C04A20]"
                    : "cursor-not-allowed bg-slate-200 text-slate-500"
                }`}
              >
                {canComplete ? "결제하기" : "요금제를 고르면 결제할 수 있어요"}
              </button>
            </div>
          </div>
        </>
      ) : (
      <div className="border-t border-slate-100 px-5 py-4 lg:px-6">
        {canComplete ? (
          <p className="mb-3 text-center text-xs text-slate-500 lg:text-sm">
            선택한 플랜 바로 아래에서 확인할 수 있어요
          </p>
        ) : (
          <div className="mb-3 flex items-center justify-end">
            <div className="flex items-center">
              <span className="mr-[8px] text-[13px] text-[#6B7280]">총 금액</span>
              <span className="text-[13px] text-[#6B7280]">플랜을 선택해주세요</span>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={onBack}
          className="min-h-[3rem] w-full rounded-xl border-2 border-slate-200 bg-white text-sm font-semibold !text-black transition hover:bg-slate-50 lg:text-base"
          style={{ color: "#000" }}
        >
          이전
        </button>
      </div>
      )}
    </div>
  );

  if (inline) {
    return (
      <div className="bt-bongsim-readable w-full overflow-hidden rounded-b-2xl border border-t-0 border-slate-200 bg-white text-slate-900 shadow-sm sm:-mt-px">
        {panel}
      </div>
    );
  }

  return (
    <RecommendModalShell open={open} onClose={onBack} maxWidthClassName="max-w-md lg:max-w-5xl">
      {panel}
    </RecommendModalShell>
  );
}
