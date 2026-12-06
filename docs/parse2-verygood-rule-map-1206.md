# 참좋은여행 규칙 인벤토리 대응 (parse2 PR, 2026-12-06)

참좋은 규칙 항목 6082개(parser-rules.json). 이 PR 은 기존 코드를 지우거나 바꾸지 않는다(수집 경로 유아가 수정 1곳 제외) → 어디에도 안 감 0. 새 파서는 아직 운영 미연결이라 기존 규칙은 전부 지금 자리에서 계속 돈다.

## 새 파서가 대신 판정하는 기존 규칙 (이식·대체 근거)

| 기존 위치 | 규칙 | 새 위치 | 처리 |
|---|---|---|---|
| lib/verygoodtour-register-api-detail.ts:63 | 편명 정규화 [A-Z]{2}만 | lib/parse2/verygoodtour/flights-text.ts TOKEN_RE | 7C·5J·LJ 등 숫자 섞인 코드 허용으로 확장 |
| lib/verygoodtour-register-api-detail.ts:86 (enrichVerygoodFlightNosFromScheduleText) | 요약 시각 HH:MM 옆 편명 | flights-text.ts verygoodTokenSideByDay 0) 시각 일치 | 그대로 이식 + 기존 테스트 사례 이식(parse.test.ts 마지막) |
| lib/verygoodtour-register-api-detail.ts:120 | hero 괄호 편명 [A-Z]{2} | flights-text.ts 토큰(대괄호·괄호 무관) | 확장 |
| lib/verygoodtour-register-api-detail.ts:44 | inout 블록 시각·공항 | flights-text.ts parseVerygoodSummaryFlights | 같은 요약 블록(한국출발/한국도착) 재해석 |
| (기존 없음) | 첫 편명=가는편 가정 | 일차 날짜로 방향(자정 넘김 보정), 열차 토큰 제외 | CPP4007-2611268L6·APP1982-261125BX35 오판 수정 |
| lib/verygoodtour-procode-detail-meta.ts:66 | productJson.price 성인가만 | lib/verygoodtour-tier-prices-text.ts (운영 수집에도 적용) | 유아·아동가 빈칸 원인 수정 |
| lib/upsert-product-departures-verygoodtour.ts:321 | 아동가 비면 성인가로 채움 | parse.ts: 표 없는 출발일 아동=성인이면 AMBIGUOUS_IN_RAW | 기존 동작은 안 바꿈(가격 표시 영향 → 봉실장 결정 필요) |
| register-pre-photo-self-heal.ts:1986 | 일차 설명 합성 | parse.ts dayBodies: 원문 N일차 구간 사용, 합성문은 RAW_NOT_STORED | 판정만 |

## 인벤토리 dest 별 항목 수(기존 파일 → 새 모듈 계획). 이번 PR 구현 파일: parse.ts(departures·schedule·places·meta 판정), flights-text.ts(flights)

### lib/parse2/verygoodtour/schedule.ts — 918
- lib/verygoodtour-schedule-description-polish.ts: 469
- lib/verygoodtour-hotel-info-ssot.ts: 68
- lib/verygoodtour-schedule-blocks-from-paste.ts: 58
- lib/verygoodtour-register-api-schedule.ts: 56
- lib/day-hotel-plans-verygoodtour.ts: 53
- lib/verygoodtour-paste-normalize-for-register-verygoodtour.ts: 52
- lib/verygoodtour-register-schedule-item-parse.ts: 38
- lib/upsert-itinerary-days-verygoodtour.ts: 28
- lib/verygoodtour-itinerary-collector.ts: 18
- lib/parse-and-register-verygoodtour-schedule.ts: 17
- scripts/calendar_e2e_scraper_verygoodtour/calendar_price_scraper.py: 12
- lib/verygoodtour-schedule-image-keyword.ts: 10
- lib/verygoodtour-register-detail-collect.ts: 9
- lib/register-facts/verygoodtour.ts: 8
- lib/optional-tour-row-gate-verygoodtour.ts: 5
- lib/verygoodtour-register-destination-from-paste.ts: 5
- scripts/calendar_e2e_scraper_verygoodtour/scraper.py: 5
- lib/verygoodtour-listing-title-from-paste.ts: 2
- lib/verygoodtour-price-recheck-meta.ts: 2
- lib/verygoodtour-register-flow.ts: 2
- lib/register-llm-schema-verygoodtour.ts: 1

### lib/parse2/verygoodtour/departures.ts — 786
- lib/register-verygoodtour-price.ts: 185
- lib/price-promotion-verygoodtour.ts: 99
- lib/upsert-product-departures-verygoodtour.ts: 89
- scripts/calendar_e2e_scraper_verygoodtour/calendar_price_scraper.py: 85
- lib/verygoodtour-departures.ts: 64
- lib/product-departure-to-price-rows-verygoodtour.ts: 45
- lib/verygoodtour-calendar-hxr.ts: 40
- lib/departure-option-verygoodtour.ts: 32
- lib/verygoodtour-synthetic-departure-verygoodtour.ts: 26
- scripts/calendar_e2e_scraper_verygoodtour/scraper.py: 25
- lib/verygoodtour-price-collect.ts: 15
- lib/structured-tour-signals-verygoodtour.ts: 14
- lib/verygoodtour-price-recheck-meta.ts: 14
- lib/verygoodtour-register-api-detail.ts: 10
- lib/verygoodtour-register-flow.ts: 10
- scripts/calendar_e2e_scraper_verygoodtour/utils.py: 8
- lib/verygoodtour-procode-detail-meta.ts: 7
- lib/verygoodtour-hotel-info-ssot.ts: 6
- lib/verygoodtour-register-api-price-inject.ts: 6
- lib/verygoodtour-sweep.ts: 3
- lib/verygoodtour-register-api-parse.ts: 2
- lib/register-llm-schema-verygoodtour.ts: 1

### lib/parse2/verygoodtour/collect.ts — 766
- scripts/calendar_e2e_scraper_verygoodtour/calendar_price_scraper.py: 169
- lib/verygoodtour-register-api-detail.ts: 141
- scripts/listing_discover_verygoodtour/main.py: 86
- lib/verygoodtour-register-detail-collect.ts: 57
- scripts/calendar_e2e_scraper_verygoodtour/scraper.py: 50
- lib/verygoodtour-price-collect.ts: 47
- scripts/calendar_e2e_scraper_verygoodtour/config.py: 40
- lib/verygoodtour-calendar-hxr.ts: 38
- lib/verygoodtour-sweep.ts: 33
- lib/register-listing-discover-verygoodtour.ts: 22
- lib/verygoodtour-detail-url-health.ts: 19
- scripts/calendar_e2e_scraper_verygoodtour/utils.py: 13
- lib/verygoodtour-listing-title-from-paste.ts: 8
- scripts/calendar_e2e_scraper_verygoodtour/main.py: 7
- lib/register-facts/verygoodtour.ts: 6
- lib/verygoodtour-schedule-description-polish.ts: 5
- lib/instrumentation-verygoodtour-sweep-cron.ts: 4
- lib/verygoodtour-itinerary-collector.ts: 4
- lib/verygoodtour-procode-detail-meta.ts: 4
- lib/verygoodtour-departures.ts: 3
- lib/verygoodtour-hotel-info-ssot.ts: 3
- lib/verygoodtour-price-recheck-meta.ts: 2
- lib/verygoodtour-register-api-parse.ts: 2
- lib/parse-and-register-verygoodtour-handler.ts: 1
- scripts/calendar_e2e_scraper_verygoodtour/__init__.py: 1
- scripts/listing_discover_verygoodtour/__init__.py: 1

### lib/parse2/verygoodtour/meta.ts — 708
- lib/structured-tour-signals-verygoodtour.ts: 169
- lib/verygoodtour-register-flow.ts: 163
- lib/optional-tour-row-gate-verygoodtour.ts: 103
- lib/register-llm-blocks-verygoodtour.ts: 63
- lib/register-verygoodtour-shopping.ts: 61
- lib/verygoodtour-listing-title-from-paste.ts: 37
- lib/extract-highlight-verygoodtour.ts: 33
- lib/verygoodtour-procode-detail-meta.ts: 20
- lib/verygoodtour-paste-normalize-for-register-verygoodtour.ts: 18
- lib/verygoodtour-register-api-parse.ts: 18
- lib/register-facts/verygoodtour.ts: 14
- lib/register-llm-schema-verygoodtour.ts: 7
- lib/register-parse-verygoodtour.ts: 2

### lib/parse2/verygoodtour/places.ts — 458
- lib/verygoodtour-schedule-image-keyword.ts: 179
- lib/verygoodtour-schedule-description-polish.ts: 117
- lib/verygoodtour-register-api-schedule.ts: 70
- lib/verygoodtour-register-destination-from-paste.ts: 58
- lib/verygoodtour-listing-title-from-paste.ts: 34

### (그대로 둠) lib/register-from-llm-verygoodtour.ts — 439
- lib/register-from-llm-verygoodtour.ts: 439

### lib/parse2/verygoodtour/flights.ts — 327
- lib/register-flight-evidence-supplier-verygoodtour.ts: 140
- lib/flight-manual-correction-verygoodtour.ts: 62
- lib/flight-parser-verygoodtour.ts: 53
- lib/verygoodtour-register-api-detail.ts: 51
- lib/verygoodtour-schedule-description-polish.ts: 4
- scripts/calendar_e2e_scraper_verygoodtour/calendar_price_scraper.py: 4
- lib/register-facts/verygoodtour.ts: 3
- lib/admin-register-verification-meta-verygoodtour.ts: 2
- lib/verygoodtour-calendar-hxr.ts: 2
- lib/verygoodtour-departures.ts: 2
- lib/verygoodtour-listing-title-from-paste.ts: 2
- lib/register-llm-schema-verygoodtour.ts: 1
- lib/verygoodtour-register-api-parse.ts: 1

### (그대로 둠) lib/detail-body-parser-utils-verygoodtour.ts — 213
- lib/detail-body-parser-utils-verygoodtour.ts: 213

### lib/parse2/verygoodtour/__tests__ — 150
- tests/verygoodtour-schedule-image-keyword.test.ts: 23
- scripts/verify-register-verygoodtour-app0671-260628-live-gate.ts: 21
- scripts/qa-verygoodtour-preview-smoke.ts: 14
- scripts/verify-verygoodtour-listing-title-from-paste.ts: 13
- scripts/verify-verygoodtour-excluded-addon.ts: 12
- scripts/verify-verygoodtour-lib-ssot.ts: 9
- scripts/verify-verygoodtour-register-ssot-freeze.ts: 9
- scripts/verify-verygoodtour-e2e-expired-url-guard.ts: 8
- lib/verygoodtour-calendar-hxr.test.ts: 5
- scripts/verify-verygoodtour-paste-llm-once.ts: 4
- lib/verygoodtour-detail-url-health.test.ts: 4
- lib/verygoodtour-hotel-info-ssot.test.ts: 4
- lib/verygoodtour-register-destination-from-paste.test.ts: 4
- lib/verygoodtour-register-detail-collect.test.ts: 4
- lib/verygoodtour-sweep.test.ts: 4
- tests/verygoodtour-schedule-title-region.test.ts: 4
- lib/verygoodtour-procode-detail-meta.test.ts: 2
- lib/verygoodtour-register-api-detail.test.ts: 2
- lib/verygoodtour-register-schedule-meal-extract.test.ts: 2
- scripts/test-highlight-extract-verygoodtour.ts: 1
- lib/verygoodtour-price-collect.test.ts: 1

### (그대로 둠) lib/register-schedule-extract-verygoodtour.ts — 89
- lib/register-schedule-extract-verygoodtour.ts: 89

### (그대로 둠) lib/review-policy-verygoodtour.ts — 88
- lib/review-policy-verygoodtour.ts: 88

### (그대로 둠) lib/register-input-unstructured-body-verygoodtour.ts — 74
- lib/register-input-unstructured-body-verygoodtour.ts: 74

### (그대로 둠) lib/register-verygoodtour-basic.ts — 66
- lib/register-verygoodtour-basic.ts: 66

### (그대로 둠) scripts/backfill-verygoodtour-image-keywords.ts — 62
- scripts/backfill-verygoodtour-image-keywords.ts: 62

### (그대로 둠) lib/register-verygoodtour-options.ts — 59
- lib/register-verygoodtour-options.ts: 59

### (그대로 둠) lib/flight-verygood-public-display.ts — 55
- lib/flight-verygood-public-display.ts: 55

### lib/parse2/verygoodtour/target.ts — 51
- lib/verygoodtour-schedule-image-keyword.ts: 30
- lib/verygoodtour-departures.ts: 11
- lib/verygoodtour-register-detail-collect.ts: 7
- lib/verygoodtour-schedule-description-polish.ts: 3

### (그대로 둠) lib/llm-extract-highlight-verygoodtour.ts — 49
- lib/llm-extract-highlight-verygoodtour.ts: 49

### (그대로 둠) lib/public-consumption-verygoodtour.ts — 45
- lib/public-consumption-verygoodtour.ts: 45

### (그대로 둠) lib/verygood-public-product-detail-patch.ts — 40
- lib/verygood-public-product-detail-patch.ts: 40

### (그대로 둠) lib/must-know-trip-readiness-pipe-verygoodtour.ts — 39
- lib/must-know-trip-readiness-pipe-verygoodtour.ts: 39

### (그대로 둠) lib/register-correction-types-verygoodtour.ts — 39
- lib/register-correction-types-verygoodtour.ts: 39

### lib/parse2/verygoodtour/validate.ts — 38
- lib/admin-register-verification-meta-verygoodtour.ts: 38

### (그대로 둠) lib/register-correction-preview-verygoodtour.ts — 38
- lib/register-correction-preview-verygoodtour.ts: 38

### (그대로 둠) lib/hotel-table-parser-verygoodtour.ts — 34
- lib/hotel-table-parser-verygoodtour.ts: 34

### (그대로 둠) lib/verygoodtour-schedule-recovery-clip.ts — 30
- lib/verygoodtour-schedule-recovery-clip.ts: 30

### (그대로 둠) scripts/run-verygoodtour-horizon-hxr-coverage.ts — 30
- scripts/run-verygoodtour-horizon-hxr-coverage.ts: 30

### (그대로 둠) lib/register-preview-ssot-verygoodtour.ts — 29
- lib/register-preview-ssot-verygoodtour.ts: 29

### (그대로 둠) lib/register-admin-analysis-store-verygoodtour.ts — 28
- lib/register-admin-analysis-store-verygoodtour.ts: 28

### (그대로 둠) lib/verygood/verygood-selected-row-trip-display.ts — 24
- lib/verygood/verygood-selected-row-trip-display.ts: 24

### (그대로 둠) scripts/run-verygoodtour-horizon-sweep-oneshot.ts — 23
- scripts/run-verygoodtour-horizon-sweep-oneshot.ts: 23

### (그대로 둠) lib/register-admin-retention-verygoodtour.ts — 19
- lib/register-admin-retention-verygoodtour.ts: 19

### (그대로 둠) lib/verygood/verygood-excluded-display-buckets.ts — 18
- lib/verygood/verygood-excluded-display-buckets.ts: 18

### (그대로 둠) lib/verygoodtour-schedule-description-trace.ts — 18
- lib/verygoodtour-schedule-description-trace.ts: 18

### (그대로 둠) lib/register-admin-audit-status-verygoodtour.ts — 17
- lib/register-admin-audit-status-verygoodtour.ts: 17

### (그대로 둠) lib/verygoodtour-register-schedule-collect.ts — 17
- lib/verygoodtour-register-schedule-collect.ts: 17

### (그대로 둠) lib/flight-preferred-legs-verygoodtour-blocks.ts — 15
- lib/flight-preferred-legs-verygoodtour-blocks.ts: 15

### (그대로 둠) lib/register-admin-core-verygoodtour.ts — 15
- lib/register-admin-core-verygoodtour.ts: 15

### (그대로 둠) lib/detail-body-parser-verygoodtour.ts — 14
- lib/detail-body-parser-verygoodtour.ts: 14

### (그대로 둠) lib/flight-verygoodtour-pipe-leg.ts — 14
- lib/flight-verygoodtour-pipe-leg.ts: 14

### (그대로 둠) lib/verygood/verygood-public-default-departure.ts — 14
- lib/verygood/verygood-public-default-departure.ts: 14

### (그대로 둠) scripts/run-verygoodtour-url-health-inventory.ts — 14
- scripts/run-verygoodtour-url-health-inventory.ts: 14

### (그대로 둠) lib/register-admin-input-persist-verygoodtour.ts — 12
- lib/register-admin-input-persist-verygoodtour.ts: 12

### (그대로 둠) lib/register-facts/detail-parity-metrics-verygoodtour.ts — 12
- lib/register-facts/detail-parity-metrics-verygoodtour.ts: 12

### (그대로 둠) lib/verygood/verygood-airtel-public-price.ts — 12
- lib/verygood/verygood-airtel-public-price.ts: 12

### (그대로 둠) lib/hotel-parser-verygoodtour.ts — 11
- lib/hotel-parser-verygoodtour.ts: 11

### (그대로 둠) lib/register-preview-content-fingerprint-verygoodtour.ts — 11
- lib/register-preview-content-fingerprint-verygoodtour.ts: 11

### (그대로 둠) lib/register-admin-input-digest-verygoodtour.ts — 8
- lib/register-admin-input-digest-verygoodtour.ts: 8

### (그대로 둠) lib/register-flight-verygoodtour.ts — 8
- lib/register-flight-verygoodtour.ts: 8

### (그대로 둠) lib/register-preview-payload-verygoodtour.ts — 7
- lib/register-preview-payload-verygoodtour.ts: 7

### (그대로 둠) app/api/travel/parse-and-register-verygoodtour/route.ts — 6
- app/api/travel/parse-and-register-verygoodtour/route.ts: 6

### (그대로 둠) lib/register-admin-confirm-reuse-verygoodtour.ts — 6
- lib/register-admin-confirm-reuse-verygoodtour.ts: 6

### (그대로 둠) scripts/run-verygoodtour-sweep-expired-cleanup.ts — 6
- scripts/run-verygoodtour-sweep-expired-cleanup.ts: 6

### (그대로 둠) lib/verygood/verygood-airtel-public-price.test.ts — 5
- lib/verygood/verygood-airtel-public-price.test.ts: 5

### (그대로 둠) lib/register-input-parse-verygoodtour.ts — 4
- lib/register-input-parse-verygoodtour.ts: 4

### lib/parse2/common/__tests__, lib/parse2/verygoodtour/__tests__ — 2
- lib/verygoodtour-register-schedule-flight-no.test.ts: 2

### (그대로 둠) lib/register-verygoodtour-flight.ts — 1
- lib/register-verygoodtour-flight.ts: 1

### (그대로 둠) scripts/calendar_e2e_scraper_verygoodtour/requirements.txt — 1
- scripts/calendar_e2e_scraper_verygoodtour/requirements.txt: 1
