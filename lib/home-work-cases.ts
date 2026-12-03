/**
 * 메인 첫 화면 '수행 사례' — 사장님 2026-12-03 17:47 덱 캡처 10건을
 * 후기·인용문이 아니라 봉투어가 진행한 업무 사실로 다시 씀.
 * 실명·기관명·별점·DB를 쓰지 않음. 캡처 원본은 저장소에 올리지 않음.
 * 문장은 캡처에 보이는 업무만 쓰고, 원문에 없는 숫자·지명·일정 정리는 넣지 않음.
 */
export const HOME_WORK_CASE_KINDS = ['공공기관 연수', '언론사 취재', '일정 안내'] as const

export type HomeWorkCaseKind = (typeof HOME_WORK_CASE_KINDS)[number]

export type HomeWorkCase = {
  id: string
  kind: HomeWorkCaseKind
  text: string
}

/** 제목·부제. 일정 안내 3건이 포함되므로 부제에 연수·취재·일정 안내를 함께 적음. */
export const HOME_WORK_CASES_HEADING = '수행 사례' as const
export const HOME_WORK_CASES_SUBTITLE = '봉투어가 맡아 진행한 연수·취재·일정 안내' as const

export const HOME_WORK_CASES: readonly HomeWorkCase[] = [
  {
    id: 'wc-01',
    kind: '일정 안내',
    text: '스페인·포르투갈 일정을 여러 상품과 비교해 구성이 맞는 쪽을 안내하고, 쇼핑 포함 여부도 함께 살폈다.',
  },
  {
    id: 'wc-02',
    kind: '일정 안내',
    text: '여러 상품의 일정과 스케줄을 비교한 뒤, 구성이 맞는 쪽을 안내했다.',
  },
  {
    id: 'wc-03',
    kind: '일정 안내',
    text: '오사카역에서 숙소까지 전철로 26분 걸리는 이동 경로와 지도를 전달했다.',
  },
  {
    id: 'wc-04',
    kind: '공공기관 연수',
    text: '연수 일정을 함께 진행하며, 도착 소식을 확인하고 급한 일이 있으면 바로 연락할 수 있게 안내했다.',
  },
  {
    id: 'wc-05',
    kind: '공공기관 연수',
    text: '도착이 가까워졌을 때 사무실 연락 방법과 회의 장소가 이미 준비되어 있음을 안내했다.',
  },
  {
    id: 'wc-06',
    kind: '공공기관 연수',
    text: '출장 중 현지 날씨와 일행 컨디션을 확인했다.',
  },
  {
    id: 'wc-07',
    kind: '공공기관 연수',
    text: '출장 현장을 동행하고, 일정이 끝나는 단계에서 진행 상황을 살폈다.',
  },
  {
    id: 'wc-08',
    kind: '언론사 취재',
    text: '취재 일정 중 조식과 취재처 일정을 확인했다.',
  },
  {
    id: 'wc-09',
    kind: '언론사 취재',
    text: '취재 일정 중 숙소 상태를 확인하고, 앞선 취재 구간을 마무리한 뒤 남은 일정 구간을 점검했다.',
  },
  {
    id: 'wc-10',
    kind: '언론사 취재',
    text: '닷새 취재 일정을 동행하고 통역을 지원했다.',
  },
] as const
