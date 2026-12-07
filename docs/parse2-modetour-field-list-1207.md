# 모두투어(modetour) — 기존 파서가 저장·화면에 쓰는 칸 목록 (2026-12-07)

기준·완료 판정은 하나투어·노랑풍선 표와 같다: 칸마다 값 또는 사유, fail 0. 등록 상품은 대조에서 뺐고 칸 목록만 DB 읽기로 확인했다.
수집 경로: 일정 `GetScheduleList`·상세 `GetProductDetailInfo`·`GetPackageInfo`·`GetProductKeyPointInfo`·`GetOptionalTourList`·`GetShoppingList`·`ItineraryDlgFlightRoute`(lib/modetour-register-api-detail.ts:438-480, lib/register-facts/modetour.ts) → 저장.
**원문 API JSON 은 어디에도 저장되지 않는다**(priceTableRawText·Html 도 빈 값) → 저장분 판정은 아래 한계가 있고, 원문 확인은 1회성 수집 러너(PR 별도)가 필요하다.

| 칸 | 기존 저장 위치(file:line) | 샘플 5개 값 있는 상품 | 비고 |
|---|---|---|---|
| 일차 제목·본문 | lib/upsert-itinerary-days-modetour.ts:60-75 (summaryTextRaw, poiNamesRaw), Product.schedule | 5/5 | 일차 본문은 우리가 다시 쓴 요약(원문 그대로 아님) |
| 일차 도시 | ItineraryDay.city (:68) | 0/5 (전 일차 null) | 옛 저장이 도시를 안 채움 → 새 파서는 장소 사전으로 도출 |
| 일차 장소 | Product.schedule.supplierOriginal.items[].name (lib/register-facts/modetour-register-fact-mappers.ts:196-205 placeHeader) | 5/5 | 안내·공항·테마 줄이 섞여 있어 새 파서가 `modetourPlaceItems` 로 거름 |
| 조식·중식·석식 | ItineraryDay.breakfastText·lunchText·dinnerText (upsert-itinerary-days-modetour.ts:73-75), 원문 식사 줄 mappers.ts:200-201 | 5/5 | 일부 일차는 원문 식사 줄 자체가 없음(NOT_IN_RAW) |
| 호텔(일차별) | ItineraryDay.hotelText (:71), 원문 scheduleHotel mappers.ts:206-207, rawMeta dayHotelPlans·hotelSummaryText (modetour-register-flow.ts:509-512) | 5/5 가 '예정 호텔(출발 전 확정)' | 공급사 일정 자체가 출발 전 미확정 안내 → 호텔명 NOT_IN_RAW, 등급·주소 칸은 원문에 없음 |
| 포함 / 불포함 | Product.includedText·excludedText (modetour-register-flow.ts:1517-1518, 1844-1845), 추출 modetour-register-api-detail.ts:123 | 5/5 | |
| 1인실 추가요금 | rawMeta singleRoomSurcharge* (modetour-register-flow.ts:514-518), 추출 modetour-register-api-detail.ts:183-221 | 1/5(원문 줄만, 금액 없음: BJP) | 금액 정규식(:211)은 '55,000원'·4자리 이상 숫자만 읽고 '55만원'은 못 읽음 → 새 파서는 만원 단위 허용 |
| 선택관광(이름·금액·통화) | rawMeta optionalToursStructuredCanonical (modetour-register-flow.ts:532-537), 추출 modetour-register-api-detail.ts:322-358 | 3/5 (AIA 19, EEP 6, AHP 9 행) | 통화는 API 통화 칸 → normalizeModetourApiCurrency(:313) |
| 쇼핑 횟수·품목·장소 | rawMeta shoppingStops·shoppingVisitCount (modetour-register-flow.ts:477, 482-486), 추출 modetour-register-api-detail.ts:243-264·392-437 | 3/5 | 쇼핑 0회 상품(AIA·CSA)은 품목 없음이 정상 |
| 항공 | rawMeta flightStructured·outbound/inboundFlightNo·departure/arrivalDateTimeRaw (modetour-register-flow.ts:496-503), Product.airline | 5/5 | |
| 유의사항 mustKnow | rawMeta mustKnowItems·mustKnowSource (:520-522), 추출 modetour-register-api-detail.ts:265-312 | 5/5 | |
| 선택관광 안내 | rawMeta optionalTourDisplayNoticeFinal (:470) | 5/5 | |
| 쇼핑 안내 | rawMeta shoppingNoticeRaw (:475) | 0/5 | 원문 NOT_IN_RAW |
| 미팅 | rawMeta meetingInfoRaw·meetingPlaceRaw·meetingNoticeRaw·meetingFallbackText (:504-507) | 0/5 | 저장 4칸 모두 비어 있음(RAW_NOT_STORED) |
| 최소 출발·인솔자·예약 안내·아동 기준 | Product.minimumDepartureCount/Text·guide/leader type·reservationNotice | 0/5 | RAW_NOT_STORED |
| 자유일 표시 | rawMeta hasFreeTime·freeTimeSummaryText (modetour-register-flow.ts:488-490) — 저장값은 신뢰 불가 | — | 새 파서는 일차 본문·일정 줄에서 `detectFreeDay` 로 판정(옛 규칙 lib/register-schedule-day-summary-finalize.ts:848 그대로) |
| 출발일별 가격 | ProductDeparture (모두투어 parse2 PR #237 의 departures.ts) | — | 이 PR 범위 아님 |
| 공급사 사진 주소 | 저장 0건 | — | 파서 칸이 아니다. SQL: 모두투어 상품 251개 중 bgImageUrl·bgImageSourceUrl 에 'modetour' 포함 0건, 파서 코드에 사진 주소 칸 없음 |
