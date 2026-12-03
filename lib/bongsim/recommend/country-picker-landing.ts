/**
 * eSIM 「찾기」 SSOT = 랜딩 `#esim-countries` (BongsimHomeMobile).
 * 예전 `/recommend` Step1 CountrySelectStep 으로 보내지 않는다.
 * REGRESSION-FREEZE[bongsim-esim-hero-country-picker-landing]: 히어로→랜딩 피커 — manifest
 */

import { bongsimCountryPickerHref, bongsimPath } from "@/lib/bongsim/constants";

export function shouldRedirectRecommendToLandingPicker(opts: {
  fromCheckout: boolean;
  countryCode: string | null;
}): boolean {
  if (opts.fromCheckout) return false;
  if (opts.countryCode) return false;
  return true;
}

/**
 * 실제 리다이렉트 여부. SSR/hydration 때 country 쿼리 스냅샷은 항상 null이라
 * 이 가드 없이 쓰면 `/recommend?country=jp` 직접 접속·새로고침이 랜딩으로 떨어진다.
 * 클라에서 쿼리를 읽은 뒤에만 빈 `/recommend`를 랜딩 피커로 보낸다.
 */
export function shouldRedirectRecommendToLandingPickerNow(opts: {
  clientReady: boolean;
  fromCheckout: boolean;
  countryCode: string | null;
  viewStep: 1 | 2;
}): boolean {
  if (!opts.clientReady) return false;
  if (opts.viewStep === 2) return false;
  return shouldRedirectRecommendToLandingPicker({
    fromCheckout: opts.fromCheckout,
    countryCode: opts.countryCode,
  });
}

/**
 * 「불러오는 중…」 셸을 그릴지.
 * 랜딩에서 ?country=로 들어온 클라 전환은 이미 쿼리를 읽었으므로 즉시 페인트한다.
 * hydration 직후처럼 쿼리가 아직 null일 때만 한 틱 가린다. 모든 진입을 clientReady에 묶으면
 * 일반 진입이 「불러오는 중…」으로 한 번 깜빡인다.
 */
// REGRESSION-FREEZE[bongsim-recommend-no-hard-refresh-spin]: 체크아웃 복귀는 funnelHydrated 전까지 셸 — manifest
export function shouldShowRecommendQueryBootShell(opts: {
  clientReady: boolean;
  countryCode: string | null;
  fromCheckout: boolean;
  funnelHydrated: boolean;
}): boolean {
  if (opts.fromCheckout && !opts.funnelHydrated) return true;
  if (!opts.clientReady && !opts.countryCode && !opts.fromCheckout) return true;
  return false;
}

export function esimCountryPickerBackAction(opts: {
  referrer: string;
  currentOrigin: string;
}): "history-back" | "assign-picker" {
  try {
    const refRaw = opts.referrer.trim();
    if (!refRaw) return "assign-picker";
    const ref = new URL(refRaw);
    if (ref.origin !== opts.currentOrigin) return "assign-picker";
    const refPath = ref.pathname.replace(/\/$/, "") || "/";
    const landPath = bongsimPath().replace(/\/$/, "") || "/";
    if (refPath === landPath) return "history-back";
  } catch {
    /* ignore */
  }
  return "assign-picker";
}

export function navigateToEsimCountryPicker(mode: "assign" | "replace"): void {
  const href = bongsimCountryPickerHref();
  if (mode === "replace") {
    window.location.replace(href);
    return;
  }
  window.location.assign(href);
}