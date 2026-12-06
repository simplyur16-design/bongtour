# 모두투어 규칙 인벤토리 대응 (parse2 PR, 2026-12-07)

모두투어 규칙 항목 5,956개(parser-rules.json). 이 PR 은 기존 코드를 지우거나 바꾸지 않는다 → 어디에도 안 감 0. 새 파서(lib/parse2/modetour/parse.ts)는 운영 미연결. #236(노랑풍선, 그 아래 #235 하나투어) 위에 쌓은 브랜치 — 공통 저장분 해석 lib/parse2/common/stored.ts 를 같이 쓴다.

저장 원문 확인(DB SELECT 12-06 23:5x, 379 중 모두 68): 모두투어 API 원문 JSON 미저장, priceTableRawText·priceTableRawHtml 은 68건 모두 빈 값. 새 파서는 ProductDeparture(4,857행, localPriceText pId), Product.schedule(supplierOriginal), ItineraryDay, structuredSignals.productPriceTable·flightStructured·flightManualCorrection·routeRaw·flightRaw 만 읽는다. 공급사 호출 없음.

## 새 파서가 대신 판정하는 기존 규칙 (이식·대체 근거)

| 기존 위치 | 규칙 | 새 위치 | 처리 |
|---|---|---|---|
| lib/modetour-departures.ts:1299-1313 · lib/register-facts/modetour.ts:133-150 | GetOtherDepartureDates 행 minPrice = 날짜별 성인가, 아동·유아 null | parse.ts departuresToSpec | 성인 = 값, pId → eventCode |
| lib/modetour-departures.ts:386-391 | localPriceText 'pId=…|ccy=…' | parse.ts modetourDepSource | 원화 아닌 통화 → FOREIGN_CURRENCY(68 중 해당 0) |
| lib/register-facts/modetour.ts:92-127·402-403 | 상세 1출발 KidN·Toddler 를 모든 날짜 행에 붙임 | parse.ts | 본문 표와 성인가 같은 날짜만 원문 값, 나머지 AMBIGUOUS_IN_RAW |
| lib/register-modetour-price.ts:689-770 · lib/modetour-register-flow.ts:215-238 | 본문 표 차액·비율로 날짜별 아동 연동 계산, 유아는 본문 표만 | parse.ts | 계산값 → AMBIGUOUS_IN_RAW('날짜별 원문 아님') |
| lib/upsert-product-departures-modetour.ts:23-46·287-291 | 아동 없으면 성인가, 유아 0 은 미전달·기존값 유지 | parse.ts | 아동=성인 → AMBIGUOUS_IN_RAW, 유아 없음 → RAW_NOT_STORED |
| lib/flight-modetour-parser.ts · lib/register-facts/modetour.ts 항공 행 매핑 | 출발·도착 항공 → flightStructured | common/stored.ts storedFlightsToSpec | 저장 구간 그대로, 관리자 final 우선, 원문 편명 대조 |
| lib/register-facts/product-kind.ts:61·84 | 유형(에어텔) | common/stored.ts storedKind | 기존 함수 호출 |
| lib/register-ingest-reject-domestic-korea.ts:179 | 국내 공통 판정 | common/stored.ts storedTarget | 그대로 호출 |
| lib/register-schedule-day-summary-finalize.ts 합성 문장 | 일차 요약 틀 문장 | common/stored.ts isComposedScheduleBody | 합성문 → RAW_NOT_STORED |
| scripts/parser_check.py days·departures | 기간=일정 일차, 미래 출발 | lib/parse2/common/check.ts | 같은 기준 |

## 이식한 기존 테스트 사례

| 기존 사례 | 새 테스트 |
|---|---|
| lib/register-facts/modetour.test.ts:31 'reads KidN/Toddler total amounts' | parse.test.ts '상세 KidN·Toddler 는 1출발 값' |
| lib/register-facts/modetour.test.ts:48 'maps in-window priced rows'(pId → supplierDepartureCode) | parse.test.ts 'localPriceText pId·통화' |
| parser_check.py 기존 fail 7건 | parse.test.ts AIP100ZEB3·ADP9037CM4P0SI·AIA803GAG6P0SI |
나머지 기존 사례(일정 이미지 키워드 9파일·제목·옵션·SD1 정책·sweep 등)는 새 판정 칸이 아닌 수집·이미지·표시 규칙이라 기존 테스트 파일이 그대로 지킨다.

## 기존 fail 7건 → 새 판정 (건별)
- AIP100ZEB3: 기존 days fail = ItineraryDay 0행 탓. Product.schedule 5일·기간 5일 일치 → 새 ok.
- ADP9037CM4P0SI·ADP9037CS4P0SI·BJA6707CCA·EEP337OZPPP0SV(각 1행), APG4027CL5P0SG(4행), AMP7017C54P0SI(5행): 기존 price fail = 저장 출발일이 모두 12-07 이전 → NO_FUTURE_DEPARTURE. 출발일·가격은 정기 시간 수집 대상(목록만).

## 판단 필요 (코드 안 바꿈)
- 모두투어 저장 아동가 4,857행 중 원문 값으로 확인되는 건 266행(본문 표와 성인가 같은 날짜). 3,262행은 상세 1출발 값을 연동 계산한 값, 1,329행은 아동=성인. 예: AIA803GAG6P0SI 2026-12-10 성인 1,689,000·아동 1,799,000(아동>성인, 상세 출발 아동가 복사). 유아 3,154행도 1출발 값 복사. 가격 값이 바뀌는 수정이라 이번 PR 에 넣지 않음.

## 전수 집계 (parser-rules.json modetour 5956개)

- 옮김 5010 · 그대로 둠 946 · **어디에도 안 감 0**
- 규칙별 전체 표(파일:줄·종류·본문·새 위치·그대로 둠 근거·커밋): `/workspace/live/parser-fix-1206/modetour-rule-map.csv` (5956행)
- 이 PR 은 기존 코드를 지우거나 바꾸지 않는다 → 기존 규칙은 전부 지금 자리에서 계속 돈다(새 파서는 운영 미연결, 판정·비교용).

### 그대로 둠 근거별

- 자동 수집·등록 진입점 12곳(inv/reach.json entries)에서 import 그래프로 도달 안 함 — 관리자 붙여넣기(LLM) 등록 경로 전용. 같은 판정이 자동 경로에 필요하면 2단계에서 새 모듈로 복사: 512
- 관리자 등록 스택(붙여넣기 digest·미리보기·교정)·공개 표시 — 자동 경로도 공유 register-flow를 거쳐 import하지만 값 파싱이 아니라 저장·표시·검토 단계. 새 파서 출력(공통 규격)을 받는 소비자라 위치 유지, 2단계에서 입력 연결만 바꿈: 336
- 운영자가 손으로 돌리는 1회성/점검 스크립트(scripts/) — 자동 수집·파싱 경로가 import 하지 않음(inv/reach.json). 새 파서 완성 뒤 사장님 확인 받아 정리: 90
- 관리자 붙여넣기 등록 API 진입점 — 자동 수집 경로 아님. 새 파서 출력 규격을 받도록 2단계에서 연결만 바꿈: 6
- 대상 파일이 모두 그대로 둠 — 테스트도 그대로 유지(같이 계속 돎): 2

### 새 위치(dest)별 항목 수 · 기존 파일별

#### lib/parse2/modetour/departures.ts — 1185
- lib/register-modetour-price.ts: 367
- lib/modetour-departures.ts: 265
- lib/price-promotion-modetour.ts: 99
- scripts/calendar_e2e_scraper_modetour/calendar_price_scraper.py: 83
- lib/upsert-product-departures-modetour.ts: 65
- lib/modetour-body-dates.ts: 61
- lib/modetour-same-product-event.ts: 45
- lib/product-departure-to-price-rows-modetour.ts: 43
- lib/departure-option-modetour.ts: 32
- scripts/calendar_e2e_scraper_modetour/scraper.py: 25
- lib/modetour-sd1-policy.ts: 17
- lib/modetour-price-recheck-meta.ts: 14
- lib/register-facts/modetour.ts: 12
- scripts/listing_discover_modetour/main.py: 12
- lib/modetour-register-flow.ts: 8
- scripts/calendar_e2e_scraper_modetour/utils.py: 8
- lib/modetour-schedule-image-keyword.ts: 5
- lib/modetour-optional-tour-name.ts: 4
- lib/parse-and-register-modetour-extras.ts: 4
- lib/register-modetour-flight.ts: 4
- lib/flight-modetour-parser.ts: 3
- lib/modetour-sweep.ts: 3
- lib/modetour-price-collect.ts: 2
- lib/modetour-register-api-parse.ts: 2
- lib/register-llm-schema-modetour.ts: 1
- lib/modetour-urgent-deal.ts: 1

#### lib/parse2/modetour/collect.ts — 936
- scripts/listing_discover_modetour/main.py: 163
- lib/modetour-departures.ts: 114
- lib/modetour-register-api-detail.ts: 108
- scripts/calendar_e2e_scraper_modetour/calendar_price_scraper.py: 101
- lib/modetour-price-collect.ts: 61
- lib/modetour-register-detail-collect.ts: 57
- scripts/calendar_e2e_scraper_modetour/scraper.py: 50
- lib/modetour-sweep.ts: 43
- lib/register-facts/modetour.ts: 37
- scripts/calendar_e2e_scraper_modetour/config.py: 36
- lib/register-listing-discover-modetour.ts: 30
- lib/modetour-schedule-image-keyword.ts: 25
- lib/modetour-origin-code-resolve.ts: 24
- lib/modetour-listing-title-from-paste.ts: 19
- scripts/calendar_e2e_scraper_modetour/utils.py: 13
- lib/modetour-basic-info-must-know-extract.ts: 11
- lib/modetour-itinerary-collector.ts: 10
- lib/modetour-register-flow.ts: 9
- scripts/calendar_e2e_scraper_modetour/main.py: 7
- lib/instrumentation-modetour-sweep-cron.ts: 4
- lib/modetour-price-recheck-meta.ts: 4
- lib/register-modetour-price.ts: 4
- lib/parse-and-register-modetour-handler.ts: 2
- lib/modetour-same-product-event.ts: 1
- lib/modetour-sd1-policy.ts: 1
- scripts/calendar_e2e_scraper_modetour/__init__.py: 1
- scripts/listing_discover_modetour/__init__.py: 1

#### lib/parse2/modetour/meta.ts — 846
- lib/modetour-register-flow.ts: 158
- lib/detail-body-parser-utils-modetour.ts: 150
- lib/register-modetour-shopping.ts: 105
- lib/modetour-basic-info-must-know-extract.ts: 71
- lib/register-llm-blocks-modetour.ts: 63
- lib/register-modetour-options.ts: 53
- lib/extract-highlight-modetour.ts: 48
- lib/register-modetour-admin-text.ts: 42
- lib/modetour-register-product-title-ssot.ts: 28
- lib/detail-body-parser-modetour.ts: 27
- lib/modetour-optional-tour-name.ts: 22
- lib/modetour-register-api-parse.ts: 21
- lib/must-know-trip-readiness-pipe-modetour.ts: 20
- lib/register-facts/modetour.ts: 12
- lib/register-llm-schema-modetour.ts: 7
- lib/modetour-listing-title-from-paste.ts: 6
- lib/register-facts/modetour-register-fact-mappers.ts: 6
- lib/parse-and-register-modetour-extras.ts: 4
- lib/register-parse-modetour.ts: 3

#### lib/parse2/modetour/schedule.ts — 527
- lib/modetour-register-api-schedule.ts: 106
- lib/register-facts/modetour-register-fact-mappers.ts: 74
- lib/day-hotel-plans-modetour.ts: 53
- lib/detail-body-parser-modetour.ts: 50
- lib/modetour-schedule-image-keyword.ts: 43
- lib/hotel-table-parser-modetour.ts: 34
- lib/upsert-itinerary-days-modetour.ts: 28
- lib/modetour-departures.ts: 26
- lib/register-modetour-meal-from-description.ts: 15
- lib/register-modetour-admin-text.ts: 14
- lib/register-modetour-price.ts: 13
- lib/modetour-itinerary-collector.ts: 12
- lib/detail-body-parser-utils-modetour.ts: 10
- lib/modetour-register-flow.ts: 9
- lib/modetour-same-product-event.ts: 8
- lib/modetour-register-destination-from-paste.ts: 7
- lib/parse-and-register-modetour-schedule.ts: 7
- scripts/calendar_e2e_scraper_modetour/calendar_price_scraper.py: 6
- scripts/calendar_e2e_scraper_modetour/scraper.py: 5
- lib/modetour-price-recheck-meta.ts: 2
- lib/must-know-trip-readiness-pipe-modetour.ts: 2
- lib/flight-modetour-parser.ts: 1
- lib/modetour-register-api-parse.ts: 1
- lib/register-llm-schema-modetour.ts: 1

#### lib/parse2/modetour/flights.ts — 496
- lib/flight-modetour-parser.ts: 165
- lib/register-flight-evidence-supplier-modetour.ts: 140
- lib/flight-manual-correction-modetour.ts: 62
- lib/register-modetour-flight.ts: 44
- lib/register-facts/modetour-register-fact-mappers.ts: 24
- lib/flight-parser-modetour.ts: 16
- lib/modetour-schedule-image-keyword.ts: 12
- lib/modetour-register-flow.ts: 9
- lib/modetour-departures.ts: 8
- lib/review-policy-modetour.ts: 5
- lib/register-modetour-shopping.ts: 4
- lib/admin-register-verification-meta-modetour.ts: 2
- lib/register-modetour-price.ts: 2
- lib/detail-body-parser-utils-modetour.ts: 1
- lib/modetour-register-api-parse.ts: 1
- lib/register-llm-schema-modetour.ts: 1

#### lib/parse2/modetour/places.ts — 488
- lib/modetour-schedule-image-keyword.ts: 384
- lib/modetour-register-destination-from-paste.ts: 52
- lib/modetour-register-api-schedule.ts: 22
- lib/modetour-register-api-detail.ts: 12
- scripts/listing_discover_modetour/main.py: 9
- lib/register-facts/modetour-register-fact-mappers.ts: 4
- lib/modetour-register-detail-collect.ts: 3
- lib/detail-body-parser-modetour.ts: 2

#### lib/parse2/modetour/__tests__ — 283
- scripts/verify-modetour-register-ssot-freeze.ts: 35
- scripts/audit-modetour-lib-inventory.ts: 25
- tests/modetour-schedule-image-keyword.test.ts: 24
- scripts/verify-register-modetour-samples-live-gate.ts: 20
- scripts/verify-modetour-lib-ssot.ts: 19
- scripts/verify-modetour-register-title-ssot.ts: 19
- lib/modetour-register-detail-collect.test.ts: 17
- lib/register-facts/modetour.test.ts: 11
- lib/modetour-price-collect.test.ts: 10
- scripts/verify-register-modetour-danang-live-gate.ts: 9
- lib/modetour-sd1-policy.test.ts: 9
- scripts/verify-modetour-fixture-avp603.ts: 8
- scripts/verify-register-modetour-105133652-live-gate.ts: 8
- lib/modetour-listing-title-from-paste.test.ts: 8
- lib/modetour-register-product-title-ssot.test.ts: 8
- lib/modetour-register-api-schedule.test.ts: 7
- scripts/verify-modetour-travel-scope-price-live-gate.ts: 5
- lib/flight-modetour-parser.test.ts: 5
- lib/modetour-sweep.test.ts: 5
- scripts/audit-modetour-jce604-pricing.ts: 4
- scripts/verify-modetour-origin-code-resolve.ts: 4
- lib/modetour-origin-code-resolve.test.ts: 4
- scripts/verify-modetour-price-merge.ts: 3
- lib/modetour-price-recheck-meta.test.ts: 3
- scripts/verify-modetour-departures.ts: 2
- lib/extract-highlight-modetour.test.ts: 2
- lib/modetour-air-hotel-api-collect.test.ts: 2
- lib/modetour-optional-tour-name.test.ts: 2
- scripts/test-highlight-extract-modetour.ts: 1
- scripts/verify-modetour-air-hotel-api-collect.ts: 1
- scripts/verify-modetour-airline-loose.ts: 1
- scripts/verify-modetour-departure-price-linkage.ts: 1
- lib/modetour-empty7-supplier-text.test.ts: 1

#### lib/parse2/modetour/validate.ts — 121
- lib/review-policy-modetour.ts: 83
- lib/admin-register-verification-meta-modetour.ts: 38

#### lib/parse2/modetour/target.ts — 76
- lib/modetour-basic-info-must-know-extract.ts: 18
- lib/modetour-schedule-image-keyword.ts: 18
- lib/modetour-register-api-detail.ts: 17
- lib/register-modetour-admin-text.ts: 14
- lib/detail-body-parser-utils-modetour.ts: 5
- lib/modetour-sd1-policy.ts: 3
- lib/modetour-same-product-event.ts: 1

#### lib/parse2/modetour/collect.ts (진입점은 그대로, 내부 호출만 교체) — 23
- app/api/admin/products/[id]/calendar-scrape-modetour-api/route.ts: 17
- app/api/cron/modetour-sweep/route.ts: 6

#### lib/parse2/common/__tests__ — 18
- lib/modetour-miyakojima-live-gate.test.ts: 3
- lib/modetour-schedule-africa-seqp01-image-keyword.test.ts: 2
- lib/modetour-schedule-egypt-emp151-image-keyword.test.ts: 2
- lib/modetour-schedule-kk-amp7017-image-keyword.test.ts: 2
- lib/modetour-schedule-manado-aip102-image-keyword.test.ts: 2
- lib/modetour-schedule-sydney-pap100-image-keyword.test.ts: 2
- lib/modetour-schedule-zhangjiajie-baizhang-image-keyword.test.ts: 2
- lib/modetour-schedule-zhangjiajie-cje501-image-keyword.test.ts: 2
- lib/modetour-schedule-cap611-dalian-image-keyword.test.ts: 1

#### lib/parse2/modetour/__tests__, lib/parse2/verygoodtour/__tests__ — 8
- lib/modetour-same-product-event.test.ts: 8

#### lib/parse2/common/__tests__, lib/parse2/modetour/__tests__ — 3
- lib/modetour-schedule-uae-emp340-image-keyword.test.ts: 3

### 기존 테스트 사례 149개 (파일별)

기존 테스트 파일은 그대로 남아 CI 에서 계속 돈다. 새 파서 판정에 닿는 사례는 새 테스트로 옮김(위 "이식" 표).

- tests/modetour-schedule-image-keyword.test.ts: 24
- lib/modetour-register-detail-collect.test.ts: 17
- lib/register-facts/modetour.test.ts: 11
- lib/modetour-price-collect.test.ts: 10
- lib/modetour-sd1-policy.test.ts: 9
- lib/modetour-listing-title-from-paste.test.ts: 8
- lib/modetour-register-product-title-ssot.test.ts: 8
- lib/modetour-same-product-event.test.ts: 8
- lib/modetour-register-api-schedule.test.ts: 7
- lib/flight-modetour-parser.test.ts: 5
- lib/modetour-sweep.test.ts: 5
- lib/modetour-origin-code-resolve.test.ts: 4
- lib/modetour-miyakojima-live-gate.test.ts: 3
- lib/modetour-price-recheck-meta.test.ts: 3
- lib/modetour-schedule-uae-emp340-image-keyword.test.ts: 3
- lib/extract-highlight-modetour.test.ts: 2
- lib/modetour-air-hotel-api-collect.test.ts: 2
- lib/modetour-optional-tour-name.test.ts: 2
- lib/modetour-schedule-africa-seqp01-image-keyword.test.ts: 2
- lib/modetour-schedule-egypt-emp151-image-keyword.test.ts: 2
- lib/modetour-schedule-kk-amp7017-image-keyword.test.ts: 2
- lib/modetour-schedule-manado-aip102-image-keyword.test.ts: 2
- lib/modetour-schedule-sydney-pap100-image-keyword.test.ts: 2
- lib/modetour-schedule-zhangjiajie-baizhang-image-keyword.test.ts: 2
- lib/modetour-schedule-zhangjiajie-cje501-image-keyword.test.ts: 2
- lib/sync-modetour-price-single.test.ts: 2
- lib/modetour-empty7-supplier-text.test.ts: 1
- lib/modetour-schedule-cap611-dalian-image-keyword.test.ts: 1
