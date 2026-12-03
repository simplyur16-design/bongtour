/**
 * 여행자 인증(CMLink) — 공개 기준은 ICCID가 8985234로 시작하는지(대만·홍콩).
 * 구매 전 상품·국가 단위 필요/불필요 표시는 하지 않는다(사장님 12/3 16:29).
 * 아래 목적지 코드는 카탈로그 칩을 끄기 위한 잔여 가드이며, 마카오를 공식 대상으로 단정하지 않는다.
 *
 * REGRESSION-FREEZE[bongsim-traveler-verification-hk-mo-tw]: manifest
 */
import { getPlanCoveredCountries } from "@/lib/bongsim/plan-coverage-map";

export const TRAVELER_VERIFICATION_DESTINATION_CODES = ["hk", "mo", "tw"] as const;

/** 권역 패키지 — HK/MO 포함 시 플래그 기반 안내 유지 (중국 단독 칩과는 별개) */
export const TRAVELER_VERIFICATION_REGION_PACK_CODES = ["rg-hk-mo", "rg-cn-hk-mo"] as const;

export function isTravelerVerificationDestinationCode(code: string): boolean {
  const c = String(code ?? "")
    .trim()
    .toLowerCase();
  return (TRAVELER_VERIFICATION_DESTINATION_CODES as readonly string[]).includes(c);
}

/** 국가/권역 카탈로그 chip·안내 — 중국(cn) 등 비대상 코드는 항상 none */
export function countryCatalogAllowsTravelerVerificationPolicy(code: string): boolean {
  const c = String(code ?? "")
    .trim()
    .toLowerCase();
  if (isTravelerVerificationDestinationCode(c)) return true;
  return (TRAVELER_VERIFICATION_REGION_PACK_CODES as readonly string[]).includes(c);
}

/** 중국 본토 단독 플랜 — 공급사 flags.kyc=O 여도 여행자 인증 불필요 */
export function isChinaMainlandOnlyPlanExemptFromTravelerVerification(
  planName: string | null | undefined,
): boolean {
  const name = String(planName ?? "").trim();
  if (!name) return false;
  if (name === "중국") return true;
  const covered = getPlanCoveredCountries(name);
  return covered.length === 1 && covered[0] === "cn";
}
