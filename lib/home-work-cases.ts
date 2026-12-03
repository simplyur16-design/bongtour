/**
 * 메인 첫 화면 '수행 사례' — 사장님 2026-12-03 17:47 덱 캡처 10건을
 * 후기·인용문이 아니라 봉투어가 진행한 업무 사실로 다시 씀.
 * 실명·기관명·별점·DB를 쓰지 않음. 캡처 원본은 저장소에 올리지 않음.
 */
export const HOME_WORK_CASE_KINDS = ['공공기관 연수', '언론사 취재', '일정 안내'] as const

export type HomeWorkCaseKind = (typeof HOME_WORK_CASE_KINDS)[number]

export type HomeWorkCase = {
  id: string
  kind: HomeWorkCaseKind
  text: string
}

/** 제목·부제(사장님 19:44). */
export const HOME_WORK_CASES_HEADING = '수행 사례' as const
export const HOME_WORK_CASES_SUBTITLE = '봉투어가 진행한 공공기관 연수·언론사 취재' as const

export const HOME_WORK_CASES: readonly HomeWorkCase[] = [
  {
    id: 'wc-01',
    kind: '일정 안내',
    text: '스페인·포르투갈 일정을 여러 상품과 비교해 구성이 맞는 쪽을 안내하고, 쇼핑 포함 여부도 함께 살펴봤다.',
  },
  {
    id: 'wc-02',
    kind: '일정 안내',
    text: '여러 상품을 비교한 뒤 일정 구성이 맞는 쪽을 안내했다.',
  },
  {
    id: 'wc-03',
    kind: '일정 안내',
    text: '오사카역에서 숙소까지 전철로 26분 걸리는 이동 경로와 지도를 전달했다.',
  },
  {
    id: 'wc-04',
    kind: '공공기관 연수',
    text: '도착 소식을 확인하고, 연수 중 급한 일이 있으면 연락할 수 있게 안내했다.',
  },
  {
    id: 'wc-05',
    kind: '공공기관 연수',
    text: '도착이 가까워졌을 때 사무실 연락 방법과 회의 장소가 준비되어 있음을 안내했다.',
  },
  {
    id: 'wc-06',
    kind: '공공기관 연수',
    text: '출장 중 날씨와 현지 컨디션을 확인하고 일정을 살폈다.',
  },
  {
    id: 'wc-07',
    kind: '공공기관 연수',
    text: '출장 현장 일정을 진행하고, 마무리 단계에서 일정을 함께 정리했다.',
  },
  {
    id: 'wc-08',
    kind: '언론사 취재',
    text: '취재 일정 중 조식과 취재처 일정을 확인하고, 다음 날 일정까지 살폈다.',
  },
  {
    id: 'wc-09',
    kind: '언론사 취재',
    text: '취재 중 숙소 상태를 확인하고, 한 구간을 마무리한 뒤 다음 구간 남은 일정을 점검했다.',
  },
  {
    id: 'wc-10',
    kind: '언론사 취재',
    text: '닷새 일정으로 취재 동행과 통역을 지원하고, 귀국 이동까지 안내했다.',
  },
] as const
