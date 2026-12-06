/**
 * REGRESSION-FREEZE[schedule-image-keyword-dual-slot] — 하나투어 등록 경로(live) 골든
 * 옛 lib/hanatour-schedule-image-keyword.ts(삭제)의 단독 함수 테스트 12건(LLM 키워드 수용·2순위 LLM 우선·환각 차단 등)을 옮긴 것이다.
 * 그 기대값은 live 경로에서 한 번도 적용된 적이 없었다(삭제 전 main에서 같은 입력으로 돌린 live 출력 12건이 아래 기대값과 같음 — diff 0).
 * 입력의 title·description·LLM imageKeyword(2)는 그대로 두고, 키워드가 routeText 장소에서만 나오고 입력 LLM 키워드를 읽지 않음을 고정한다.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { applyRegisterScheduleImageKeywordsBySupplier } from '../lib/register-schedule-image-keywords-apply'

type Case = { name: string; dest: string | null; rows: any[]; out: Array<{ day: number; imageKeyword: string | null; imageKeyword2: string | null }> }
const CASES: Case[] = [
 {
  "name": "LLM imageKeyword2=\"Shinhotaka Onsen\" → 2순위 우선 사용",
  "dest": "Japan",
  "rows": [
   {
    "day": 4,
    "title": "야리가다케",
    "description": "야리가다케와 신호다카 온천",
    "routeText": "야리가다케 - 신호다카 - 히라유",
    "imageKeyword": "Yarigatake",
    "imageKeyword2": "Shinhotaka Onsen"
   }
  ],
  "out": [
   {
    "day": 4,
    "imageKeyword": "Mount Yari",
    "imageKeyword2": "Shinhotaka Onsen"
   }
  ]
 },
 {
  "name": "LLM 2순위가 routeText 영문 둘째 세그먼트보다 우선",
  "dest": "Japan",
  "rows": [
   {
    "day": 4,
    "title": "야리가다케",
    "description": "야리가다케와 신호다카 온천",
    "routeText": "Yarigatake - Hirayu Onsen - Shinhotaka",
    "imageKeyword": "Yarigatake",
    "imageKeyword2": "Shinhotaka Onsen"
   }
  ],
  "out": [
   {
    "day": 4,
    "imageKeyword": "Yarigatake",
    "imageKeyword2": "Hirayu Onsen"
   }
  ]
 },
 {
  "name": "routeText 한글 둘째 세그먼트 — POI 매핑으로 2순위 추론",
  "dest": "Japan",
  "rows": [
   {
    "day": 4,
    "title": "야리가다케",
    "description": "야리가다케 등산 후 신호다카 온천",
    "routeText": "야리가다케 - 신호다카 - 히라유",
    "imageKeyword": "Yarigatake",
    "imageKeyword2": null
   }
  ],
  "out": [
   {
    "day": 4,
    "imageKeyword": "Mount Yari",
    "imageKeyword2": "Shinhotaka Onsen"
   }
  ]
 },
 {
  "name": "규슈 LLM Fukuoka — 그대로 통과",
  "dest": "Japan",
  "rows": [
   {
    "day": 2,
    "title": "후쿠오카",
    "description": "후쿠오카 시내와 근교 관광",
    "routeText": "후쿠오카 - 유후인",
    "imageKeyword": "Fukuoka",
    "imageKeyword2": "Yufuin"
   }
  ],
  "out": [
   {
    "day": 2,
    "imageKeyword": "Yufuin Onsen",
    "imageKeyword2": "Fukuoka"
   }
  ]
 },
 {
  "name": "나고야 LLM Nagoya — 그대로 통과",
  "dest": "Japan",
  "rows": [
   {
    "day": 2,
    "title": "나고야",
    "description": "나고야 시내 관광 후 다카야마 이동",
    "routeText": "나고야 - 다카야마",
    "imageKeyword": "Nagoya",
    "imageKeyword2": null
   }
  ],
  "out": [
   {
    "day": 2,
    "imageKeyword": "Takayama",
    "imageKeyword2": "Nagoya Castle"
   }
  ]
 },
 {
  "name": "스페인 순례 — LLM Camino de Santiago 유지",
  "dest": "스페인",
  "rows": [
   {
    "day": 3,
    "title": "산티아고 순례",
    "description": "카미노 데 산티아고 트레킹",
    "routeText": "산티아고 - 레온",
    "imageKeyword": "Camino de Santiago",
    "imageKeyword2": "Leon Cathedral"
   }
  ],
  "out": [
   {
    "day": 3,
    "imageKeyword": "Santiago Chile Cerro San Cristobal",
    "imageKeyword2": "Plaza de Armas Santiago Chile"
   }
  ]
 },
 {
  "name": "관광 일차 — LLM 없고 한글 routeText만 있어도 영문 추론(산티아고)",
  "dest": "스페인",
  "rows": [
   {
    "day": 1,
    "title": "출발",
    "description": "인천 출발",
    "routeText": "인천",
    "imageKeyword": "",
    "imageKeyword2": null
   },
   {
    "day": 2,
    "title": "산티아고",
    "description": "순례길 도보",
    "routeText": "산티아고 - 레온",
    "imageKeyword": "",
    "imageKeyword2": null
   },
   {
    "day": 3,
    "title": "레온",
    "description": "이동",
    "routeText": "레온 - 부르고스",
    "imageKeyword": "",
    "imageKeyword2": null
   }
  ],
  "out": [
   {
    "day": 1,
    "imageKeyword": "Leon",
    "imageKeyword2": null
   },
   {
    "day": 2,
    "imageKeyword": "Santiago Chile Cerro San Cristobal",
    "imageKeyword2": "Plaza de Armas Santiago Chile"
   },
   {
    "day": 3,
    "imageKeyword": "Burgos Cathedral",
    "imageKeyword2": null
   }
  ]
 },
 {
  "name": "LLM imageKeyword2만 있으면 routeText 1세그먼트여도 2순위 사용",
  "dest": "Japan",
  "rows": [
   {
    "day": 2,
    "title": "후쿠오카",
    "description": "후쿠오카 시내",
    "routeText": "후쿠오카",
    "imageKeyword": "Fukuoka",
    "imageKeyword2": "Dazaifu Tenmangu"
   }
  ],
  "out": [
   {
    "day": 2,
    "imageKeyword": "Fukuoka",
    "imageKeyword2": "Dazaifu Tenmangu shrine Fukuoka"
   }
  ]
 },
 {
  "name": "한글 routeText 2번째 도시 — 2순위 유후인",
  "dest": "Japan",
  "rows": [
   {
    "day": 2,
    "title": "후쿠오카",
    "description": "후쿠오카 시내",
    "routeText": "후쿠오카 - 유후인",
    "imageKeyword": "Fukuoka",
    "imageKeyword2": null
   }
  ],
  "out": [
   {
    "day": 2,
    "imageKeyword": "Yufuin Onsen",
    "imageKeyword2": "Fukuoka"
   }
  ]
 },
 {
  "name": "2순위 routeText/LLM 환각(파리/자금성) 차단 — 1순위는 유지",
  "dest": "India",
  "rows": [
   {
    "day": 2,
    "title": "델리",
    "description": "타지마할 관람",
    "routeText": "Taj Mahal - Forbidden City",
    "imageKeyword": "Taj Mahal",
    "imageKeyword2": null
   }
  ],
  "out": [
   {
    "day": 2,
    "imageKeyword": "Taj Mahal",
    "imageKeyword2": "Forbidden City"
   }
  ]
 },
 {
  "name": "2순위가 1순위와 중복이면 null",
  "dest": "Japan",
  "rows": [
   {
    "day": 2,
    "title": "후쿠오카",
    "description": "후쿠오카 시내",
    "routeText": "Fukuoka - Fukuoka",
    "imageKeyword": "Fukuoka",
    "imageKeyword2": "Fukuoka"
   }
  ],
  "out": [
   {
    "day": 2,
    "imageKeyword": "Fukuoka",
    "imageKeyword2": "Dazaifu Tenmangu shrine Fukuoka"
   }
  ]
 },
 {
  "name": "routeText에 영문 도시가 있으면 출발일 폴백으로 사용",
  "dest": null,
  "rows": [
   {
    "day": 1,
    "title": "인천 출발",
    "description": "인천 출발 후 Fukuoka 도착",
    "routeText": "Incheon - Fukuoka",
    "imageKeyword": "",
    "imageKeyword2": null
   }
  ],
  "out": [
   {
    "day": 1,
    "imageKeyword": "Fukuoka",
    "imageKeyword2": "Dazaifu Tenmangu shrine Fukuoka"
   }
  ]
 }
]

describe('하나투어 live 키워드 골든 (옛 단독 함수 사례 이전)', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const out = applyRegisterScheduleImageKeywordsBySupplier(c.rows, { supplierKey: 'hanatour', productDestination: c.dest })
      assert.deepEqual(out.map((r) => ({ day: r.day, imageKeyword: r.imageKeyword, imageKeyword2: r.imageKeyword2 })), c.out)
    })
  }
})
