# 하나투어 옛 키워드 코드 삭제 대응 (2026-12-07)

삭제: `lib/hanatour-schedule-image-keyword.ts`(1,812줄 전체) + `lib/parse-and-register-hanatour-schedule.ts` 의 제목·본문 기반 키워드 선언 20개 + 하나 분기(register-schedule-image-keywords-route-supplier-merge.ts 138-166 → 새 함수). 
새 위치: `lib/parse2/common/keywords.ts`(규칙 R1~R6) · `register-keywords.ts`(등록 흐름 연결) · `stored.ts`(새 파서 imageKeyword·imageKeyword2).
입력은 일정 원문 장소(supplierOriginal.items → 없으면 routeText)뿐. 제목·상품명·생성 문장·LLM 키워드·선택관광명은 읽지 않는다(사장님 12/7 00:55·00:57).
공급사 요청 0, DB 쓰기 0 (저장 JSON만 사용).

## 1. 옛 코드가 가져오던/저장하던 칸 → 새 파서 (샘플 5개, 저장 원문만, 요청 0)
옛 코드가 쓰던 칸: 일차 imageKeyword(file:1596) · imageKeyword2(1597) · 일차 방문지(hanatourLandmarkFromRouteSegment :400) · 자유일 예시 키워드(:186) · parse-and-register 제목 기반 키워드(삭제 선언 20개).

| 샘플 | 일수 | 옛 kw1 값 있는 일차 | 새 kw1 값 있는 일차 | kw1 빠짐 | 옛 kw2 | 새 kw2 | kw2 값 못 만든 일차 |
|---|---|---|---|---|---|---|---|
| AVP308261204VNE | 5 | 5 | 5 | **0** | 2 | 3 | 0 |
| HCZ112270419ACZ | 9 | 8 | 9 | **0** | 6 | 2 | 5 |
| APK2502612077CA | 5 | 5 | 5 | **0** | 1 | 0 | 1 |
| ADP281261213ZEA | 5 | 5 | 5 | **0** | 3 | 3 | 0 |
| AAG201261128TW6 | 5 | 4 | 5 | **0** | 1 | 0 | 1 |

- 일차 방문지(장소명·도시·나라): 샘플 29일차 전부 장소 값 있음, 장소 없음 0.
- kw1: 29/29 값 있음, 빠짐 0.
- kw2: 옛 값 13개 중 새 8개. 못 만든 7개는 아래 표 — 모두 해당 일차 일정 원문에 없는 값(다른 날 장소·원문에 없는 명소·kw1 변형)이라 '일정에서만' 기준으로 버림.

| 일차 | 옛 kw2 | 그날 원문 장소 |
|---|---|---|
| HCZ112270419ACZ 2일차 | Stanley Park Vancouver Seawall | 로키 마운티니어|로키 마운티니어|로키 마운티니어 골드리프 |
| HCZ112270419ACZ 3일차 | Capilano Suspension Bridge | 로키 마운티니어|밴프 국립공원 |
| HCZ112270419ACZ 6일차 | Moraine Lake Banff Canada Turquoise | 모레인 호수|레이크루이스 |
| HCZ112270419ACZ 7일차 | Capilano Suspension Bridge Vancouver | 캘거리|Hyatt Regency Calgary |
| HCZ112270419ACZ 8일차 | Moraine Lake Banff Canada | 캘거리|밴쿠버 |
| APK2502612077CA 3일차 | Bohol Tarsier Sanctuary | 보홀 펀다이빙 |
| AAG201261128TW6 2일차 | Ayutthaya Golf Course Fairway | AYUTTHAYA GOLF CLUB |

근거: HCZ 2·3·7·8일차 옛 kw2(Stanley Park·Capilano·Moraine)는 해당 일차 supplierOriginal.items 에 없고(다른 일차 장소·원문에 전혀 없는 명소), HCZ 6·AAG 2일차는 kw1 과 같은 장소의 영어 변형, APK 3일차 Tarsier 도 원문 items 에 없음(items = 보홀 펀다이빙 하나).

## 2. 규칙 대응 (옛 file:line → 새 위치) — 어디에도 안 감 0
76개 최상위 선언 전부(옮김 59, 버림 17): `docs/parse2-hanatour-old-code-delete-1207.csv`.
- 옮긴 규칙: 방문지 후보 제외(공항·국내 거점·호텔·안내카드·식당·카페·스파) R1 / 안 쓴 첫 장소 + 귀국일 soft-dup R2 / 중간일 kw2 R3 / 출발·귀국 kw2 없음 R4 / 방문지 없는 출발·귀국일 인접일 차용 R5 / 이동일 도시 R6 / 공유 장소 사전 우선.
- 버린 규칙(근거 모두 사장님 12/7 '이미지키워드는 일정에서 뽑아오는 것'): 제목·본문 건초더미로 키워드 만들기(buildHanatourDayHaystack), LLM 키워드 수용(tryAccept…LlmImageKeyword), 상품 목적지로 만든 키워드, 본문 추론.

### 12-07 2차(봉실장 12:43, CI live-gate 'day3 free-day example keyword')로 다시 옮긴 규칙
첫 판에서 '버림'으로 적었던 자유관광일 예시 규칙이 새 파서에 없어 CI 가 막혔다 → 삭제 대신 새 파서로 옮김.
| 옛 위치 | 규칙 | 새 위치 |
|---|---|---|
| hanatour-schedule-image-keyword.ts:166-174 isHanatourScheduleFreeLeisureDay | 자유관광일 판정(같은 정규식, 제목·설명은 판정에만) | lib/parse2/common/free-day-keyword.ts isFreeLeisureDayText |
| :176-184 scoreHanatourOptionalTourNameForExampleKeyword | 선택관광 이름 점수 | free-day-keyword.ts scoreOptionalTourNameForExampleKeyword |
| :186-213 pickHanatourFreeDayExampleImageKeyword · :699-711 countPriorHanatourFreeLeisureDays | 안 쓴 예시, 앞 자유일 수만큼 다음 후보 | free-day-keyword.ts pickFreeDayExampleImageKeyword + register-keywords.ts (freeIdx) |
| :271-289 isHanatourLlmImageKeywordFormatOk | 예시 키워드 영문 형식 검사 | free-day-keyword.ts isLatinPlaceKeywordFormatOk |
| :753-762 · :1768-1782 | 자유일이면 예시로 1순위, 2순위 없음 | register-keywords.ts applyItineraryPlaceKeywordsToRows |
| :1104 collectHanatourRouteOrderedSegmentKeywords(일차 routeText 전체를 사전에) | 같은 날 도시를 붙여야 걸리는 장소(코타키나발루+아일랜드 투어 → Island Hopping) | register-keywords.ts mapPlaceWithDayCity (도시 없이도 걸리는 사전 기본값은 제외) |
| :538-560 tryAcceptHanatourMappedPoiKeyword finalize | 영문 지명 정리 | register-keywords.ts toText → finalizeScheduleImageKeyword |
| (정리 전 구간) | 정리로 잘린 구간('아일랜드 투어'→'아일랜드')은 정리 전 routeText 로 매핑 | register-keywords.ts rawSegment · register-schedule-image-keywords-apply.ts rawRouteTextByDay(전달만) |
| (오독 방지) | 같은 날 기준 나라와 다른 '나라 이름' 구간(아일랜드=섬)을 나라로 읽지 않음 | lib/parse2/common/places.ts foreignToDay |
freeze: hanatour-register-kk-live-gate 에 free-day-keyword.ts(pickFreeDayExampleImageKeyword·isFreeLeisureDayText·scoreOptionalTourNameForExampleKeyword)·register-keywords.ts(optionalTourNames) must-include 추가(완화 0).
같은 입력(공급사 요청 없이 고정 입력)으로 옛 main 과 새 코드 결과: 1 Kota Kinabalu / 2 Island Hopping·Fireflies / 3 Sapi Island / 4 Signal Hill / 5 Kota Kinabalu — 차이 0. 샘플 5개 결과는 1차와 같음(변화 0).
- freeze 가드(8개 id)는 manifest 를 새 파일로 옮겨 같은 강도로 유지(완화 0): hanatour-schedule-image-keyword-landmark, schedule-image-keyword-adjacent-poi, schedule-image-keyword-dual-slot, gemini-client-client-bundle, hanatour-register-schedule-image-keyword-apply, register-schedule-mongolia-image-keyword, schedule-poi-regex-ssot, hanatour-register-kk-live-gate. 옛 airtel 제목 기반 키워드 must-include(Bondi Beach·Federation Square)는 삭제 선언과 함께 mustNotInclude 로 반전.

## 3. 유지한 공유 코드 (다른 공급사가 아직 사용)
- register-schedule-augment-image-keywords.ts (6, 36-40 제목 목적지 추출): 모디투어 등 다른 공급사 공유 — 하나는 productTitle null 을 넘겨 제목을 쓰지 않음.
- route-supplier-merge 의 제목·본문 haystack(110): 하나는 itineraryOnly(routeText만)로 차단, 다른 공급사 분기는 유지.
- 공유 가드(타대륙 환각·도시만 키워드 거절), apply.ts, register-pre-photo-self-heal: 다른 공급사 새 파서 병합 후 삭제.
- 옛 하나 등록 파서의 나머지(본문·식사·요약 재작성 등)는 새 파서가 아직 운영 미연결이라 유지(이 PR 범위 밖).

## 4. 테스트 이전
옛 키워드 테스트는 새 코드 실제 경로 값으로 이전(약화·skip 0). 옛 main 과 새 코드의 실제 경로 출력 20건 동일(차이 0) — 옛 단독 함수 기대값은 실제 경로에서 적용된 적이 없음. 신규: lib/parse2/common/keywords.test.ts, tests/hanatour-live-keyword-golden.test.ts(12건).
