# 한진 칸 목록 — 기존 코드가 저장하던 칸 ∪ 현재 DB 에 값이 있는 칸 (2026-12-07)

기준: 사장님 01:00·봉실장 01:01. DB 채움은 Supabase SELECT(읽기) 스냅샷(`fill-all.json`, 한진 178상품·519 ItineraryDay·12,139 출발). 쓰는 코드는 `field-writers.json`(한진 우선). 사진·카드 문구·감사·가격 슬롯 메타 칸은 파서 칸이 아니라서 뺐고(사진은 확인표에 공급사 사진 주소 0 한 줄만), 공급사 사진 칸은 어디에도 가져오지 않는다.

| 표 | 칸 | 뜻 | 한진 채움 | 다른 공급사 최고 채움 | 기존 쓰기 코드(파일:줄) | 새 파서 출력 칸 | 판정 |
|---|---|---|---|---|---|---|---|
| Product | originSource | 공급사명 | 178/178 | ybtour 220/220 | lib/site-health-run.ts:205:; lib/site-health-collect-checks.ts:11: | content.supplierName (원문 gdsNo) | 만듦 |
| Product | airline | 항공사 | 177/178 | naeiltour 61/61 | lib/hanjintour-parse.ts:61: | content.flight.out/in.airline (dpfcArlnNm·rthcArlnNm) | 만듦 |
| Product | title | 상품명 | 178/178 | ybtour 220/220 | scripts/hanjintour-dry-run.ts:110:; scripts/hanjintour-dry-run.ts:148: | (원문 gdsNm — 제목 칸은 변경 금지, 파서 칸 아님) | 변경금지 |
| Product | duration | 박·일 문자열 | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | verygoodtour 165/165 | lib/flight-parser-hanjintour.ts:75:type Board = { time: string; airlin; lib/flight-parser-hanjintour.ts:95: | content.period (trPrdNody·trPrdLodgNody) | 만듦(한진 DB 0/178 → 새로 채움) |
| Product | tripNights | 박수 | 0/178 | ybtour 0/220 | (쓰는 코드 없음/읽기만) | content.period.nights | 만듦 |
| Product | tripDays | 일수 | 0/178 | ybtour 0/220 | (쓰는 코드 없음/읽기만) | content.period.days | 만듦 |
| Product | productType | 상품 유형 | 57/178 | ybtour 220/220 | scripts/backfill-register-pre-photo-queue-flags.ts:72:; scripts/heal-pending-country-quarantine-pass.ts:39: | content.productType (catePath 상품 종류 마디) | 만듦 |
| Product | travelScope | 국내/해외 | 57/178 | ybtour 220/220 | lib/hanjintour-category.ts:15: | content.region (catePath·displayCountries) | 만듦 |
| Product | country | 나라 | 56/178 | ybtour 220/220 | lib/register-pre-photo-country-schedule-self-heal.ts:289:; lib/register-pre-photo-country-schedule-self-heal.ts:331: | places.country · content.region.countries | 만듦 |
| Product | city | 도시 | 51/178 | hanatour 323/356 | lib/upsert-itinerary-days-modetour.ts:67:; lib/upsert-itinerary-days-modetour.ts:140: | places.city (tripList.cityKorNm) | 만듦 |
| Product | destination | 목적지 | 58/178 | windsor 8/8 | lib/site-health-run.ts:205:; scripts/heal-pending-country-quarantine-pass.ts:36: | content.region.path | 만듦 |
| Product | primaryDestination | 대표 목적지 | 48/178 | ybtour 220/220 | scripts/backfill-product-list-destination-heal.ts:45:; scripts/backfill-product-list-destination-heal.ts:47: | content.region.path 마지막 마디 | 만듦 |
| Product | summary | 상품 요약(우리가 쓰는 글) | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | windsor 7/8 | lib/site-health-collect-checks.ts:29:; lib/site-health-collect-checks.ts:43: | content.descriptionRaw 는 검증용 원문 — 요약은 원문 사실로 다시 씀 | 규칙 유지 |
| Product | highlightPoints | 핵심 포인트 | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | hanatour 332/356 | lib/register-pending-pre-photo-self-heal.ts:152:; lib/register-pending-pre-photo-self-heal.ts:765: | content.descriptionRaw (gdsItrd·gdsCorePntKyftCntn) | 만듦 |
| Product | includedText | 포함사항 | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | ybtour 220/220 | lib/register-pending-pre-photo-self-heal.ts:170:; lib/register-pending-pre-photo-self-heal.ts:430: | content.included (inclMtrCntn) | 만듦(한진 DB 0) |
| Product | excludedText | 불포함사항 | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | ybtour 220/220 | (쓰는 코드 없음/읽기만) | content.excluded (ninclMtrCntn) · 1인실은 content.singleRoom(extra_charge) | 만듦(한진 DB 0) |
| Product | shoppingCount | 쇼핑 횟수 | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | verygoodtour 165/165 | (쓰는 코드 없음/읽기만) | content.shopping.count | 만듦(원문 항상 있음, 알 수 없음 0) |
| Product | shoppingItems | 쇼핑 품목 | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | verygoodtour 118/165 | (쓰는 코드 없음/읽기만) | content.shopping.items | 만듦(비어있지 않은 목록 모양은 서버 원문에서 확정) |
| Product | hasOptionalTours | 선택관광 유무 | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | verygoodtour 165/165 | (쓰는 코드 없음/읽기만) | content.optionalTours (hasOptr·optionalList) | 만듦 |
| Product | optionalToursStructured | 선택관광(이름·금액·통화) | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | hanatour 236/356 | (쓰는 코드 없음/읽기만) | content.optionalTours | 만듦(모양은 서버 원문에서 확정) |
| Product | hotelSummaryRaw | 호텔 요약 | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | modetour 243/251 | (쓰는 코드 없음/읽기만) | content.hotelGrade (gdsCorePntHtlCntn) + days[].hotels | 만듦(한진 DB 0) |
| Product | mandatoryLocalFee | 현지 지불(가이드 경비) | 0/178 ⚠다른 공급사는 채우는데 한진은 0 | hanatour 119/356 | (쓰는 코드 없음/읽기만) | content.guideFee (gdFare·gdChldFare·gdInfntFare) | 만듦(한진 DB 0) |
| Product | priceFrom | 최저가 | 178/178 | modetour 251/251 | lib/hanjintour-register.ts:78:; lib/hanjintour-register.ts:143: | (가격 — 파서 아님, 정기 수집) | 가격금지 |
| ItineraryDay | day | 일차 | 519/519 | ybtour 1276/1276 | lib/upsert-itinerary-days-modetour.ts:11:; lib/upsert-itinerary-days-modetour.ts:39:export function normalizeDay( | days[].day | 만듦 |
| ItineraryDay | city | 도시 | 396/519 | ybtour 1276/1276 | lib/upsert-itinerary-days-modetour.ts:67:; lib/upsert-itinerary-days-modetour.ts:140: | places[].city | 만듦 |
| ItineraryDay | poiNamesRaw | 방문지(원문) | 429/519 | hanatour 1890/1895 | lib/upsert-itinerary-days-modetour.ts:69:; lib/upsert-itinerary-days-modetour.ts:143: | places[].name (tripList 방문지 줄) | 만듦 |
| ItineraryDay | rawBlock | 일차 본문(원문) | 478/519 | ybtour 1276/1276 | lib/upsert-itinerary-days-modetour.ts:79:; lib/upsert-itinerary-days-modetour.ts:92: * register-parse: day, title | days[].body (descList) | 만듦(한진 DB 일차본문은 생성문장 섞임 → 원문만 사용) |
| ItineraryDay | summaryTextRaw | 일차 요약 | 484/519 | ybtour 1276/1276 | lib/upsert-itinerary-days-modetour.ts:68:; lib/upsert-itinerary-days-modetour.ts:92: * register-parse: day, title | (원문 사실로 다시 씀 — 규칙 유지) | 규칙 유지 |
| ItineraryDay | hotelText | 호텔 | 354/519 | hanatour 1864/1895 | lib/register-pre-photo-verify.ts:498:; lib/upsert-itinerary-days-naeiltour.ts:75: | days[].hotels | 만듦 |
| ItineraryDay | accommodation | 숙박 | 0/519 ⚠다른 공급사는 채우는데 한진은 0 | hanatour 1319/1895 | lib/upsert-itinerary-days-modetour.ts:71:; lib/upsert-itinerary-days-naeiltour.ts:74: | days[].hotels (lodgList) | 만듦(한진 DB 0) |
| ItineraryDay | breakfastText | 조식 | 414/519 | ybtour 1123/1276 | lib/upsert-itinerary-days-modetour.ts:73:; lib/upsert-itinerary-days-modetour.ts:127: | days[].breakfast (bfMlCntn, 코드 의미 매핑 안 함) | 만듦 |
| ItineraryDay | lunchText | 중식 | 405/519 | kyowontour 201/233 | lib/upsert-itinerary-days-modetour.ts:74:; lib/upsert-itinerary-days-modetour.ts:128: | days[].lunch (lncMlCntn) | 만듦 |
| ItineraryDay | dinnerText | 석식 | 402/519 | kyowontour 198/233 | lib/upsert-itinerary-days-modetour.ts:75:; lib/upsert-itinerary-days-modetour.ts:129: | days[].dinner (dnrMlCntn) | 만듦 |
| ItineraryDay | meals | 식사(묶음) | 460/519 | hanatour 1839/1895 | lib/upsert-itinerary-days-modetour.ts:70:; lib/upsert-itinerary-days-modetour.ts:150: | days[].breakfast·lunch·dinner 각각 | 만듦 |
| ItineraryDay | mealSummaryText | 식사 요약 | 0/519 ⚠다른 공급사는 채우는데 한진은 0 | hanatour 1819/1895 | lib/upsert-itinerary-days-modetour.ts:76:; lib/upsert-itinerary-days-modetour.ts:130: | content.mealSummary (gdsCorePntMlCntn) | 만듦(한진 DB 0) |
| ItineraryDay | transport | 이동 | 0/519 | naeiltour 25/353 | lib/upsert-itinerary-days-naeiltour.ts:80:; lib/upsert-itinerary-days-ybtour.ts:76: | (한진 원문에 일차별 이동 칸 없음 — 차량 요약은 gdsCorePntVhcCntn) | NOT_IN_RAW 확인 |
| ProductDeparture | departureDate | 출발일 | 12139/12139 | ybtour 132934/132934 | lib/flight-parser-hanjintour.ts:226:; lib/flight-parser-hanjintour.ts:328: | parse2 departures[].date | 만듦 |
| ProductDeparture | adultPrice | 성인 가격 | 12139/12139 | ybtour 132934/132934 | lib/hanjintour-parse.ts:92:; lib/hanjintour-parse.ts:110: | parse2 departures[].adult (가격 — 정기 수집) | 가격금지 |
| ProductDeparture | childBedPrice | 아동 베드 | 0/12139 ⚠다른 공급사는 채우는데 한진은 0 | lottetour 7111/7111 | scripts/parse2-hanjin-screen-compare-1206c.ts:4: * --db-json 을 주면 DB 대; scripts/parse2-hanjin-screen-compare-1206c.ts:43: | parse2 departures[].child | 만듦(한진 DB 0) |
| ProductDeparture | childNoBedPrice | 아동 노베드 | 0/12139 ⚠다른 공급사는 채우는데 한진은 0 | ybtour 132934/132934 | (쓰는 코드 없음/읽기만) | parse2 departures[].child | 만듦 |
| ProductDeparture | infantPrice | 유아 가격 | 0/12139 ⚠다른 공급사는 채우는데 한진은 0 | ybtour 121500/132934 | scripts/hanjintour-ingest-pending.ts:151:; lib/hanjintour-parse.ts:138: | parse2 departures[].infant | 만듦(한진 DB 0) |
| ProductDeparture | statusRaw | 상태 원문 | 12139/12139 | verygoodtour 15047/15047 | scripts/parse2-hanjin-screen-compare-1206c.ts:43:; lib/hanjintour-register.ts:64: | parse2 departures[].status.raw | 만듦 |
| ProductDeparture | outboundFlightNo | 가는편 편명 | 0/12139 ⚠다른 공급사는 채우는데 한진은 0 | hanatour 7076/13065 | (쓰는 코드 없음/읽기만) | content.flight.out.flightNo | 만듦(한진 DB 0) |
| ProductDeparture | inboundFlightNo | 오는편 편명 | 0/12139 | modetour 1561/11537 | (쓰는 코드 없음/읽기만) | content.flight.in.flightNo | 만듦(한진 DB 0) |
| ProductDeparture | carrierName | 항공사 | 243/12139 | naeiltour 10785/10785 | lib/hanjintour-register.ts:333:; lib/hanjintour-register.ts:339: | content.flight.*.airline | 만듦(한진 DB 0) |
| ProductDeparture | outboundDepartureAirport | 가는편 출발공항 | 0/12139 | modetour 1561/11537 | lib/register-pending-pre-photo-self-heal.ts:177: | content.flight.out.depAirport | 만듦(한진 DB 0) |
| ProductDeparture | outboundArrivalAirport | 가는편 도착공항 | 0/12139 | modetour 1561/11537 | (쓰는 코드 없음/읽기만) | content.flight.out.arrAirport | 만듦(한진 DB 0) |
| ProductDeparture | inboundDepartureAirport | 오는편 출발공항 | 0/12139 | modetour 1561/11537 | (쓰는 코드 없음/읽기만) | content.flight.in.depAirport | 만듦(한진 DB 0) |
| ProductDeparture | inboundArrivalAirport | 오는편 도착공항 | 0/12139 | modetour 1561/11537 | (쓰는 코드 없음/읽기만) | content.flight.in.arrAirport | 만듦(한진 DB 0) |
| ProductDeparture | outboundDepartureAt | 가는편 출발시각 | 0/12139 | modetour 1764/11537 | (쓰는 코드 없음/읽기만) | content.flight.out.depTime (+출발일) | 만듦(한진 DB 0) |
| ProductDeparture | outboundArrivalAt | 가는편 도착시각 | 0/12139 | modetour 1561/11537 | (쓰는 코드 없음/읽기만) | content.flight.out.arrTime | 만듦(한진 DB 0) |
| ProductDeparture | inboundDepartureAt | 오는편 출발시각 | 0/12139 | modetour 1561/11537 | (쓰는 코드 없음/읽기만) | content.flight.in.depTime | 만듦(한진 DB 0) |
| ProductDeparture | inboundArrivalAt | 오는편 도착시각 | 0/12139 | modetour 1764/11537 | (쓰는 코드 없음/읽기만) | content.flight.in.arrTime | 만듦(한진 DB 0) |
| ProductDeparture | minPax | 최소 출발 인원 | 0/12139 ⚠다른 공급사는 채우는데 한진은 0 | hanatour 12662/13065 | (쓰는 코드 없음/읽기만) | content.minPax (event-detail minNope) | 만듦(이번 PR에서 추가) |
| ProductDeparture | seatCount | 잔여 좌석 | 0/12139 ⚠다른 공급사는 채우는데 한진은 0 | hanatour 12662/13065 | (쓰는 코드 없음/읽기만) | (출발일별 요청 필요 — 정기 수집) | 가격금지(정기수집) |

## 다른 공급사는 가져오는데 한진 기존 코드는 비어 있던 칸 (새 파서 대상)
- Product.duration(박·일 문자열)
- Product.summary(상품 요약(우리가 쓰는 글))
- Product.highlightPoints(핵심 포인트)
- Product.includedText(포함사항)
- Product.excludedText(불포함사항)
- Product.shoppingCount(쇼핑 횟수)
- Product.shoppingItems(쇼핑 품목)
- Product.hasOptionalTours(선택관광 유무)
- Product.optionalToursStructured(선택관광(이름·금액·통화))
- Product.hotelSummaryRaw(호텔 요약)
- Product.mandatoryLocalFee(현지 지불(가이드 경비))
- ItineraryDay.accommodation(숙박)
- ItineraryDay.mealSummaryText(식사 요약)
- ProductDeparture.childBedPrice(아동 베드)
- ProductDeparture.childNoBedPrice(아동 노베드)
- ProductDeparture.infantPrice(유아 가격)
- ProductDeparture.outboundFlightNo(가는편 편명)
- ProductDeparture.minPax(최소 출발 인원)
- ProductDeparture.seatCount(잔여 좌석)

## 일정(schedule JSON) 일차 칸 — 한진 DB 1,470일 기준
| 키 | 채움 | 새 파서 출력 칸 |
|---|---|---|
| breakfastText | 1209/1263 | days[].breakfast |
| cities | 791/949 | places[].city |
| day | 1470/1470 | days[].day |
| description | 1394/1470 | days[].body(원문)→요약은 다시 씀 |
| dinnerText | 1198/1250 | days[].dinner |
| hotels | 690/949 | days[].hotels |
| hotelText | 998/1141 | days[].hotels |
| imageKeyword | 1040/1470 | places[] 에서만 파생(상품명·제목·생성문장 금지) |
| imageKeyword2 | 474/1442 | places[] 에서만 파생 |
| lunchText | 1202/1252 | days[].lunch |
| meals | 1470/1470 | days[].breakfast·lunch·dinner |
| mealSummaryText | 931/945 | content.mealSummary |
| routeText | 1393/1470 | places[] 이어 붙임(원문 방문지) |
| spots | 618/949 | places[].name |
| title | 1383/1470 | (일차 제목 — 원문 trdstn 첫 줄·생성) |

사진 칸(imageUrl·imageSource·imageManualSelected·imagePhotographer 등)은 파서 칸이 아니므로 새 파서는 쓰지도 지우지도 않는다 — 기존 등록 경로의 병합 규칙 그대로(`lib/hanjintour-itinerary.ts:269` mergeHanjintourScheduleKeepingExisting 은 image* 를 덮어쓰지 않음, `lib/hanjintour-register.ts:350-380`·`lib/upsert-itinerary-days-hanatour.ts:93-131` heroImageBundle 보호).
