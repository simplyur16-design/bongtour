import { describe, expect, it } from 'vitest'
import { parseLottetourScheduleDaysFromScheduleAjax } from '@/lib/lottetour-register-api-detail'

// 2026-12-07 롯데 원문(저장본 C35A261220KE031·G03A270115KE001) 마크업을 줄인 조각. 공급사 요청 0.
const dayBlock = (day: number, inner: string) =>
  `<dl id="sche_plan_${day}" class="day_plan"><dt>${day}일차</dt><dd>${inner}</dd></dl><!-- //day_plan -->`
const attractionButton = `<div class="btn_detail"><a href="#none" class="txt_link" onclick="javascript:openTourDestLayer('E','66212');">상세보기</a></div>`
const hotelCard = `<div class="info_box"><dl class="accordion"><dt><span>[숙박정보]</span> 포포인츠 바이 쉐라톤 타이베이 빠리(FOURPOINTS BY SHERATON BALI) <div class="btns"></div></dt><dd>${attractionButton}</dd></dl></div>`
const tbdList = `<th>숙박</th><td><i class="txt_red">총 2개의 예정</i> 숙박시설이 있습니다. <br/> <a href="#none" class="txt_link" onclick="javascript:openTourDestLayer('G','57564');">힐튼 타이베이 신반(Hilton Taipei Sinban)</a> <span class="txt_red">[미정]</span></td>`
const noHotel = `<th>숙박</th><td>미정 입니다.</td>`

describe('롯데 일차 호텔 이름', () => {
  it("관광지 '상세보기' 버튼 글자를 호텔로 쓰지 않고 [숙박정보] 카드의 호텔명을 쓴다", () => {
    const days = parseLottetourScheduleDaysFromScheduleAjax(dayBlock(1, `${attractionButton}${hotelCard}`))
    expect(days[0]?.hotelText).toBe('포포인츠 바이 쉐라톤 타이베이 빠리(FOURPOINTS BY SHERATON BALI)')
  })
  it("호텔 링크가 없고 '상세보기' 버튼만 있으면 호텔은 비운다(예전엔 '상세보기'가 저장됨)", () => {
    const days = parseLottetourScheduleDaysFromScheduleAjax(dayBlock(2, `${attractionButton}${noHotel}`))
    expect(days[0]?.hotelText).toBeNull()
  })
  it('호텔 링크 txt_link 가 있으면(버튼 글자 앞에 와도) 기존처럼 그 이름을 쓴다', () => {
    const days = parseLottetourScheduleDaysFromScheduleAjax(dayBlock(3, `${attractionButton}${tbdList}`))
    expect(days[0]?.hotelText).toBe('힐튼 타이베이 신반(Hilton Taipei Sinban)')
  })
  it('호텔 칸에 이름 링크만 있는 기존 형태는 그대로', () => {
    const html = dayBlock(1, `<th>숙박</th><td><a href="#none" class="txt_link" onclick="x">미사사 온천 사이키 벳칸(Yukai Resort)</a></td>`)
    expect(parseLottetourScheduleDaysFromScheduleAjax(html)[0]?.hotelText).toBe('미사사 온천 사이키 벳칸(Yukai Resort)')
  })
})
