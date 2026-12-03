/**
 * 메인 첫 화면 후기 시안 (draft/home-2026-refs-1203).
 * - 기존 어색한 후기는 숨기고, 유지분은 의미만 다듬음.
 * - 신규 후기는 사장님 제공 카카오 캡처(2026-12-03 17:47 덱)의 주제·정서만 바탕으로 새로 씀. 원문을 인용하지 않음.
 * - 실명·전화·얼굴 이미지는 넣지 않음. 작성자는 단체 표기만 사용.
 * - DB·관리자 화면에 쓰지 않음. 캡처 원본은 저장소에 커밋하지 않음.
 */
import type { ReviewCardModel } from '@/lib/reviews-types'

export const HOME_REVIEW_HIDDEN_IDS = [
  '7b40f417-f49d-452f-b98b-4c36e310eda3', // 오사카 졸업 — '핑계', 'ㅋㅋ' 등 공개 톤과 안 맞음
  '57e08b14-0665-4c58-8373-1d1959583b2d', // 발리 — 띄어쓰기·'건졌어요' 등 문장이 어색
  'd829764a-dac8-4048-b0fd-27b1cd7bfc29', // 하코네 — 'ㅋㅋ', 전해 들은 말투가 어색
  'ed76f923-2122-4d73-beb3-45a6b27fab01', // 방콕 — '패드타이 마스터' 과장·표기 오류
  '48b26d3c-61f9-4e2e-b8b0-df9d68459b6f', // 다낭 — '재예약률' 홍보 문장, '짤라 이야기해주시' 문장 깨짐
  'a60d6659-48e3-4539-813a-8d5b896b3b50', // 싱가포르 — 아이 영어 자신감을 단정하는 표현이 과함
] as const

export const HOME_REVIEW_KEEPER_IDS = [
  '420dab4c-b9e7-4f34-b207-9bf59c1dc79f',
  'efe4a24f-f935-41b7-8cae-5f54e11e2af0',
  '6d15de88-25b5-45df-900e-24b5b1b15d60',
  'e6b11df0-d336-49e8-9af8-ada24bb40b74',
  'c153334c-009b-4302-8050-3e08cf7fd02c',
  '2bfbafbc-bfa8-45a3-905f-a4dc5c053c4e',
] as const

/** 라이브 첫 화면 12건 중 유지 6건 — 의미 유지, 새 사실 추가 없음 */
export const HOME_REVIEW_KEEPERS_POLISHED: ReviewCardModel[] = [
  {
    id: '420dab4c-b9e7-4f34-b207-9bf59c1dc79f',
    title: '다음 여행도 벌써 봉투어로 상담했어요',
    excerpt:
      '이번 여행이 좋아서 돌아오자마자 다음 일정을 상담받았습니다. 상담 담당자가 반갑게 맞아 주셨어요.',
    review_type: 'group_friends',
    customer_type: '부부여행',
    destination_country: '일본',
    destination_city: '교토',
    rating_label: '4.9',
    tags: ['부부여행', '재예약'],
    travel_month: '2024-12-01',
    displayed_date: '2024-12-01',
    thumbnail_url: null,
  },
  {
    id: 'efe4a24f-f935-41b7-8cae-5f54e11e2af0',
    title: '어머니께서 여행 후에 표정이 밝아지셨어요',
    excerpt:
      '오래 집에만 계시다가 여행 다녀오신 뒤로 활기가 생기신 것 같습니다. 앞으로도 정기적으로 모시고 싶어요.',
    review_type: 'parents',
    customer_type: '부모님효도',
    destination_country: '베트남',
    destination_city: '다낭',
    rating_label: '5.0',
    tags: ['부모님효도', '활력'],
    travel_month: '2024-11-01',
    displayed_date: '2024-11-01',
    thumbnail_url: null,
  },
  {
    id: '6d15de88-25b5-45df-900e-24b5b1b15d60',
    title: '도쿄를 혼자 다녀왔는데, 함께한 일행이 좋았습니다',
    excerpt:
      '같은 일행이 식사도 같이 하자고 해서 함께 다녔어요. 마지막 날에는 연락처도 주고받았습니다.',
    review_type: 'solo',
    customer_type: '혼자여행',
    destination_country: '일본',
    destination_city: '도쿄',
    rating_label: '4.9',
    tags: ['혼자여행', '사람'],
    travel_month: '2024-12-01',
    displayed_date: '2024-12-01',
    thumbnail_url: null,
  },
  {
    id: 'e6b11df0-d336-49e8-9af8-ada24bb40b74',
    title: '아이가 비행기에서 잘 자서 다행이었어요',
    excerpt:
      '야간 비행을 추천해 주셔서, 이착륙 때를 빼고는 아이가 잘 잤습니다. 도착 후 컨디션이 좋아 바로 일정에 참여할 수 있었어요.',
    review_type: 'family',
    customer_type: '가족여행',
    destination_country: '베트남',
    destination_city: '다낭',
    rating_label: '4.7',
    tags: ['가족여행', '팁'],
    travel_month: '2025-12-01',
    displayed_date: '2025-12-01',
    thumbnail_url: null,
  },
  {
    id: 'c153334c-009b-4302-8050-3e08cf7fd02c',
    title: '5년 만에 친구들과 해외여행을 다녀왔습니다',
    excerpt:
      '각자 바쁘다가 시간을 맞춰 갔고, 그동안 하지 못했던 이야기를 나눌 수 있었어요.',
    review_type: 'group_friends',
    customer_type: '친구여행',
    destination_country: '태국',
    destination_city: '치앙마이',
    rating_label: '4.6',
    tags: ['친구여행', '우정'],
    travel_month: '2026-02-01',
    displayed_date: '2026-02-01',
    thumbnail_url: null,
  },
  {
    id: '2bfbafbc-bfa8-45a3-905f-a4dc5c053c4e',
    title: '여행 다녀온 뒤 기분이 환기되었어요',
    excerpt:
      '같은 출근길인데도 여행 다녀온 뒤로 기분이 다르게 느껴집니다. 가끔 사진을 보며 다음 여행을 계획해요.',
    review_type: 'solo',
    customer_type: '혼자여행',
    destination_country: '대만',
    destination_city: '타이베이',
    rating_label: '4.9',
    tags: ['혼자여행', '일상'],
    travel_month: '2025-01-01',
    displayed_date: '2025-01-01',
    thumbnail_url: null,
  },
]

/**
 * 사장님 17:47 덱 캡처 10장 대응 신규 후기.
 * sourceFile은 보고서·내부 매핑용이며 사이트에 이미지를 올리지 않음.
 */
export const HOME_REVIEW_NEW_FROM_CEO_SHOTS: Array<
  ReviewCardModel & { sourceFile: string; sourceSummary: string }
> = [
  {
    id: 'draft-ceo-2026-s1-1',
    sourceFile: 'slide1-shape3.png',
    sourceSummary: '스페인·포르투갈 상품을 보며 쇼핑 구성과 하나투어 상품 가능 여부를 묻고, 상담 측도 함께 살펴보는 대화',
    title: '여러 상품을 놓고 저희 일정에 맞는 쪽을 골라 주셨어요',
    excerpt:
      '스페인·포르투갈 일정에서 쇼핑이 적은 구성인지도 같이 봐 주셨고, 하나투어 상품이 가능한지도 바로 확인해 주셨어요.',
    review_type: 'group_small',
    customer_type: '스페인·포르투갈 상담 고객',
    destination_country: '스페인·포르투갈',
    destination_city: null,
    rating_label: '4.7',
    tags: ['상품비교', '상담'],
    travel_month: null,
    displayed_date: null,
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s1-2',
    sourceFile: 'slide1-shape4.png',
    sourceSummary: '상품을 비교한 뒤 이 일정이 더 좋고 스케줄도 좋다는 고객 반응',
    title: '비교해 보니 일정 구성이 더 마음에 들었어요',
    excerpt:
      '여러 상품을 본 뒤에 이 일정이 더 낫다고 느꼈어요. 스케줄이 잘 짜여 있어서 고르기가 수월했습니다.',
    review_type: 'group_small',
    customer_type: '스페인·포르투갈 상담 고객',
    destination_country: '스페인·포르투갈',
    destination_city: null,
    rating_label: '4.9',
    tags: ['상품비교', '일정'],
    travel_month: null,
    displayed_date: null,
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s1-3',
    sourceFile: 'slide1-shape5.png',
    sourceSummary: '오사카 숙소 근처 이동 수단·소요 시간·지도를 상담 측이 바로 전달한 안내',
    title: '오사카에서 숙소까지 가는 길을 바로 받을 수 있었어요',
    excerpt:
      '숙소 근처 이동 방법과 지도를 바로 보내 주셨어요. 오사카역에서 전철로 얼마나 걸리는지까지 적혀 있어서 길을 찾기 한결 수월했습니다.',
    review_type: 'solo',
    customer_type: '오사카 여행 고객',
    destination_country: '일본',
    destination_city: '오사카',
    rating_label: '4.8',
    tags: ['동선', '오사카'],
    travel_month: null,
    displayed_date: null,
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s2-1',
    sourceFile: 'slide2-shape4.png',
    sourceSummary: '인제군청 연수단이 도착 소식을 전하고, 상담 측이 급한 일이 있으면 연락하라는 안심 메시지를 주고받은 대화',
    title: '연수 중에도 필요할 때 바로 연락할 수 있어 안심이 됐어요',
    excerpt:
      '도착 소식에도 바로 답을 주셨고, 급한 일이 생기면 연락하라는 말씀이 든든했습니다. 인제군청 연수 내내 혼자 둔다는 느낌이 들지 않았어요.',
    review_type: 'group_corporate',
    customer_type: '인제군청 연수단',
    destination_country: '대만',
    destination_city: null,
    rating_label: '5.0',
    tags: ['국외연수', '인제군청'],
    travel_month: null,
    displayed_date: null,
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s2-2',
    sourceFile: 'slide2-shape5.png',
    sourceSummary: '도착이 임박한 시점에 사무실·회의 장소 연락 방법과 준비가 되어 있다는 확인을 나눈 대화',
    title: '도착할 때 사무실과 회의 장소가 이미 준비되어 있었어요',
    excerpt:
      '도착이 가까워졌을 때 사무실로 어떻게 연락하면 되는지도 안내해 주셨고, 준비는 되어 있을 거라는 확인을 받을 수 있었습니다.',
    review_type: 'group_corporate',
    customer_type: '기관 연수단',
    destination_country: null,
    destination_city: null,
    rating_label: '4.6',
    tags: ['국외연수', '현장준비'],
    travel_month: null,
    displayed_date: null,
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s2-3',
    sourceFile: 'slide2-shape6.png',
    sourceSummary: '수원시의회 출장 중 날씨와 안부를 묻고, 맑은 날씨에 만족한다는 답이 오간 대화',
    title: '출장 중에 날씨와 컨디션까지 여쭤 보셨어요',
    excerpt:
      '수원시의회 출장 중에 날이 좋은지, 기분은 어떤지 먼저 안부를 물어 주셨어요. 하늘이 맑아서 일정 나가기에도 한결 마음이 놓였습니다.',
    review_type: 'group_corporate',
    customer_type: '수원시의회 출장단',
    destination_country: null,
    destination_city: null,
    rating_label: '4.8',
    tags: ['출장', '수원시의회'],
    travel_month: '2026-08-01',
    displayed_date: '2026-08-03',
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s2-4',
    sourceFile: 'slide2-shape7.png',
    sourceSummary: '의회 에티오피아 출장 채팅방에서 함께한 이들이 감사 인사와 현장 사진을 남긴 마무리 대화',
    title: '에티오피아 출장을 함께한 동료들과 고마운 마음을 나눴어요',
    excerpt:
      '의회 에티오피아 출장을 마치고 함께한 분들끼리 감사 인사를 주고받았습니다. 현지 일정까지 애써 주신 덕에 마무리 인사가 자연스럽게 나왔어요.',
    review_type: 'group_corporate',
    customer_type: '의회 에티오피아 출장단',
    destination_country: '에티오피아',
    destination_city: null,
    rating_label: '5.0',
    tags: ['국외연수', '에티오피아'],
    travel_month: null,
    displayed_date: null,
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s3-1',
    sourceFile: 'slide3-shape3.png',
    sourceSummary: '아침마다 조식과 취재가 어땠는지 묻고, 조식·취재처가 만족스러웠다는 답이 이어진 대화',
    title: '아침마다 조식과 취재 일정을 챙겨 주셔서 마음이 놓였어요',
    excerpt:
      '조식과 취재처가 어땠는지 먼저 여쭤 보셨고, 그날 일정은 만족스러웠다고 전할 수 있었습니다. 다음 날 아침 식사까지 세심하게 봐 주시는 느낌이었어요.',
    review_type: 'group_corporate',
    customer_type: '취재팀',
    destination_country: null,
    destination_city: null,
    rating_label: '4.9',
    tags: ['취재', '일정관리'],
    travel_month: '2026-09-01',
    displayed_date: '2026-09-09',
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s3-2',
    sourceFile: 'slide3-shape4.png',
    sourceSummary: '중부일보 취재 중 숙소가 깔끔하다는 평가와, 도쿄 취재 마무리·오사카 남은 일정을 함께 확인한 대화',
    title: '숙소가 깔끔해서 취재 일정에 집중할 수 있었어요',
    excerpt:
      '중부일보 취재 일정 중에 숙소가 깨끗하고 괜찮다는 이야기를 나눌 수 있었습니다. 도쿄 취재가 마무리로 접어들고 오사카 일정만 남았을 때도 진행 상황을 같이 확인해 주셨어요.',
    review_type: 'group_corporate',
    customer_type: '중부일보 취재팀',
    destination_country: '일본',
    destination_city: '도쿄',
    rating_label: '4.7',
    tags: ['취재', '중부일보'],
    travel_month: null,
    displayed_date: null,
    thumbnail_url: null,
  },
  {
    id: 'draft-ceo-2026-s3-3',
    sourceFile: 'slide3-shape5.png',
    sourceSummary: '일본 도쿄 특별취재팀이 닷새 일정에 대한 감사와 안전한 비행을 빌고, 통역이 친절했다고 전한 대화',
    title: '닷새 동안 많이 배우고, 통역도 친절해 안심이었습니다',
    excerpt:
      '일본 도쿄 특별취재 일정 동안 함께해 주셔서 배우는 시간이 많았습니다. 통역이 세심하게 도와주셨고, 귀국 비행 전까지도 마음을 놓게 해 주셨어요.',
    review_type: 'group_corporate',
    customer_type: '일본 도쿄 특별취재팀',
    destination_country: '일본',
    destination_city: '도쿄',
    rating_label: '5.0',
    tags: ['취재', '도쿄'],
    travel_month: null,
    displayed_date: null,
    thumbnail_url: null,
  },
]

export function getHomeFirstPageDraftReviews(): ReviewCardModel[] {
  const news: ReviewCardModel[] = HOME_REVIEW_NEW_FROM_CEO_SHOTS.map(
    ({ sourceFile: _s, sourceSummary: _sum, ...card }) => card,
  )
  return [...news, ...HOME_REVIEW_KEEPERS_POLISHED]
}
