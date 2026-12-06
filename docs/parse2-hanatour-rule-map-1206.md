# 하나투어 규칙 인벤토리 대응 (parse2 PR, 2026-12-07)

하나투어 규칙 항목 7,505개(parser-rules.json). 이 PR 은 기존 코드를 지우거나 바꾸지 않는다 → 어디에도 안 감 0. 새 파서(lib/parse2/hanatour/parse.ts)와 공통 저장분 해석(lib/parse2/common/stored.ts)은 운영 미연결이라 기존 규칙은 전부 지금 자리에서 계속 돈다.

저장 원문 확인(DB SELECT 12-06 23:5x): 하나투어 gw API 원문 JSON 은 저장되지 않는다(rawMeta 키 = structuredSignals·pricePromotion·prePhoto·healSnapshots·placeNameSpellingReview 등). 새 파서는 저장된 것만 읽는다 — ProductDeparture, Product.schedule(supplierOriginal), ItineraryDay, structuredSignals.priceTableRawText(등록 시 달력 앞 24행 원문 줄)·flightStructured·flightManualCorrection·routeRaw.

## 새 파서가 대신 판정하는 기존 규칙 (이식·대체 근거)

| 기존 위치 | 규칙 | 새 위치 | 처리 |
|---|---|---|---|
| lib/register-facts-to-paste-text.ts:69-95 | 달력 행 → '출발일 가격' 원문 줄(앞 24행) | parse.ts parseHanatourPriceRowsText | 역해석. 원문 줄이 있는 날짜는 아동·유아를 원문 값으로 |
| lib/upsert-product-departures-hanatour.ts:302-306 | 아동가 없으면 성인가로 채움 | parse.ts departuresToSpec | 원문 줄 없는 날짜의 저장 아동=성인 → AMBIGUOUS_IN_RAW(대입값 구분 불가). 기존 동작은 안 바꿈 |
| lib/upsert-product-departures-hanatour.ts:308 | 유아 0 = 미전달, 기존값 유지 | parse.ts | 원문 줄 0원 → NOT_IN_RAW('원문 유아 0원'), 저장 없음 → RAW_NOT_STORED |
| lib/upsert-product-departures-hanatour.ts:297 · lib/product-adult-only-2030.ts:33 | 2030 성인 전용 = 아동·유아 슬롯 비움 | parse.ts | 원문 줄 값은 원문 그대로, 원문 줄 없는 날짜만 NOT_TARGET_OTHER |
| lib/product-departure-to-price-rows-hanatour.ts:44-66 | 달력 아동=성인이면 본문 표 아동 슬롯으로 덮음 | parse.ts (판정만) | 저장 아동=유아 → AMBIGUOUS_IN_RAW, 원문 줄과 대조해 불일치 집계(아래 '판단 필요') |
| lib/register-facts/product-kind.ts:55-71 | 코드 3번째 글자 X = 현지투어 | parse.ts isHanatourLocalTourCode | 항공 구간 없음 → LOCAL_DEPARTURE(빈칸 아님) |
| lib/register-facts/hanatour-register-fact-flights.ts:59-80 | pkgAirSeqList → flightStructured | common/stored.ts storedFlightsToSpec | 저장 flightStructured 를 그대로 구간으로. 관리자 final(flightManualCorrection) 우선 |
| (기존 없음) | 원문 편명이 있는데 구간이 빔 | common/stored.ts storedFlightTokens | routeRaw·일정 문장 편명 토큰 대조 → RAW_HAS_VALUE_PARSED_EMPTY(fail) |
| (기존 없음) | 상품코드 7~12 = 출발일 | parse.ts hanatourCodeDepartureDate | 항공 가는편 날짜와 대조(147 중 불일치 0) |
| lib/register-ingest-reject-domestic-korea.ts:179 detectDomesticKoreaProduct | 국내 상품 공통 판정(AK… 코드·국내 구간·제목) | common/stored.ts storedTarget | 그대로 호출 → NOT_TARGET_DOMESTIC |
| lib/register-schedule-day-summary-finalize.ts:169·271-272·294-296·320-327·432 · register-pre-photo-self-heal.ts:1986 | 일차 요약 틀 문장 합성 | common/stored.ts isComposedScheduleBody | 합성문 본문 → RAW_NOT_STORED(공급사 본문 아님) |
| scripts/parser_check.py(기존 판정) days·place·flight span | 기간=일정 일차, 중간 일차 장소, 가는~오는 간격 N-2..N | lib/parse2/common/check.ts + stored.ts storedDayCount·flightSpanConsistent | 같은 기준(147 중 span 불일치 0) |

## 이식한 기존 테스트 사례

| 기존 사례 | 새 테스트 |
|---|---|
| lib/register-facts/hanatour-register-fact-flights.test.ts 'pkgAirSeqList → fact legs → flightStructured with both flightNos' | parse.test.ts '이식(fact-flights)' — 같은 입력을 새 파서까지 통과, 가는편 7C2501·오는편 7C2502·코드 출발일 일치 |
| lib/product-departure-to-price-rows-hanatour.enrich.test.ts 'does not overwrite distinct per-departure child tiers' | parse.test.ts 'ARP201…' — 원문 줄 아동가가 저장 덮어쓴 값보다 우선 |
| scripts/verify-hanatour-basic-info-register-fields.ts SAMPLE '기본상품 성인 1,000,000원 아동 900,000원 유아 100,000원' 형식 | parse.test.ts '원문 줄 해석' |
| parser_check.py 기존 판정 14건 fail(항공 13·가격 3) | parse.test.ts APX721(LOCAL_DEPARTURE)·JTP159(RAW_NOT_STORED·NO_FUTURE_DEPARTURE)·'모든 칸이 값 또는 사유' |
나머지 기존 사례(일정 이미지 키워드 61·2030 일정 20·API 요청 본문 15·상세 수집 13 등)는 새 파서 판정 칸(출발일·대상·일차·항공·장소)이 아닌 수집·이미지·표시 규칙이라 기존 테스트 파일이 그대로 지킨다.

## 판단 필요 (코드 안 바꿈)
- 아동가 = 유아가 저장(14상품, 원문 줄 대조 254행 불일치): 원문 줄은 '아동 = 성인'(예 ARP201261225TWA 2026-12-24 성인 899,000·아동 899,000·유아 150,000)인데 DB 아동 150,000(=유아).
  코드 경로: lib/register-hanatour-price.ts:228-242 dedupeConsecutiveNums 가 '성인 899,000원 아동 899,000원' 같은 연속 같은 금액을 하나로 줄여 seq=[성인, 유아] → :255-257 childPrice=유아가 → 본문 표(productPriceTable.childExtraBedPrice=150,000) → lib/product-departure-to-price-rows-hanatour.ts:62-64 가 달력 아동=성인인 출발일 아동가를 그 값으로 덮음.
  대상: ARP201261225TWA JOX71026120200F JKX71026120100W AVX70326112600F CSX77026120100B HCZ114261129ACA AVP308261204VNE HCX74926121000A HCZ112270419ACZ APX72126120200B APX72126120300D AVU308261205VJB EEX71326120600M SSP141270130EKR.
  가격 값이 바뀌는 수정이라 이번 PR 에 넣지 않음 → 봉실장 결정 필요.
- AKP616261212003(철원 당일): travelScope=overseas 로 저장된 국내 상품이 등록대기에 있음(12-01 국내 차단 게이트 이전 인입). 새 판정 NOT_TARGET_DOMESTIC.

## 12-07 전수 확인 (사장님 00:17 "한 공급사의 상품 내용을 다 가져오는 것 확인, 그중 하나만 출발일별 가격")
대상: 저장 원문이 있는 하나투어 상품 전부 348개(등록대기 147·등록 183·사진대기 18, 거절 8 제외), DB SELECT 만, 공급사 호출 없음. **fail 0, 값도 사유도 없는 칸 0.**
칸별 ok/사유 전체 표: `/workspace/live/parser-fix-1206/hanatour-census.md`. 요지:
- 출발일 12,815행: 성인 ok 12,815 · 아동 ok 10,791 / AMBIGUOUS 1,274 / 2030 성인전용 584 / 미저장 152 / 원문 0원 14 · 유아 ok 10,961 / 미저장 812 / 2030 584 / 원문 0원 458 · 상태 ok 12,759 / 없음 56
- 상품: 일수·박수 348 ok, 출발일 ok 327 / NO_FUTURE 20 / 미저장 1, 항공 ok 331 / 현지투어 14 / 미저장 3, 대상 국내 1
- 일차 1,845: 제목 ok 1,779 / AMBIGUOUS 63(원문 items 에 없는 경로형 제목) · 본문 원문 407 / 합성문 RAW_NOT_STORED 1,429 · 식사 ok 458 / 포함·불포함 미저장 1,347 · 호텔 ok 1,838
전수에서 고친 것: AVP241260605VNB 가는편 편명 빈칸(fail) → 같은 구간 원문 줄 'VN0409' 읽음(stored.ts legOf rawLineNo), 날짜 '(금)' 요일 괄호 정리.

## 12-07 출발일별 가격 라이브 1상품 대조 (HCZ112270419ACZ, 미래 출발 7일)
- 요청 3건(getPkgProdInfo·getPkgProdLst 2027-04·getPkgProdItnrInfo), 00:22 KST, 동시 1·고정 UA·간격 4~7초, 막힘 신호 0, DB 쓰기 0. 응답 원문 `/workspace/live/parser-fix-1206/live1/hanatour-HCZ112270419ACZ/`
- 출발일 7개 × 성인·아동·유아·상태: **차이 0** (원문 성인 29,500,000·아동 29,500,000·유아 2,950,000). DB 아동가는 2,950,000(=유아, 위 '판단 필요' 경로)인데 새 파서는 원문 줄 값 29,500,000 을 읽어 라이브와 일치.
- 일차 9개: 장소·호텔 차이 0. 대조에서 고친 것: 8일차 저장 제목이 1일차 밴쿠버 일정 복사(원문 8일차 = 캘거리 출발·기내박) → AMBIGUOUS_IN_RAW, 식사 '조식'(원문 '조식 불포함') → 포함·불포함 미저장 RAW_NOT_STORED. 항공 가는편 AC0064 2027-04-19 18:05·오는편 AC0063 2027-04-27 16:25 일치. 일수 9 일치.

## 전수 집계 (parser-rules.json hanatour 7505개)

- 옮김 6324 · 그대로 둠 1181 · **어디에도 안 감 0**
- 규칙별 전체 표(파일:줄·종류·본문·새 위치·그대로 둠 근거·커밋): `/workspace/live/parser-fix-1206/hanatour-rule-map.csv` (7505행)
- 이 PR 은 기존 코드를 지우거나 바꾸지 않는다 → 기존 규칙은 전부 지금 자리에서 계속 돈다(새 파서는 운영 미연결, 판정·비교용).

### 그대로 둠 근거별

- 자동 수집·등록 진입점 12곳(inv/reach.json entries)에서 import 그래프로 도달 안 함 — 관리자 붙여넣기(LLM) 등록 경로 전용. 같은 판정이 자동 경로에 필요하면 2단계에서 새 모듈로 복사: 815
- 관리자 등록 스택(붙여넣기 digest·미리보기·교정)·공개 표시 — 자동 경로도 공유 register-flow를 거쳐 import하지만 값 파싱이 아니라 저장·표시·검토 단계. 새 파서 출력(공통 규격)을 받는 소비자라 위치 유지, 2단계에서 입력 연결만 바꿈: 271
- 운영자가 손으로 돌리는 1회성/점검 스크립트(scripts/) — 자동 수집·파싱 경로가 import 하지 않음(inv/reach.json). 새 파서 완성 뒤 사장님 확인 받아 정리: 86
- 관리자 붙여넣기 등록 API 진입점 — 자동 수집 경로 아님. 새 파서 출력 규격을 받도록 2단계에서 연결만 바꿈: 9

### 새 위치(dest)별 항목 수 · 기존 파일별

#### lib/parse2/hanatour/collect.ts — 1314
- scripts/calendar_e2e_scraper_hanatour/scraper.py: 356
- scripts/calendar_e2e_scraper_hanatour/utils.py: 259
- lib/hanatour-register-api-detail.ts: 130
- lib/hanatour-departures.ts: 98
- scripts/listing_discover_hanatour/main.py: 93
- lib/hanatour-register-detail-collect.ts: 63
- scripts/calendar_e2e_scraper_hanatour/calendar_price_scraper.py: 46
- scripts/calendar_e2e_scraper_hanatour/config.py: 45
- scripts/calendar_e2e_scraper_hanatour/main.py: 44
- lib/hanatour-sweep.ts: 32
- lib/hanatour-register-schedule-2030.ts: 31
- lib/hanatour-schedule-image-keyword.ts: 28
- lib/register-listing-discover-hanatour.ts: 27
- lib/register-facts/hanatour.ts: 22
- lib/hanatour-price-collect.ts: 15
- lib/hanatour-api-departures.ts: 12
- lib/instrumentation-hanatour-sweep-cron.ts: 4
- scripts/calendar_e2e_scraper_hanatour/__init__.py: 4
- lib/hanatour-price-recheck-meta.ts: 2
- lib/parse-and-register-hanatour-handler.ts: 2
- scripts/listing_discover_hanatour/__init__.py: 1

#### lib/parse2/hanatour/schedule.ts — 1139
- lib/parse-and-register-hanatour-schedule.ts: 525
- lib/hanatour-register-api-detail.ts: 131
- lib/hanatour-schedule-card-day-kind.ts: 76
- lib/hanatour-register-schedule-2030.ts: 75
- lib/hanatour-schedule-section-by-day.ts: 55
- lib/day-hotel-plans-hanatour.ts: 53
- lib/detail-body-parser-hanatour.ts: 45
- lib/upsert-itinerary-days-hanatour.ts: 36
- lib/hotel-parser-hanatour.ts: 34
- lib/hotel-table-parser-hanatour.ts: 34
- lib/hanatour-schedule-image-keyword.ts: 20
- lib/hanatour-api-departures.ts: 16
- lib/hanatour-register-detail-collect.ts: 15
- lib/hanatour-register-destination-from-paste.ts: 7
- lib/optional-tour-row-gate-hanatour.ts: 5
- scripts/calendar_e2e_scraper_hanatour/scraper.py: 3
- lib/flight-parser-hanatour.ts: 2
- lib/hanatour-price-recheck-meta.ts: 2
- lib/hanatour-register-flow.ts: 2
- lib/must-know-trip-readiness-pipe-hanatour.ts: 2
- lib/register-llm-schema-hanatour.ts: 1

#### lib/parse2/hanatour/places.ts — 982
- lib/parse-and-register-hanatour-schedule.ts: 367
- lib/hanatour-schedule-image-keyword.ts: 330
- lib/hanatour-register-schedule-2030.ts: 164
- lib/hanatour-register-destination-from-paste.ts: 56
- lib/hanatour-register-api-detail.ts: 36
- lib/hotel-parser-hanatour.ts: 16
- lib/hanatour-origin-code-from-paste.ts: 9
- lib/hanatour-register-detail-collect.ts: 4

#### lib/parse2/hanatour/departures.ts — 936
- lib/register-hanatour-price.ts: 257
- lib/price-promotion-hanatour.ts: 99
- lib/hanatour-api-departures.ts: 94
- lib/hanatour-departures.ts: 87
- scripts/calendar_e2e_scraper_hanatour/scraper.py: 84
- lib/upsert-product-departures-hanatour.ts: 66
- lib/product-departure-to-price-rows-hanatour.ts: 62
- lib/departure-option-hanatour.ts: 32
- lib/hanatour-departure-flight-display.ts: 29
- lib/register-hanatour-confirm-fallback-prices.ts: 28
- lib/hanatour-basic-info-body-extract.ts: 19
- lib/hanatour-price-recheck-meta.ts: 14
- lib/hanatour-register-api-price-inject.ts: 12
- scripts/calendar_e2e_scraper_hanatour/utils.py: 11
- lib/hanatour-register-flow.ts: 10
- lib/hanatour-schedule-image-keyword.ts: 9
- lib/hanatour-sweep.ts: 7
- scripts/calendar_e2e_scraper_hanatour/calendar_price_scraper.py: 4
- lib/hanatour-schedule-section-by-day.ts: 3
- scripts/calendar_e2e_scraper_hanatour/main.py: 3
- lib/hanatour-register-api-parse.ts: 2
- lib/hanatour-register-schedule-2030.ts: 2
- lib/register-llm-schema-hanatour.ts: 1
- lib/register-parse-hanatour.ts: 1

#### lib/parse2/hanatour/meta.ts — 923
- lib/hanatour-basic-info-body-extract.ts: 186
- lib/hanatour-register-flow.ts: 162
- lib/detail-body-parser-hanatour.ts: 129
- lib/register-hanatour-shopping.ts: 117
- lib/optional-tour-row-gate-hanatour.ts: 113
- lib/extract-highlight-hanatour.ts: 75
- lib/register-llm-blocks-hanatour.ts: 63
- lib/must-know-trip-readiness-pipe-hanatour.ts: 20
- lib/hanatour-normalize.ts: 19
- lib/hanatour-register-api-parse.ts: 19
- lib/register-parse-hanatour.ts: 10
- lib/register-llm-schema-hanatour.ts: 7
- lib/register-facts/hanatour.ts: 3

#### lib/parse2/hanatour/flights.ts — 384
- lib/register-flight-evidence-supplier-hanatour.ts: 140
- lib/flight-parser-hanatour.ts: 65
- lib/flight-manual-correction-hanatour.ts: 62
- scripts/calendar_e2e_scraper_hanatour/scraper.py: 25
- lib/register-facts/hanatour-register-fact-flights.ts: 19
- lib/hanatour-flight-routing-meta.ts: 16
- lib/hanatour-schedule-image-keyword.ts: 13
- lib/hanatour-register-api-detail.ts: 12
- lib/hanatour-normalize.ts: 9
- scripts/calendar_e2e_scraper_hanatour/utils.py: 6
- lib/review-policy-hanatour.ts: 5
- lib/register-parse-hanatour.ts: 4
- lib/admin-register-verification-meta-hanatour.ts: 2
- lib/hanatour-product-meta-chips-patch.ts: 2
- lib/detail-body-parser-hanatour.ts: 1
- lib/hanatour-api-departures.ts: 1
- lib/hanatour-register-api-parse.ts: 1
- lib/register-llm-schema-hanatour.ts: 1

#### lib/parse2/hanatour/__tests__ — 326
- scripts/verify-hanatour-price-api-anchor-gate.ts: 42
- scripts/verify-register-hanatour-samples-live-gate.ts: 42
- tests/hanatour-schedule-image-keyword.test.ts: 23
- scripts/audit-hanatour-lib-inventory.ts: 22
- scripts/verify-hanatour-lib-ssot.ts: 21
- scripts/verify-hanatour-basic-info-register-fields.ts: 20
- scripts/verify-hanatour-e2e-seal.ts: 17
- lib/hanatour-api-departures.test.ts: 15
- tests/hanatour-schedule-image-keyword-prebuild.test.ts: 15
- scripts/verify-hanatour-flight-input-parse.ts: 14
- lib/hanatour-register-detail-collect.test.ts: 13
- scripts/verify-hanatour-variant-label-sync.ts: 10
- scripts/verify-register-hanatour-kk-live-gate.ts: 10
- lib/hanatour-schedule-image-keyword-landmark.test.ts: 10
- scripts/verify-hanatour-register-ssot-freeze.ts: 8
- scripts/verify-hanatour-europe-price-table.ts: 4
- lib/extract-highlight-hanatour.test.ts: 4
- scripts/verify-hanatour-paste-llm-once.ts: 3
- lib/hanatour-origin-code-from-paste.test.ts: 3
- lib/hanatour-price-collect.test.ts: 3
- lib/hanatour-schedule-card-day-kind.test.ts: 3
- lib/hanatour-sweep.test.ts: 3
- lib/optional-tour-row-gate-hanatour-name.test.ts: 3
- lib/product-departure-to-price-rows-hanatour.enrich.test.ts: 3
- scripts/verify-hanatour-fixture-atp207.ts: 2
- scripts/verify-hanatour-tab-shopping-five-col.ts: 2
- lib/hanatour-empty7-optional-day.test.ts: 2
- lib/hanatour-schedule-image-keyword-camino.test.ts: 2
- scripts/test-highlight-extract-hanatour.ts: 1
- scripts/verify-hanatour-api-collect.ts: 1
- scripts/verify-hanatour-departure-flight-display.ts: 1
- scripts/verify-manual-flight-hanatour.ts: 1
- lib/hanatour-schedule-image-keyword.test.ts: 1
- lib/register-facts/hanatour-register-fact-flights.test.ts: 1
- lib/register-parse-hanatour-reconcile.test.ts: 1

#### lib/parse2/hanatour/validate.ts — 121
- lib/review-policy-hanatour.ts: 83
- lib/admin-register-verification-meta-hanatour.ts: 38

#### lib/parse2/hanatour/target.ts — 77
- lib/hanatour-basic-info-body-extract.ts: 37
- lib/hanatour-schedule-image-keyword.ts: 18
- lib/parse-and-register-hanatour-schedule.ts: 14
- lib/hanatour-register-api-detail.ts: 6
- lib/register-hanatour-price.ts: 2

#### lib/parse2/hanatour/__tests__ (python 검증 → vitest 사례) — 59
- scripts/calendar_e2e_scraper_hanatour/verify_target_dates.py: 28
- scripts/calendar_e2e_scraper_hanatour/verify_exploration_range.py: 22
- scripts/calendar_e2e_scraper_hanatour/test_utils_airtel_same_product.py: 9

#### lib/parse2/hanatour/collect.ts (진입점은 그대로, 내부 호출만 교체) — 27
- app/api/admin/scheduler/hanatour-month-departures/route.ts: 22
- app/api/admin/hanatour/full-sync/route.ts: 5

#### lib/parse2/common/__tests__, lib/parse2/hanatour/__tests__ — 23
- lib/hanatour-register-schedule-2030.test.ts: 20
- tests/parse-and-register-hanatour-schedule-polish.test.ts: 3

#### lib/parse2/common/__tests__ — 10
- lib/register-schedule-hanatour-2030-app232-kw.test.ts: 8
- lib/register-public-image-hero-seo-hanatour-airtel.test.ts: 1
- tests/hanatour-schedule-image-keyword-portugal.test.ts: 1

#### lib/parse2/hanatour/__tests__ (python → vitest 사례) — 3
- scripts/calendar_e2e_scraper_hanatour/test_utils_airtel_same_product.py: 3

### 기존 테스트 사례 141개 (파일별)

기존 테스트 파일은 그대로 남아 CI 에서 계속 돈다. 새 파서 판정에 닿는 사례는 새 테스트로 옮김(위 "이식" 표).

- tests/hanatour-schedule-image-keyword.test.ts: 23
- lib/hanatour-register-schedule-2030.test.ts: 20
- lib/hanatour-api-departures.test.ts: 15
- tests/hanatour-schedule-image-keyword-prebuild.test.ts: 15
- lib/hanatour-register-detail-collect.test.ts: 13
- lib/hanatour-schedule-image-keyword-landmark.test.ts: 10
- lib/register-schedule-hanatour-2030-app232-kw.test.ts: 8
- lib/extract-highlight-hanatour.test.ts: 4
- lib/hanatour-origin-code-from-paste.test.ts: 3
- lib/hanatour-price-collect.test.ts: 3
- lib/hanatour-schedule-card-day-kind.test.ts: 3
- lib/hanatour-sweep.test.ts: 3
- lib/optional-tour-row-gate-hanatour-name.test.ts: 3
- lib/product-departure-to-price-rows-hanatour.enrich.test.ts: 3
- tests/parse-and-register-hanatour-schedule-polish.test.ts: 3
- scripts/calendar_e2e_scraper_hanatour/test_utils_airtel_same_product.py: 3
- lib/hanatour-empty7-optional-day.test.ts: 2
- lib/hanatour-schedule-image-keyword-camino.test.ts: 2
- lib/hanatour-schedule-image-keyword.test.ts: 1
- lib/register-facts/hanatour-register-fact-flights.test.ts: 1
- lib/register-parse-hanatour-reconcile.test.ts: 1
- lib/register-public-image-hero-seo-hanatour-airtel.test.ts: 1
- tests/hanatour-schedule-image-keyword-portugal.test.ts: 1
