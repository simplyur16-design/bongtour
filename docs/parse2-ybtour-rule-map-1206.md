# 노랑풍선 규칙 인벤토리 대응 (parse2 PR, 2026-12-07)

노랑풍선 규칙 항목 5,360개(parser-rules.json). 이 PR 은 기존 코드를 지우거나 바꾸지 않는다 → 어디에도 안 감 0. 새 파서(lib/parse2/ybtour/parse.ts)는 운영 미연결이라 기존 규칙은 전부 지금 자리에서 계속 돈다. #235(하나투어) 위에 쌓은 브랜치 — 공통 저장분 해석 lib/parse2/common/stored.ts 를 같이 쓴다.

저장 원문 확인(DB SELECT 12-06 23:5x, 379 중 노랑 62 = 등록대기 61·등록 1): 노랑풍선 papi 원문 JSON 은 저장되지 않는다. 새 파서는 저장된 것만 읽는다 — ProductDeparture(28,277행, localPriceText 에 evCd), Product.schedule(supplierOriginal), ItineraryDay, structuredSignals.flightStructured·flightManualCorrection·routeRaw. priceTableRawText 없음(하나투어와 다름).

## 새 파서가 대신 판정하는 기존 규칙 (이식·대체 근거)

| 기존 위치 | 규칙 | 새 위치 | 처리 |
|---|---|---|---|
| lib/ybtour-api-departures.ts:343-344·350 | by-goods 행은 아동·유아 null, localPriceText 'ybtour:by-goods evCd=' | parse.ts ybtourDepSource·departuresToSpec | evCd → eventCode. '+price' 없는 행 아동·유아 출처 구분 |
| lib/ybtour-api-departures.ts:620-651 | /price 행사 요금 = chdPrice+baf+tax, 유아 infPrice | parse.ts | '+price'·'ybtour:evCd=' 행의 아동≠성인·유아는 값 |
| lib/upsert-product-departures-ybtour.ts:51-60 resolveYbtourChildSlotPrice | 아동 0·미전달 → 성인가 | parse.ts | 저장 아동=성인 → AMBIGUOUS_IN_RAW(대입값 구분 불가). 기존 동작은 안 바꿈 |
| lib/upsert-product-departures-ybtour.ts:63·82-96 | 확정 저장 시 아동=성인·유아=다른 출발행 유아 폴백 | parse.ts | 요금 상세 없는 행의 유아 → AMBIGUOUS_IN_RAW, 없음 → RAW_NOT_STORED |
| lib/ybtour-api-departures.ts:191 parseYbtourDepartureYmdFromEvCd | evCd YYMMDD = 출발일 | parse.ts ybtourEvCdDate(같은 함수 재사용) | URL evCd 날짜와 가는편 날짜 대조(62 중 불일치 0) |
| lib/ybtour-api-departures.ts:354-358 · lib/ybtour-trip-duration-filter.test.ts | 출발행마다 dayStayInfo 박·일, 못 읽으면 추정 안 함 | common/stored.ts storedDayCount | 기간 vs 일정 일차 충돌 → AMBIGUOUS_IN_RAW(추정 안 함) |
| lib/register-facts/ybtour-register-fact-flights.ts | TM 구간 → flightStructured | common/stored.ts storedFlightsToSpec | 저장 flightStructured 그대로, 관리자 final 우선 |
| lib/register-facts/product-kind.ts:61·84 | menu=fit → 항공+호텔 | common/stored.ts storedKind | 기존 함수 그대로 호출 |
| lib/register-ingest-reject-domestic-korea.ts:179 | 국내 공통 판정 | common/stored.ts storedTarget | 그대로 호출 |
| lib/register-schedule-day-summary-finalize.ts 합성 문장 | 일차 요약 틀 문장 | common/stored.ts isComposedScheduleBody | 합성문 본문 → RAW_NOT_STORED |
| scripts/parser_check.py days·departures | 기간=일정 일차, 미래 출발 | lib/parse2/common/check.ts | 같은 기준 |

## 이식한 기존 테스트 사례

| 기존 사례 | 새 테스트 |
|---|---|
| lib/ybtour-api-departures.test.ts:177 'parses YYMMDD segment'(EEP1284-260703LO01) | parse.test.ts 'evCd YYMMDD' |
| lib/ybtour-api-departures.test.ts:143 'maps evCd row'(by-goods 행 아동·유아 없음) | parse.test.ts 'ATP5048 … by-goods 행 유아는 RAW_NOT_STORED' |
| lib/ybtour-api-departures.test.ts:189 'sums adult price, fuel surcharge, and air tax'(/price 행) | parse.test.ts 'ATP5048 행사 요금 붙은 행 아동 1,629,000·유아 150,000' |
| lib/ybtour-trip-duration-filter.test.ts:73 'dayStayInfo 가 없으면 null (추정하지 않음)' | parse.test.ts 'CCP1031 … AMBIGUOUS_IN_RAW(추정 안 함)' |
| parser_check.py 기존 fail 4건 | parse.test.ts AVP7312·CCP1031·CSP1049 |
나머지 기존 사례(일정 이미지 키워드·포함/불포함·옵션·제목 복구·수집 URL 등)는 새 판정 칸이 아닌 수집·이미지·표시 규칙이라 기존 테스트 파일이 그대로 지킨다.

## 기존 fail 4건 → 새 판정 (건별)
- AVP7312: 기존 days fail = ItineraryDay 0행 탓. Product.schedule 5일·기간 5일 일치 → 새 ok. (ItineraryDay 미생성은 표시 쪽 문제, 파서 아님)
- CCP1031(시안): 기간 '5일' vs 일정 4일·항공 11-13 출발 11-16 귀국(4일). 원문끼리 충돌 → AMBIGUOUS_IN_RAW. 재수집 목록(상품 기간 원문 확인).
- CGP7020(중경): 기간 '5일' vs 일정 4일·항공 11-19~11-22(4일). 같은 처리, 재수집 목록.
- CSP1049: 저장 출발일 4행 모두 과거 → NO_FUTURE_DEPARTURE. 재수집 목록(출발일).

## 판단 필요 (코드 안 바꿈)
- 저장 아동가=성인가 27,062행 / 28,277행(62상품). 원문 값인지 upsert 대입(lib/upsert-product-departures-ybtour.ts:56·58·92)인지 저장분으로 구분 불가 → AMBIGUOUS_IN_RAW. 원문 아동가 확정은 /price 재수집으로만 가능.

## 전수 집계 (parser-rules.json ybtour 5360개)

- 옮김 3855 · 그대로 둠 1505 · **어디에도 안 감 0**
- 규칙별 전체 표(파일:줄·종류·본문·새 위치·그대로 둠 근거·커밋): `/workspace/live/parser-fix-1206/ybtour-rule-map.csv` (5360행)
- 이 PR 은 기존 코드를 지우거나 바꾸지 않는다 → 기존 규칙은 전부 지금 자리에서 계속 돈다(새 파서는 운영 미연결, 판정·비교용).

### 그대로 둠 근거별

- 자동 수집·등록 진입점 12곳(inv/reach.json entries)에서 import 그래프로 도달 안 함 — 관리자 붙여넣기(LLM) 등록 경로 전용. 같은 판정이 자동 경로에 필요하면 2단계에서 새 모듈로 복사: 980
- 관리자 등록 스택(붙여넣기 digest·미리보기·교정)·공개 표시 — 자동 경로도 공유 register-flow를 거쳐 import하지만 값 파싱이 아니라 저장·표시·검토 단계. 새 파서 출력(공통 규격)을 받는 소비자라 위치 유지, 2단계에서 입력 연결만 바꿈: 331
- 운영자가 손으로 돌리는 1회성/점검 스크립트(scripts/) — 자동 수집·파싱 경로가 import 하지 않음(inv/reach.json). 새 파서 완성 뒤 사장님 확인 받아 정리: 97
- 파싱이 아니라 공개 화면 표시·관리자 등록 화면용 — 새 파서 출력(공통 규격)을 읽는 쪽이라 위치 그대로: 88
- 관리자 붙여넣기 등록 API 진입점 — 자동 수집 경로 아님. 새 파서 출력 규격을 받도록 2단계에서 연결만 바꿈: 6
- 대상 파일이 모두 그대로 둠 — 테스트도 그대로 유지(같이 계속 돎): 3

### 새 위치(dest)별 항목 수 · 기존 파일별

#### lib/parse2/ybtour/meta.ts — 783
- lib/ybtour-register-flow.ts: 154
- lib/detail-body-parser-utils-ybtour.ts: 133
- lib/register-ybtour-basic.ts: 130
- lib/optional-tour-row-gate-ybtour.ts: 105
- lib/register-ybtour-shopping.ts: 77
- lib/register-llm-blocks-ybtour.ts: 63
- lib/extract-highlight-ybtour.ts: 55
- lib/ybtour-register-api-parse.ts: 23
- lib/ybtour-paste-deterministic-patch-ybtour.ts: 17
- lib/ybtour-paste-normalize-for-register-ybtour.ts: 13
- lib/register-llm-schema-ybtour.ts: 7
- lib/register-facts/ybtour.ts: 4
- lib/register-parse-ybtour.ts: 2

#### lib/parse2/ybtour/collect.ts — 753
- scripts/calendar_e2e_scraper_ybtour/calendar_price_scraper.py: 168
- scripts/listing_discover_ybtour/main.py: 103
- lib/ybtour-register-api-detail.ts: 93
- lib/ybtour-register-detail-collect.ts: 73
- lib/register-ybtour-basic.ts: 50
- scripts/calendar_e2e_scraper_ybtour/scraper.py: 50
- scripts/calendar_e2e_scraper_ybtour/config.py: 43
- lib/ybtour-sweep.ts: 40
- lib/ybtour-api-departures.ts: 39
- lib/register-listing-discover-ybtour.ts: 22
- lib/ybtour-schedule-image-keyword.ts: 17
- lib/ybtour-price-collect.ts: 16
- scripts/calendar_e2e_scraper_ybtour/utils.py: 13
- scripts/calendar_e2e_scraper_ybtour/main.py: 9
- lib/register-facts/ybtour.ts: 8
- lib/instrumentation-ybtour-sweep-cron.ts: 4
- lib/ybtour-price-recheck-meta.ts: 2
- lib/parse-and-register-ybtour-handler.ts: 1
- scripts/calendar_e2e_scraper_ybtour/__init__.py: 1
- scripts/listing_discover_ybtour/__init__.py: 1

#### lib/parse2/ybtour/departures.ts — 669
- scripts/calendar_e2e_scraper_ybtour/calendar_price_scraper.py: 124
- lib/ybtour-api-departures.ts: 105
- lib/price-promotion-ybtour.ts: 99
- lib/upsert-product-departures-ybtour.ts: 93
- lib/register-ybtour-price.ts: 81
- lib/product-departure-to-price-rows-ybtour.ts: 52
- scripts/calendar_e2e_scraper_ybtour/scraper.py: 25
- lib/ybtour-synthetic-departure-ybtour.ts: 23
- lib/ybtour-price-recheck-meta.ts: 14
- lib/ybtour-paste-deterministic-patch-ybtour.ts: 10
- lib/ybtour-register-flow.ts: 10
- lib/ybtour-register-api-price-inject.ts: 8
- scripts/calendar_e2e_scraper_ybtour/utils.py: 8
- lib/ybtour-schedule-image-keyword.ts: 7
- lib/flight-ybtour-blocks.ts: 4
- lib/ybtour-sweep.ts: 3
- lib/ybtour-register-api-parse.ts: 2
- lib/register-llm-schema-ybtour.ts: 1

#### lib/parse2/ybtour/schedule.ts — 481
- lib/parse-and-register-ybtour-schedule.ts: 99
- lib/day-hotel-plans-ybtour.ts: 93
- lib/ybtour-register-api-schedule.ts: 79
- lib/ybtour-schedule-image-keyword.ts: 41
- lib/ybtour-schedule-day-header-title.ts: 30
- lib/upsert-itinerary-days-ybtour.ts: 25
- lib/ybtour-trip-anchors-from-paste-ybtour.ts: 24
- lib/ybtour-register-api-detail.ts: 22
- lib/ybtour-paste-normalize-for-register-ybtour.ts: 13
- lib/flight-ybtour-blocks.ts: 9
- lib/detail-body-parser-utils-ybtour.ts: 8
- lib/register-facts/ybtour.ts: 8
- lib/ybtour-api-departures.ts: 8
- lib/optional-tour-row-gate-ybtour.ts: 5
- scripts/calendar_e2e_scraper_ybtour/scraper.py: 5
- scripts/calendar_e2e_scraper_ybtour/calendar_price_scraper.py: 4
- lib/ybtour-paste-deterministic-patch-ybtour.ts: 3
- lib/ybtour-price-recheck-meta.ts: 2
- lib/ybtour-register-flow.ts: 2
- lib/register-llm-schema-ybtour.ts: 1

#### lib/parse2/ybtour/places.ts — 470
- lib/ybtour-schedule-image-keyword.ts: 230
- lib/ybtour-register-api-schedule.ts: 126
- lib/ybtour-register-destination-from-paste.ts: 41
- lib/ybtour-schedule-day-header-title.ts: 23
- lib/ybtour-register-api-detail.ts: 22
- lib/register-ybtour-basic.ts: 8
- lib/flight-ybtour-blocks.ts: 7
- lib/register-facts/ybtour.ts: 5
- lib/parse-and-register-ybtour-schedule.ts: 3
- lib/ybtour-register-detail-collect.ts: 3
- lib/ybtour-register-api-parse.ts: 2

#### lib/parse2/ybtour/flights.ts — 391
- lib/flight-ybtour-blocks.ts: 140
- lib/register-flight-evidence-supplier-ybtour.ts: 140
- lib/flight-manual-correction-ybtour.ts: 62
- lib/flight-parser-ybtour.ts: 18
- lib/register-facts/ybtour-register-fact-flights.ts: 13
- lib/ybtour-register-api-detail.ts: 7
- lib/register-facts/ybtour.ts: 4
- lib/admin-register-verification-meta-ybtour.ts: 2
- lib/ybtour-schedule-image-keyword.ts: 2
- lib/detail-body-parser-utils-ybtour.ts: 1
- lib/register-llm-schema-ybtour.ts: 1
- lib/ybtour-register-api-parse.ts: 1

#### lib/parse2/ybtour/__tests__ — 140
- lib/ybtour-api-departures.test.ts: 20
- scripts/verify-ybtour-lib-ssot.ts: 19
- lib/ybtour-register-detail-collect.test.ts: 16
- tests/ybtour-schedule-image-keyword.test.ts: 11
- scripts/verify-ybtour-cip1292-input-parse.ts: 9
- scripts/verify-ybtour-register-ssot-freeze.ts: 9
- scripts/verify-ybtour-option-inclusive.ts: 8
- scripts/verify-register-ybtour-taiwan-live-gate.ts: 7
- lib/register-ybtour-included-excluded.test.ts: 5
- lib/register-ybtour-listing-title.test.ts: 5
- lib/ybtour-register-api-schedule.test.ts: 5
- lib/register-facts/ybtour-tm-route.test.ts: 4
- lib/ybtour-price-collect.test.ts: 4
- lib/ybtour-register-collect-url.test.ts: 4
- lib/ybtour-schedule-image-keyword.test.ts: 3
- lib/ybtour-sweep.test.ts: 3
- lib/extract-highlight-ybtour.test.ts: 2
- lib/register-facts/ybtour-register-fact-flights.test.ts: 2
- tests/ybtour-shopping-paste-ssot.test.ts: 2
- scripts/test-highlight-extract-ybtour.ts: 1
- lib/ybtour-register-api-price-inject.test.ts: 1

#### lib/parse2/ybtour/target.ts — 105
- lib/register-ybtour-basic.ts: 75
- lib/ybtour-schedule-image-keyword.ts: 18
- lib/ybtour-register-api-detail.ts: 7
- lib/detail-body-parser-utils-ybtour.ts: 5

#### lib/parse2/ybtour/validate.ts — 38
- lib/admin-register-verification-meta-ybtour.ts: 38

#### lib/parse2/common/__tests__, lib/parse2/ybtour/__tests__ — 14
- lib/ybtour-trip-duration-filter.test.ts: 10
- lib/ybtour-register-listing-title-fallback.test.ts: 4

#### lib/parse2/common/__tests__ — 11
- lib/ybtour-url-departure.test.ts: 7
- lib/register-schedule-ybtour-nwp1002-us-west-image-keyword.test.ts: 2
- lib/register-schedule-ybtour-nhp1025-hawaii-image-keyword.test.ts: 1
- lib/register-schedule-ybtour-pap1194-image-keyword.test.ts: 1

### 기존 테스트 사례 115개 (파일별)

기존 테스트 파일은 그대로 남아 CI 에서 계속 돈다. 새 파서 판정에 닿는 사례는 새 테스트로 옮김(위 "이식" 표).

- lib/ybtour-api-departures.test.ts: 20
- lib/ybtour-register-detail-collect.test.ts: 16
- tests/ybtour-schedule-image-keyword.test.ts: 11
- lib/ybtour-trip-duration-filter.test.ts: 10
- lib/ybtour-url-departure.test.ts: 7
- lib/register-ybtour-included-excluded.test.ts: 5
- lib/register-ybtour-listing-title.test.ts: 5
- lib/ybtour-register-api-schedule.test.ts: 5
- lib/register-facts/ybtour-tm-route.test.ts: 4
- lib/ybtour-price-collect.test.ts: 4
- lib/ybtour-register-collect-url.test.ts: 4
- lib/ybtour-register-listing-title-fallback.test.ts: 4
- lib/ybtour-schedule-image-keyword.test.ts: 3
- lib/ybtour-sweep.test.ts: 3
- lib/extract-highlight-ybtour.test.ts: 2
- lib/register-facts/ybtour-register-fact-flights.test.ts: 2
- lib/register-schedule-ybtour-nwp1002-us-west-image-keyword.test.ts: 2
- lib/register-ybtour-options-us-fee.test.ts: 2
- tests/ybtour-shopping-paste-ssot.test.ts: 2
- lib/register-schedule-ybtour-nhp1025-hawaii-image-keyword.test.ts: 1
- lib/register-schedule-ybtour-pap1194-image-keyword.test.ts: 1
- lib/ybtour-register-api-price-inject.test.ts: 1
- tests/ybtour-admin-arrow-flight.test.ts: 1
