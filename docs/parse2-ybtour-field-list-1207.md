# 노랑풍선(ybtour) — 기존 파서가 저장·화면에 쓰는 칸 목록 (2026-12-07)

기준·완료 판정은 하나투어 표(parse2-hanatour-field-list-1207.md)와 같다: 칸마다 값 또는 사유, fail 0.
원문 키는 `lib/ybtour-register-api-detail.ts:43-99` 의 papi 타입(schedule/notice/tour-detail/optional-tour-detail) 기준이다.
저장 원문 JSON 은 DB 에 없다(저장분만 읽음). 원문 직접 대조는 상세 원문 수집 러너가 준비된 뒤 1상품.

| 구분 | 칸 | 저장 위치 | 쓰는 코드(file:line) | 원문 키 | census 칸 |
|---|---|---|---|---|---|
| 상품 | 제목·코드·기간·항공사 | Product.title/originCode/duration/airline | lib/ybtour-register-flow.ts:380-395 | goods/event 정보 | 상품.* |
| 일차 | 제목·경로·도시 줄 | Product.schedule[].title/routeText, ItineraryDay.city | lib/ybtour-register-api-detail.ts:177-262, lib/ybtour-register-api-schedule.ts:251-320(extractYbtourSchedulePlacesFromTmRows·ybtourTmRowsCityText) | schedule TM tmTitle·cityNm | 일차.title, 장소 |
| 일차 | 본문 | ItineraryDay.summaryTextRaw(우리 요약), supplierOriginal | ybtour-register-api-schedule.ts:430-446(composeYbtourScheduleDescription), :290-320(supplierOriginal) | TM tmContent | 일차.body |
| 일차 | 조식·중식·석식 | ItineraryDay.breakfastText/lunchText/dinnerText/mealSummaryText | ybtour-register-api-detail.ts:230-240 → lib/register-schedule-meal-parse.ts | scheduleDetail foodB/foodL/foodD | 일차.breakfast/lunch/dinner |
| 일차 | 호텔 이름 | ItineraryDay.hotelText, Product.hotelSummaryRaw, ss.dayHotelPlans | ybtour-register-api-detail.ts:226-229 (accommNm, 비면 accommNote 120자) | scheduleDetail accommNm·accommNote | 일차.hotelName |
| 일차 | 호텔 등급·주소 | (저장 칸 없음) | (읽는 코드 없음 — 타입에 칸 없음, :43-50) | — | 일차.hotelGrade/hotelAddress |
| 일차 | 장소·이미지 키워드 | ItineraryDay.poiNamesRaw, schedule[].imageKeyword | ybtour-register-api-schedule.ts:51-160(장소 라벨 정리·중복 제거), lib/ybtour-schedule-image-keyword.ts | TM tmTitle | 장소.name/city/country, imageKeyword |
| 포함·불포함 | 포함 | Product.includedText | ybtour-register-api-detail.ts:267-312(partitionYbtourIncExcBullets, extractYbtourIncludedExcluded) | notice.inclInfo | 포함 |
| 포함·불포함 | 불포함 | Product.excludedText | 같음(:293-295 에서 1인실 줄을 불포함에 추가) | notice.notinclInfo | 불포함 |
| 1인실 | 금액·통화·원문 | ss.singleRoomSurchargeAmount/Currency/Raw/DisplayText | ybtour-register-api-detail.ts:313-352(extractYbtourFeesFromNotice; 금액 정규식 :332) | notice 문구 | 1인실.금액 |
| 선택관광 | 개수·이름·성인·아동·통화·소요 | Product.optionalToursStructured, ss.optionalTourCount/hasOptionalTour/optionalTourDisplayNoticeFinal | ybtour-register-api-detail.ts:447-465(parseYbtourOptionCostText), :467-495(optionList), :523-551(tour-detail), :623-640 | optional-tour-detail.optionList·tour-detail.optCost | 선택관광.* |
| 쇼핑 | 횟수·품목·장소 | Product.shoppingVisitCountTotal, ss.shoppingStructured/shoppingStops/shoppingVisitCount | ybtour-register-api-detail.ts:496-522(shopList), :553-622(shopInfo HTML), lib/register-ybtour-shopping.ts | notice.shopCnt·shopInfo, optional-tour-detail.shopList | 쇼핑.* |
| 항공 | 편명·구간·시각 | ss.flightStructured, ProductDeparture.outbound*/inbound*/carrierName | ybtour-register-api-detail.ts:376-445(buildYbtourFlightStructuredFromTm) | TM outFlightNm·inFlightNm·deprtTm·arrvTm | 항공 |
| 출발 | 출발일·성인·아동·유아·상태·항공사 | ProductDeparture.* | lib/upsert-product-departures-ybtour.ts, lib/ybtour-api-departures.ts | event 가격 API(by-goods) | departure.* |
| 안내 | 꼭 확인 | ss.mustKnowItems | lib/must-know-trip-readiness-pipe-ybtour.ts | notice.essenInfo·miscInfo | 안내.mustKnow |
| 안내 | 핵심 포인트 | Product.highlightPointsRaw | ybtour-register-api-detail.ts:354-358(extractYbtourCorePointsFromGoodsInfo) | notice.goodsInfo | 안내.highlight |
| 안내 | 선택관광·쇼핑 안내문 | ss.optionalTourDisplayNoticeFinal, ss.shoppingNoticeRaw | ybtour-register-api-detail.ts:553-590, notice.optInfo | notice.optInfo·shopInfo | 안내.optionalNotice/shoppingNotice |
| 안내 | 미팅 | ss.meetingInfoRaw 등 4칸 | ybtour-register-flow.ts:388-391, ybtour-register-api-detail.ts:359-375(extractYbtourMeetingFromScheduleTm) | TM meetAirPlace·meetAirTm·meetAirNote | 안내.meeting |
| 안내 | 최소 출발 인원 | ss.minimumDepartureText/Count, Product.minimumDeparture* | (옛 수집 타입에 없음) | — | 안내.minimumDeparture |
| 안내 | 가이드·인솔, 예약 안내, 아동·유아 나이 기준 | Product.guideTypeRaw/tourLeaderTypeRaw/reservationNoticeRaw | (읽는 코드 없음 — notice 타입 :80-90 에 별도 칸 없음) | — | 안내.guideLeader/reservationNotice/childAgeBasis |
| 사진 | 공급사 사진 주소 | — | **파서 칸이 아님.** 0건 확인 대상(Product.bgImage*·schedule image*·heroImageBundle 에 공급사 주소 0) | — | 한 줄 확인 |
