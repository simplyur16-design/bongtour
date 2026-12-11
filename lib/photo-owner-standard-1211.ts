/**
 * 2026-12-11 ②③ (사장님 22:48 "게이트 기준 밖 검사 빼 / 후보 기준 밖 검사 빼").
 * 사장님 사진 기준은 다섯 가지뿐이다:
 *  1. 그날 장소와 맞음(도시 일차는 그 도시면 통과)  2. 사진 있음  3. 같은 상품 안 중복 없음
 *  4. 출처 표기가 필요한 사진 아님  5. 누가 봐도 흐리거나 깨지지 않음
 * 해상도(가로 1200px)·픽셀 크기·용량·측정 실패·가로/세로·허용 출처 목록은 기준 밖이라 등록 게이트와 후보 거르기에서 쓰지 않는다.
 * 용량은 저장할 때 대표 200KB·일차 400KB로 줄여 맞출 뿐 거절 사유가 아니다.
 */
import type { ImagePolicyFailCode } from '@/lib/product-image-source-policy'

/** evaluateImageCandidatePolicy 실패 코드 중 사장님 기준 밖인 것(해상도·측정 못 함·허용 출처 목록 밖) */
export const OFF_STANDARD_IMAGE_POLICY_FAILS: ReadonlySet<ImagePolicyFailCode> = new Set<ImagePolicyFailCode>([
  'T1-RES',
  'T1-RES-UNKNOWN',
  'L2-OTHER-SOURCE',
])

/** 사장님 기준 안의 실패 코드만 남긴다(출처 표기 필요 L2-CC-BY 등은 그대로 막음). */
export function ownerStandardImagePolicyFails(fails: readonly ImagePolicyFailCode[]): ImagePolicyFailCode[] {
  return fails.filter((f) => !OFF_STANDARD_IMAGE_POLICY_FAILS.has(f))
}
