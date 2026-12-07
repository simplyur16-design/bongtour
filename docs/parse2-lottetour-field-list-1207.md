# 롯데관광(lottetour) 칸 목록 — 기존 파서·등록 코드가 저장하던 칸 + 등록 상품 DB 채움 비율 (2026-12-07)

사장님 지시(봉실장 전달): 새 파서가 기존에 가져오던 칸을 하나도 잃지 않는지 보려고, **기존 코드가 저장하던 칸 전부(file:line)** 와 **지금 DB에 값이 있는 칸**을 먼저 적는다. 교원 칸 목록(`docs/parse2-kyowontour-field-list-1207.md`)과 같은 방법.
등록 상품 DB는 이 표를 만들 때만 SELECT로 읽었다(롯데 등록 64건: 일차 415행, 출발일 6,751행). 등록 상품은 새 파서 대조에 쓰지 않는다. 쓰기 0. 이 작업에서 롯데 요청 행·공급사 요청 0.
공급사 사진 주소: 새 파서가 가져오거나 저장할 건 0(기존 롯데 코드도 사진 칸을 이 경로에서 저장하지 않음).

## 0. 현황 요약
- 롯데 상품: 등록 64, 반려 5, **등록 대기 0**(반려 5건은 새 파서 대조 대상 아님). **저장된 상세 원문 없음**(교원과 같다) → 새 파서 확인은 공급사 목록의 미등록 상품 원문으로 한다(원문 러너 PR은 이 다음 단계, 요청 행은 승인 순서 뒤).
- 롯데 원문은 5갈래(모두 `https://www.lottetour.com/...` HTML 조각, 등록 코드가 한 상품에 5회 요청: `lib/lottetour-register-api-detail.ts:815-877` `fetchLottetourRegisterDetailBundle`):
  ① `evtDetailBasicAjax`(포함·불포함·꼭 알아둘 점·godScheId), ② `evtDetailCoreInfo`(쇼핑 횟수), ③ `evtListAjax` 행(출발일·가격·항공사·시간·좌석), ④ `scheduleAjax`(일정·식사·호텔·미팅·항공 구간), ⑤ `spotListAjax`(선택관광·쇼핑 장소).
- 출발일별 가격은 월별 `evtListAjax`(`lib/lottetour-departures.ts`, 달력 한 달 = 요청 1회; 이번 PR에서 월 병렬을 순차로 바꿈 → #259).

## 1. 기존 코드가 저장하던 칸 (file:line)

### 1-1. 상품 단위
| 칸 | 어디서 읽나 | 어디에 저장하나 | DB 채움(등록 64) |
|---|---|---|---|
| 포함 목록 | `lottetour-register-api-detail.ts:102` `extractLottetourIncludedExcludedFromBasicAjax` | `lottetour-register-detail-collect.ts:252-` includedItems/includedText/includedRaw | 64 |
| 불포함 목록(+수수료 줄) | 같은 함수 + `:123` `extractLottetourFeesFromExcluded` | excludedItems/excludedText/excludedRaw (`detail-collect.ts:252-`) | 64 |
| 1인실 추가요금(원문·금액) | `api-detail.ts:123` 수수료 추출(싱글·써차지·1인 객실) | singleRoomSurchargeRaw/Amount/DisplayText (`detail-collect.ts:277-`, 불포함에도 한 줄 덧붙임) | (별도 칸 없음 — rawMeta.structuredSignals) |
| 가이드 팁·현지 필수 경비(금액·통화) | `api-detail.ts:123` | mandatoryLocalFee/mandatoryCurrency (`detail-collect.ts`) | mandatoryLocalFee 12/64 |
| 꼭 알아둘 점 | `api-detail.ts:140` `extractLottetourMustKnowFromBasicAjax` | mustKnowItems (source=supplier, `detail-collect.ts:335-351`) | reservationNoticeRaw **0**/64 |
| 쇼핑 횟수·품목·장소·시간·환불 | `api-detail.ts:149,175,188,222` (coreInfo·spotList) | shoppingStops/shoppingVisitCount/shoppingSummaryText (`detail-collect.ts:411-`) | shoppingCount 62/64, shoppingItems 7, shoppingShopOptions 7 |
| 선택관광(이름·금액·통화·소요 등) | `api-detail.ts:676` `extractLottetourOptionalFromSpotListAjax`, `:739` | optionalToursStructured/optionalTourCount/optionalTourSummaryText (`detail-collect.ts:383-`) | optionalToursStructured 21/64, optionalTourSummaryRaw 4/64 |
| 미팅(장소·안내) | `api-detail.ts:618` `extractLottetourMeetingFromScheduleAjax` | meetingPlaceRaw/meetingInfoRaw/meetingNoticeRaw (`detail-collect.ts:238-`) | 출발일 meetingInfoRaw **0**/6,751 |
| 항공(항공사·편명·시간) | `api-detail.ts:294,323` scheduleAjax air_plan + evtList (`:235` 행→구조) | flightStructured/flightAdminJson, departureSegmentText/returnSegmentText (`detail-collect.ts:364-`) | flightAdminJson **0**/64, airline 30/64, 출발일 outboundFlightNo **0**/6,751 |
| 호텔 | scheduleAjax 일차 호텔 줄 (`api-detail.ts:562` `parseLottetourScheduleDaysFromScheduleAjax`) | hotelSummaryRaw/hotelSummaryText | hotelSummaryRaw 59/64, hotelSummaryText 51/64 |
| 핵심 포인트 | — (읽는 코드 없음) | highlightPointsRaw | 1/64 |
| 최소 출발 인원·현재 예약 인원·인솔자·가이드 유형 | — (읽는 코드 없음; 교원처럼 상세에 있는지 원문 확인 필요) | minimumDepartureCount / currentBookedCount / tourLeaderTypeRaw / guideTypeRaw | **0 / 0 / 0 / 0** /64 |
| 식사 요약(foodSummaryRaw) | — | foodSummaryRaw | **0**/64 |

### 1-2. 일차 단위 — scheduleAjax (`api-detail.ts:562-617`, 저장 `lib/upsert-itinerary-days-lottetour.ts:60-100`)
| 칸 | 어디서 읽나 | 저장 | DB 채움(415일차) |
|---|---|---|---|
| 일차 번호·날짜 | `parseLottetourScheduleDaysFromScheduleAjax` | ItineraryDay.day/dateText | day 415 |
| 도시(city) | 일정 도시 라벨 (`lottetour-register-api-schedule.ts:107` `extractLottetourSchedulePlacesFromCityLabels`) | city | 415 |
| 일차 요약(summaryTextRaw) | 일정 설명(우리가 다시 쓰는 규칙 `schedule.ts:581-660` `summarizeLottetourPlanInfoForDescription`/`composeLottetourScheduleDescription`) | summaryTextRaw | 415 |
| 방문지(poiNamesRaw) | `schedule.ts:112,553` 장소·대괄호 장소 추출 | poiNamesRaw | **40**/415 |
| 조식·중식·석식 | scheduleAjax 식사 표 | breakfastText/lunchText/dinnerText/meals/mealSummaryText | 조식 345, 중식 298, 석식 245, meals 376 |
| 호텔(일차) | scheduleAjax 호텔 줄 | accommodation / hotelText | 83 / 239 |
| 이동수단 | scheduleAjax 교통 | transport | 25/415 |
| 일차 원문 블록 | `upsert-itinerary-days-lottetour.ts:80-` | rawBlock | 375/415 |
| 이미지 키워드 | `lottetour-schedule-image-keyword.ts` (일정 원문 장소에서만 — 새 파서 핵심 칸) | rawBlock.imageKeyword | (사진 단계) |

### 1-3. 출발일 단위 — evtListAjax (`lib/lottetour-departures.ts:51-68` `LottetourCalendarRow`, `:794-877` 월 수집)
| 칸 | 저장 | DB 채움(6,751) |
|---|---|---|
| 출발일(evtCd YYMMDD 해석) | ProductDeparture.departureDate | 6,751 |
| 성인가 | adultPrice | 6,751 |
| 아동(베드)·아동(노베드)가격 | childBedPrice / childNoBedPrice (등록 주입 `lottetour-register-api-price-inject.ts`) | 6,751 / 6,751 |
| 유아가 | infantPrice | **74**/6,751 (원문에 있는지 확인 필요) |
| 상태·좌석 상태·잔여 좌석 | statusRaw / seatsStatusRaw / seatCount | 6,751 / 6,684 / 5,469 |
| 항공사 텍스트 | carrierName | 6,751 |
| 출발·귀국 시간 텍스트 | departureTimeText / returnTimeText | 5,479 |
| 최소 인원 | minPax | **0** |
| 편명·출발·도착 시각 | outboundFlightNo / outboundDepartureAt 등 | **0** (scheduleAjax air_plan 에 있을 수 있음 — 원문 확인) |
| 공급사 출발 코드(evtCd) | supplierDepartureCodeCandidate | 6,751 |
| 귀국일·기간·등급·상품 제목 원문 | `LottetourCalendarRow` returnDate/durationText/gradeText/tourTitleRaw | (표시·검증용) |

### 1-4. 값은 있는데 새 파서 대상이 아닌 칸
사진 칸(bgImage*, heroImageBundle, imageKeyword·imageUrl* 등)은 사진 단계 소관. title·가격 칸은 이 작업에서 바꾸지 않는다.

## 2. DB에서 비어 있는 칸
reservationNoticeRaw 0, guideTypeRaw 0, tourLeaderTypeRaw 0, foodSummaryRaw 0, minimumDepartureCount/currentBookedCount 0, flightAdminJson 0, 출발일 meeting* 0·outboundFlightNo 0·minPax 0, highlightPointsRaw 1, infantPrice 74.
→ 원문에 있는지는 러너로 미등록 5상품 원문을 받은 뒤 칸별로 판정한다(없으면 NOT_IN_RAW, 있는데 못 읽으면 fail).

## 3. 새 파서에 넣을 칸 (사장님 지시)
일차별 자유일(full/partial)·머무는 도시·나라, 포함·불포함, 선택관광(이름·금액·통화), 쇼핑, 호텔, 조식·중식·석식, 1인실, 미팅, 최소 출발 인원, 인솔자, 예약 안내.
원문 위치 대응: 일정·식사·호텔·미팅·항공 = ④ scheduleAjax, 포함/불포함·1인실·꼭 알아둘 점 = ① basicAjax, 쇼핑 횟수 = ② coreInfo, 선택관광·쇼핑 장소 = ⑤ spotListAjax, 출발일·가격·좌석 = ③ evtListAjax. 최소 출발 인원·인솔자·예약 안내는 원문 어디에 있는지 census 전 미확인.
자유일·머무는 도시·나라는 일정 줄 이름과 `lib/parse2/common/free-day.ts`·`place-dict.ts`로 만든다(추천 일정 작성은 이후 단계).
