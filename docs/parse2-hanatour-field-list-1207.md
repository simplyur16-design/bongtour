# 하나투어 — 기존 파서가 저장·화면에 쓰는 칸 목록 (2026-12-07)

완료 기준: 이 표의 칸이 전부 census 에 있고, 칸마다 값 또는 사유이며 fail 0. 표에 있는데 census 에 없으면 fail.
저장 원문(API JSON)은 DB 에 없다 — 저장분(Product 컬럼·ItineraryDay·ProductDeparture·rawMeta.structuredSignals)만 읽고, 원문 직접 대조는 라이브 1상품(HCZ112270419ACZ, 이미 받은 응답 재사용 0건)으로 한다.

| 구분 | 칸 | 저장 위치 | 쓰는 코드(file:line) | 원문 키(getPkgProdInfo / ItnrInfo) | census 칸 |
|---|---|---|---|---|---|
| 상품 | 제목·코드·기간·항공사·목적지 | Product.title/originCode/duration/airline/destination | lib/hanatour-register-api-parse.ts:134-165 → lib/hanatour-register-flow.ts:1560-1651 | saleProdNm·saleProdCd·trvlDayCnt·trvlNgtCnt | product.target/dayCount/nightCount |
| 일차 | 제목·경로 | Product.schedule[].title/routeText, ItineraryDay.city/poiNamesRaw | lib/hanatour-register-api-detail.ts:475-560(hanatourFactDaysToRegisterSchedule), lib/upsert-itinerary-days-hanatour.ts:60-72 | itnr.schdInfoList[].schdMainInfoList | day.title, day.places, place.* |
| 일차 | 본문 | ItineraryDay.summaryTextRaw(=description) | hanatour-register-api-detail.ts:895-901(원문 카드 요약 280자)→:966(supplierText)→:511·359(composeHanatourScheduleVibeDescription 합성)→lib/register-schedule-day-summary-finalize.ts:340,882 → upsert-itinerary-days-hanatour.ts:61,163 | schdMainInfoList[].cardCntntPc | day.body |
| 일차 | 조식 | ItineraryDay.breakfastText·mealSummaryText·meals | hanatour-register-api-detail.ts:848-857(hanatourItnrMealLine)→lib/register-schedule-meal-parse.ts:54→upsert-itinerary-days-hanatour.ts:63,66-69 | schdMainInfoList[식사].dtlMealDvNm='조식'·mealTypeNm·mealCont | 일차.breakfast |
| 일차 | 중식 | ItineraryDay.lunchText | 위와 같음 | dtlMealDvNm='중식' | 일차.lunch |
| 일차 | 석식 | ItineraryDay.dinnerText | 위와 같음 | dtlMealDvNm='석식' | 일차.dinner |
| 일차 | 호텔 이름 | ItineraryDay.hotelText·accommodation, Product.hotelSummaryRaw, ss.dayHotelPlans/hotelNames | hanatour-register-api-detail.ts:424(applyHanatourProdInfoHotelsToFactDays),:954-960(htlInfoList.htlKoNm), hanatour-register-flow.ts:1515-1522, upsert-itinerary-days-hanatour.ts:65 | itnr.schdInfoList[].htlInfoList[].htlKoNm·htlEnNm | 일차.hotelName |
| 일차 | 호텔 등급·주소 | (저장 칸 없음) | :954-960 은 htlKoNm 만 읽음 | htlInfoList[].htlGradCd·enAdrs·locaDesc·mainTel | 일차.hotelGrade, 일차.hotelAddress |
| 포함·불포함 | 포함 | Product.includedText | hanatour-register-api-detail.ts:740-760(extractHanatourIncludedExcluded) → hanatour-register-flow.ts:1228,1560,1637,1648 | trvlExpnInclList[] | 포함사항 |
| 포함·불포함 | 불포함 | Product.excludedText, criticalExclusions | :740-760(trvlExpnNoneInclList, trvlChcExpnList, 가이드경비, 비자) → flow:1229,1561,1638,1649,1651 | trvlExpnNoneInclList[]·trvlChcExpnList[] | 불포함사항 |
| 1인실 | 추가요금 금액·통화·원문 | ss.singleRoomSurchargeAmount/Currency/Raw/DisplayText, ss.hasSingleRoomSurcharge | hanatour-register-api-detail.ts:686-730(extractHanatourFeesFromProdInfo, snglAddAmtDesc), lib/hanatour-register-detail-collect.ts:212-221 | snglAddAmt·snglAddAmtDesc | 1인실.추가요금 |
| 1인실 | 불포함에 들어감 / 포함에 0 | Product.excludedText / includedText | hanatour-register-api-detail.ts:751-753(불포함에 추가) | — | 1인실.불포함에 들어 있음 / 1인실.포함에 잘못 들어간 줄 |
| 선택관광 | 개수·이름·성인·아동 금액·통화·소요·대체일정 | Product.optionalToursStructured(JSON), ss.optionalTourCount/hasOptionalTour/optionalTourDisplayNoticeFinal, Product.optionalTourSummaryRaw, hasOptionalTours (OptionalTour 표는 하나투어 0행) | hanatour-register-api-detail.ts:567-615(chcStsng),:611-640(itnr 카드),:785-799, flow:1232-1234,1563,1640-1642 | chcInfoList[].chcStsngNm·adtAmt·chdAmt·currCd·rqrmTmInfo·chcStsngCont | 선택관광.* |
| 쇼핑 | 횟수 | Product.shoppingCount/shoppingVisitCountTotal, ss.shoppingVisitCount | hanatour-register-api-detail.ts:650-664, flow:1257,1631-1632 | shpnCntrVistCnt | 쇼핑.횟수 |
| 쇼핑 | 품목·장소 | ss.shoppingStructured.rows, ss.shoppingStops, Product.shoppingItems | :650-664(shpnInfoList 행) | shpnInfoList[] | 쇼핑.품목, 쇼핑.장소 |
| 항공 | 편명·항공사·공항·시각 | ss.flightStructured, ss.flightManualCorrection, ProductDeparture.outbound*/inbound*/carrierName | hanatour-register-api-detail.ts:1007-1106(buildHanatourFlightStructuredFromProdInfo), lib/upsert-product-departures-hanatour.ts:315-321 | pkgAirSeqList[]·depFlgtCd·arrFlgtCd | flight.* |
| 출발 | 출발일·성인·아동·유아·상태·잔여·최소 | ProductDeparture.* | lib/upsert-product-departures-hanatour.ts:294-326 | getPkgProdLst | departure.* |
| 기타 안내 | 꼭 확인하세요 | ss.mustKnowItems | hanatour-register-api-detail.ts:761-784 | bnftInfoList·exprWrdngCont2·pntCont | 안내.mustKnow |
| 기타 안내 | 핵심 포인트 | Product.highlightPointsRaw/highlightPoints | hanatour-register-flow.ts:1591-1593 | bnftInfoList[].corePntCont | 안내.highlight |
| 기타 안내 | 선택관광·쇼핑 안내문 | ss.optionalTourDisplayNoticeFinal, ss.shoppingNoticeRaw | :661(shpnInfoCont) | shpnInfoCont | 안내.optionalNotice, 안내.shoppingNotice |
| 기타 안내 | 호텔 요약 | Product.hotelSummaryRaw | flow:1515-1522 | htlInfoList | 안내.hotelSummary |
| 기타 안내 | 미팅 | ss.meeting*·ProductDeparture.meeting* (정책으로 비움) | lib/meeting-operator-ssot.ts:1-3,11-27, lib/register-facts/hanatour.ts:125,148 | itnr.meetInfoBcVo.fstMeetCont | 안내.meeting |
| 기타 안내 | 최소 출발 인원 | Product.minimumDepartureCount/Text (23건만) | hanatour-register-detail-collect.ts(ss 병합) | minDepNop | 안내.minimumDeparture |
| 기타 안내 | 가이드·인솔 | Product.guideTypeRaw/tourLeaderTypeRaw (0건) | (읽는 코드 없음) | guidInfo.guidRmkCont·tcInfo.tcRmkCont | 안내.guideLeader |
| 기타 안내 | 예약·여행 안내문 | Product.reservationNoticeRaw (0건) | (읽는 코드 없음) | noteResInfo.noteResRmkCont·noteTrvlInfo.noteTrvlRmkCont | 안내.reservationNotice |
| 기타 안내 | 아동·유아 나이 기준 | (저장 칸 없음) | (읽는 코드 없음) | prcGdncBcVo.chdInclRoomCont·brthSecnBcVo | 안내.childAgeBasis |

참고(저장은 되지만 내용 칸이 아닌 것): 사진·카드 문구·가격 슬롯 메타·감사 로그(registerParseAudit)·rawMeta 이력 키.
