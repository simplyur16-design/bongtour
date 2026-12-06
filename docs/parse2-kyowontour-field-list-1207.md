# 교원이지(kyowontour) 칸 목록 — 기존 파서·등록 코드가 저장하던 칸 + 등록 상품 DB 채움 비율 (2026-12-07)

사장님 지시(봉실장 전달): 새 파서가 기존에 가져오던 칸을 하나도 잃지 않는지 보려고, **기존 코드가 저장하던 칸 전부(file:line)** 와 **지금 DB에 값이 있는 칸**을 먼저 적는다.
등록 상품 DB는 이 표를 만들 때만 SELECT로 읽었다(교원 등록 33건: 일차 216행, 출발일 3,966행). 등록 상품은 새 파서 대조에 쓰지 않는다. 쓰기 0.
공급사 사진 주소: 새 파서·러너에서 가져오거나 저장한 건 0(러너가 저장 직전에 지운다).

## 0. 현황 요약

- 교원 상품: 등록 33, 반려 3, **등록 대기 0**. 반려 3건의 `rawMeta`도 `pricePromotion`·`structuredSignals`뿐이라 **저장된 상세 원문이 없다**(노랑·모두·참좋은과 달리 저장 원문 기반 census 불가) → 원문 러너 PR(`parse2-recollect-1207-kyowontour-content`)로 먼저 받는다.
- 교원 원문은 두 갈래다: ① `goodsEventDetail` 상세 HTML(hidden 필드·좌석·최소 출발 인원·항공), ② `POST /goods/tourEventTabData`의 JSON 탭(`goodsEvtTab_1` 핵심·포함/불포함·예약 안내, `_2` 일정·식사·미팅, `_3` 예약안내, `_7` 선택관광·쇼핑). 출발일별 가격은 `POST /goods/differentDepartDate`(6자 masterCode 기준).
- 새 파서 `lib/parse2/kyowontour/content.ts`는 이 PR에서는 **뼈대**만(원문이 온 뒤 채움). 읽기 함수는 기존 `lib/kyowontour-tour-event-tab-data.ts`의 것을 그대로 쓴다.

## 1. 기존 코드가 저장하던 칸 (file:line)

### 1-1. 상품 단위 — 상세 HTML
| 칸 | 어디서 읽나 | 어디에 저장하나 | DB 채움(33건) |
|---|---|---|---|
| 상품명 | `lib/kyowontour-register-api-detail.ts:41` `extractKyowontourProductTitleFromDetailHtml` → `lib/kyowontour-register-detail-collect.ts:49-56` | Product.title | 33 |
| 남은 좌석 | `kyowontour-register-api-detail.ts:103-` `parseKyowontourRemainingSeatsFromDetailHtml` → `detail-collect.ts:58-70` | (등록 입력) remainingSeatsCount | 출발일 seatCount 3,420/3,966(86%) |
| 최소 출발 인원 | 같은 함수(`최소 출발 인원`) → `detail-collect.ts:58-70` | Product.minimumDepartureCount | **0**/33 (코드는 읽는데 DB 빈칸 — 원인 미확정, 원문이 와야 확인) |
| 현재 예약 인원 | 같은 함수(`예약 N명`) | Product.currentBookedCount | **0**/33 |
| 항공(항공사·편명·시간) | `kyowontour-register-api-detail.ts:140` `buildKyowontourFlightStructuredFromDetailHtml`(+`flight-parser-kyowontour.ts`, `flight-kyowontour-blocks.ts`) → `detail-collect.ts:72-77` | flightAdminJson 등 | flightAdminJson **0**/33, 항공사 airline 16/33, 출발일 outboundFlightNo **0**/3,966 |

### 1-2. 상품 단위 — tabData 탭 JSON
| 칸 | 어디서 읽나 (`lib/kyowontour-tour-event-tab-data.ts`) | 어디에 저장하나 (`lib/kyowontour-register-tab-data-collect.ts`) | DB 채움(33건) |
|---|---|---|---|
| 포함 목록 | `:474-` `parseKyowontourCoreTabDetail` (type 2 `etc3`) | `:143-` includedItems/includedText | 33 |
| 불포함 목록 | 같은 함수 (type 2 `etc4`) | excludedItems/excludedText | 33 |
| 1인실 추가요금(원문·금액) | `:431` `parseKyowontourSingleRoomKrw`, `:446` `applyKyowontourExcludedFeeHints` | `tab-data-collect.ts:~175-190` singleRoomSurcharge* | (별도 칸 없음 — rawMeta.structuredSignals) |
| 가이드 팁·현지 필수 경비(금액·통화) | `:421` `parseKyowontourGuideFeeFromRemark` | `tab-data-collect.ts:~191-197` mandatoryLocalFee/Currency | mandatoryLocalFee 8/33 |
| 비자 안내 | `parseKyowontourCoreTabDetail` visaNoteRaw | 불포함 목록에 덧붙임 `tab-data-collect.ts:~198-206` | — |
| 핵심 포인트 | `:474-` `d.point` → corePoints | highlightPoints/highlightPointsRaw `tab-data-collect.ts:~272-285` | 19/33 |
| 꼭 알아둘 점·예약 안내 | `:474-`(type 5 `etc3`·`etc5`), `:538` `parseKyowontourReservationTabDetail` (beforeTourInfo·etcInfo·safetyInfo) | mustKnowItems `tab-data-collect.ts:~208-262` | reservationNoticeRaw **0**/33 |
| 선택관광(이름·성인·아동·유아 금액·통화·소요·대체일정) | `:254` `parseKyowontourEtcTourRow`, `:552` `parseKyowontourOptShopTabDetail` | optionalToursStructured `kyowontour-register-opt-shop-collect.ts:59-` / `tab-data-collect.ts:~395-410` | 11/33(선택관광이 있는 상품만) |
| 쇼핑(품목·장소·시간·환불) | `:273` `parseKyowontourShoppingListRow`, `:286` `extractKyowontourShoppingListFromEvtType` | shoppingStops/shoppingVisitCount/hasShopping `opt-shop-collect.ts:59-`, `:110` | shoppingCount 31/33, shoppingItems 0, shoppingShopOptions 2 |
| 호텔 | 일정 탭 row `type` 이 호텔인 줄(`kyowontour-register-schedule-collect.ts:48-53` `buildHotelText`) | hotelSummaryRaw/Text, 일차 hotelText | hotelSummaryRaw 28/33, hotelSummaryText 30/33 |

### 1-3. 일차 단위 — 일정 탭(`goodsEvtTab_2`)
| 칸 | 어디서 읽나 | 저장 | DB 채움(216일차) |
|---|---|---|---|
| 일차 번호·장소 줄(이름·유형·소요) | `tab-data.ts:307` `parseKyowontourScheduleRow` | `schedule-collect.ts:88-` `scheduleTabParsedToRegisterDays` | day 216 |
| 일차 도시(city) | schedule rows → 도시명 | `lib/upsert-itinerary-days-kyowontour.ts:70` | 216 |
| 일차 요약(summaryTextRaw) | `upsert-itinerary-days-kyowontour.ts:71,118` (description 또는 title) | ItineraryDay.summaryTextRaw | 216 |
| 방문지 목록(poiNamesRaw) | `upsert-itinerary-days-kyowontour.ts:72` | poiNamesRaw | **31**/216 |
| 조식·중식·석식 | `tab-data.ts:323` `parseKyowontourScheduleMealRow`(`-`·빈값은 null) | `upsert…:73-76` breakfastText/lunchText/dinnerText/meals | 조식 185, 중식 184, 석식 181, meals 203, mealSummaryText 185 |
| 호텔(일차) | schedule rows(호텔 type) | accommodation 57, hotelText 138 | **57~138**/216 |
| 이동수단(transport) | — | transport | 16/216 |
| 일차 원문 블록(rawBlock) | `upsert…` 원문 보존 | rawBlock | 185/216 |
| 대표 사진 묶음(heroImageBundle) | 공급사 사진 아님(우리 사진 단계) | heroImageBundle | 47/216 — 새 파서 대상 아님 |
| 미팅 장소 | `tab-data.ts:341-` `parseKyowontourScheduleTabDetail` meetingText(`meeting.departportName`·`terminal`) | (등록 입력 meeting) | 출발일 meetingInfoRaw/meetingPointRaw **0**/3,966 |

### 1-4. 출발일 단위 — differentDepartDate (`lib/kyowontour-departures.ts`)
| 칸 | 어디서 읽나 | 저장 | DB 채움(3,966) |
|---|---|---|---|
| 출발일 | `:283-` `dayAirToRow`(departDateYmd 등) | ProductDeparture.departureDate | 3,966 |
| 성인가 | `:317-319` | adultPrice | 3,966 |
| 아동(베드) 가격 | `kyowontour-register-api-price-inject.ts:28` / `departures.ts:674` | childBedPrice | 3,956 |
| 아동(노베드)·유아 가격 | 같은 위치 | childNoBedPrice / infantPrice | 3,966 / 3,111 |
| 상태 | `:323-` `mapStatus` | statusRaw | 3,966 |
| 좌석 상태·잔여 좌석·최소 인원 | `price-inject.ts:31-33`, `departures.ts:678-680` | seatsStatusRaw / seatCount / minPax | 3,469 / 3,420 / 3,543 |
| 항공사 | `:304-316`(`canonicalizePublicAirlineKo`) | carrierName | 3,966 |
| 편명·출발·도착 시각 | 달력 행에는 없음(`kyowontour-register-api-parse.ts:31` 주석) | outbound/inbound* | **0**/3,966 |
| 귀국일 | `:296-` returnDate | (표시용) | — |

### 1-5. 값은 있는데 새 파서 대상이 아닌 칸
사진 칸(bgImage*, heroImageBundle, imageKeyword·imageUrl* 등)은 사진 단계 소관(공급사 사진 주소 0). title·가격 칸은 이 작업에서 바꾸지 않는다.

## 2. DB에서 비어 있는 칸 (새 파서가 채울 수 있는지 원문이 와야 확인)
foodSummaryRaw 0, optionalTourSummaryRaw 0, shoppingItems 0, reservationNoticeRaw 0, guideTypeRaw 0, tourLeaderTypeRaw 0, minimumDepartureCount/Text 0, currentBookedCount 0, flightAdminJson 0, meeting* 0, outboundFlightNo 0, summary 8, mandatoryLocalFee 8.
→ 새 파서의 필수 칸(미팅·최소 출발 인원·인솔자·예약 안내)이 지금 DB에 거의 없다. 원문에 있는지(`NOT_IN_RAW` 아님)는 러너 실행 뒤 5상품 census로 판정한다.

## 3. 새 파서에 넣을 칸 (사장님 지시)
일차별 자유일(full/partial)·머무는 도시·나라, 포함·불포함, 선택관광(이름·금액·통화), 쇼핑, 호텔, 조식·중식·석식, 1인실, 미팅, 최소 출발 인원, 인솔자, 예약 안내.
원문 위치 대응: 일정·식사·호텔·미팅 = `goodsEvtTab_2`, 포함/불포함·1인실·핵심 = `_1`, 예약 안내 = `_1`·`_3`, 선택관광·쇼핑 = `_7`, 최소 출발 인원·좌석 = 상세 HTML, 인솔자·가이드 = 위 탭 어디에 있는지 원문 확인 필요(기존 코드에는 읽는 곳이 없다 — guideTypeRaw/tourLeaderTypeRaw 0).
자유일·머무는 도시·나라는 일정 줄 이름과 `lib/parse2/common/free-day.ts`·`place-dict.ts`로 만든다(추천 일정 작성은 이후 단계).

## 4. 원문 수집 러너(1207-kyowontour-content)
- 키 `parse2-recollect-1207-kyowontour-content`(요청 `:request`·실행 `:run`·보고서 `…/report.json`), 코드: `lib/parse2/recollect/{run,ops-live,trigger}-1207-kyowontour-content.ts`.
- 대상: 목록 찾기(Playwright, 슬롯 1개씩 순차) 슬롯 5개 — 스페인(유럽)·베트남(동남아)·일본·호주(오세아니아)·태국 자유일정(에어텔, FIT). 등록·대기에 이미 있는 상품코드는 건너뛰고, 유형은 상품코드 3번째 글자(P 패키지·A 에어텔)로 확인.
- 상품마다 요청 2회: 상세 HTML 1회 + 탭 원문(goodsEvtTab_1·2·3·7) 1회. 가격 확인은 패키지 1상품: 시드 1회 + 미래 출발 최대 3개 날짜별 1회(+이번 달에 출발이 없으면 다음 달 시드 1회).
- 동시 1·간격 5~8초·고정 UA·재시도 없음. 403/429/5xx/빈 응답/연결 실패/목록 비어 있음 → 즉시 정지, 보고서 `stop`에 reason·detail(name·code·단계)·info(요청 순번·경로·시각).
- 저장: NCloud 비공개 `kyowontour/<코드>/<해시>.json`, 상품 DB 쓰기 0, 공급사 사진 주소는 저장 직전에 제거.
- 뼈대 파서: `lib/parse2/kyowontour/content.ts`(기존 탭 파서 함수 재사용, 읽는 곳 없는 칸은 `RAW_HAS_VALUE_PARSED_EMPTY`로 둠).
