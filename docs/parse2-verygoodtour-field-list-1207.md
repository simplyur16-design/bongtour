# 참좋은여행(verygoodtour) — 기존 파서가 저장·화면에 쓰는 칸 목록 (2026-12-07)

기준·완료 판정은 하나·노랑·모두와 같다: 칸마다 값 또는 사유, fail 0. 등록 상품은 대조에서 뺐고 칸 목록만 DB 읽기로 확인했다.
**원문은 저장돼 있다**: `Product.rawMeta.structuredSignals.flightStructured.rawFlightLines[1]` 에 상세 페이지 전체 글(27~56KB, 공백이 접혀 표 칸 경계는 없음). 그래서 이번 파서는 공급사 요청 없이 저장 원문만 읽는다(`lib/parse2/verygoodtour/content.ts`).

| 칸 | 기존 저장 위치(file:line) | 새 파서 | 비고 |
|---|---|---|---|
| 일차 제목·본문·도시 | lib/upsert-itinerary-days-verygoodtour.ts:78-80 (city·summaryTextRaw·poiNamesRaw) | `verygoodDaySections` | 일차 머리 `N일차 YYYY년 MM월 DD일 (요) 경로` |
| 조식·중식·석식 | upsert-itinerary-days-verygoodtour.ts:84-86 | `contentDays` (MEAL_TAIL_RE) | 각각 값. 값에 공백·괄호·+ 가 있어도 자름 |
| 호텔(일차별) | upsert-itinerary-days-verygoodtour.ts:83 hotelText, lib/day-hotel-plans-verygoodtour.ts | `pickHotelName` | 「호텔 투숙 및 휴식」·이름 속 「호텔 OR 동급」에 속지 않음. 「미정」 안내문은 호텔명 아님 |
| 포함 / 불포함 | lib/verygoodtour-register-flow.ts:1236-1237·1561-1562 | `verygoodIncludedExcluded` | 번호가 1로 다시 시작하는 곳이 불포함 |
| 1인실 추가요금 | verygoodtour-register-flow.ts:392-395 (singleRoomSurcharge*) | `singleRoom` | 가격표 「객실 1인 1실 사용 시 : N 원」 |
| 선택관광(이름·금액·통화) | verygoodtour-register-flow.ts:409,1240-1242, 추출 lib/verygoodtour-register-api-detail.ts:405-428·488-500·549 | `optionalTours` | 통화는 문구에서 읽음(옛 코드는 `$` 아니면 null→`$`) |
| 쇼핑 횟수·품목·장소 | verygoodtour-register-flow.ts:354-362 (shoppingStops·shoppingVisitCount) | `shopping` | 쇼핑안내리스트 표 |
| 항공 | verygoodtour-register-flow.ts:413 flightStructured | (기존 `parse.ts` 항공 칸) | 이번 PR 범위 아님 |
| 유의 mustKnow | verygoodtour-register-flow.ts:397-399 | `verygoodNotices` ([필독] 개수) | |
| 미팅 | verygoodtour-register-flow.ts:382-385 (meeting*Raw) | `verygoodNotices` | 일차 「미팅시간 : … 미팅장소 : …」+ 여행여정 「미팅장소 … 미팅장소보기」 |
| 최소 출발 인원·인솔자·예약 안내·아동 기준 | structuredSignals minimumDepartureText 등 | `verygoodNotices` | 페이지 「예약 시 주의사항」「최소출발 인원은 N명」「인솔자」「■ 아동요금 기준」 |
| 자유일 표시·머무는 도시·나라 | hasFreeTime·freeTimeSummaryText (verygoodtour-register-flow.ts:366) — 저장값은 신뢰 불가 | `verygoodFreeDay`·`verygoodStay` + common/free-day.ts | 옛 규칙 lib/register-schedule-day-summary-finalize.ts:848 계승 |
| 출발일별 가격 | lib/verygoodtour-departures.ts (#237 계열) | — | 이 PR 범위 아님. 가격 확인 러너는 별도 PR |
| 공급사 사진 주소 | 저장 0건 | — | 파서 칸이 아님 |
