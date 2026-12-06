/**
 * REGRESSION-FREEZE[photo-job-public-off-1206]: 사장님 12/06 10:42 "공개상품이 등록과정에 왜 확인되어야하는데?", 10:43 "공개상품은 사진도 완료된거잖아"(봉실장 10:44 전달).
 * 사진·등록 작업(register-auto-photo-register-job)에서는 공개 상품 처리를 호출하지 않는다 — site-health 점검, 공개 틀린 칸 교체(이어하기 포함),
 * 공개 빈 칸 채움(pickPublicMissingDayProducts, 공개 resume), 야간 공개 점검. 코드는 지우지 않고 이 작업에서 호출만 끈다(되돌리려면 이 값만 true).
 * 남은 회차 시간은 모두 등록대기 상품의 틀린 칸 교체·사진 채움·힐·검사·판정에 쓴다(50분 cap·게이트 기준 불변).
 * 12/06 09:30 회차는 공개 단계가 시간을 먼저 쓰고 등록 판정이 공개 채움 루프 뒤에 있어 등록대기 판정 0건·등록 0이었다.
 */
export const PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB = false
