import type { HanjintourDepartureCardSnapshot } from '@/lib/hanjintour-screen/legacy/hanjintour-types'

export type { HanjintourDepartureCardSnapshot }

/** 화면이 스스로 부른 공개 JSON 응답(사람이 화면을 열 때 브라우저가 받는 것 그대로). 헤더·쿠키는 저장하지 않는다. */
export type HanjintourScreenNetworkRow = {
  at: string
  method: string
  status: number
  path: string
  query: string | null
  requestBody: string | null
  /** /api/v1/dp/display/* 응답 본문(JSON 해석된 값). 해석 실패면 null */
  json: unknown
}

export type HanjintourScreenDateClick = {
  label: string
  iso: string | null
  cellPrice: number | null
  listAfterText: string | null
  cards: HanjintourDepartureCardSnapshot[]
}

export type HanjintourScreenMonth = {
  ym: string | null
  calendarText: string | null
  clicks: HanjintourScreenDateClick[]
}

/** 내용 전용 수집(contentTabs)에서 탭 하나를 눌러 읽은 화면 */
export type HanjintourScreenTabSnap = {
  label: string
  /** 그 탭 글자를 가진 누를 곳을 찾아 눌렀는가 */
  clicked: boolean
  at: string
  /** 누른 뒤 화면 본문 글자 */
  text: string | null
  /** 누른 뒤 화면 HTML 전체(선택관광·쇼핑정보·준비물&유의사항 탭만 저장, 나머지는 null) */
  html: string | null
}

/** NCloud `hanjintour/<코드>/<해시>.json` 으로 저장되는 화면 원문 한 건 */
export type HanjintourScreenRaw = {
  kind: 'hanjintour-screen'
  version: 1
  gdsNo: string
  evtNo: string | null
  url: string
  finalUrl: string | null
  mainStatus: number | null
  collectedAt: string
  userAgent: string
  pageHtml: string | null
  pageText: string | null
  modalText: string | null
  modalHtml: string | null
  months: HanjintourScreenMonth[]
  scheduleText: string | null
  /** 내용 전용 수집에서 눌러 읽은 탭들(일정표·호텔&관광정보·선택관광·쇼핑정보·준비물&유의사항). 없으면 undefined */
  tabs?: HanjintourScreenTabSnap[]
  network: HanjintourScreenNetworkRow[]
  log: string[]
  failures: string[]
  /** 막힘 사유. artifacts = 그 화면 HTML·스크린샷 NCloud 키(hanjintour-screen-block/<코드>/<시각>.html·.png) */
  stop: { reason: string; url: string; at: string; artifacts?: string[] } | null
}

/** 막힘(차단·메인 넘어감·빈 화면 등)으로 멈춘 그 순간의 화면 */
export type HanjintourScreenBlockCapture = {
  gdsNo: string | null
  reason: string
  url: string
  finalUrl: string | null
  at: string
  html: string | null
  png: Buffer | null
  /** 이 화면에서 브라우저가 스스로 겪은 실패(요청 실패·화면 오류·콘솔 오류) 요약 — 원인 확인용, 주소는 쿼리 없이 */
  diag?: string[]
  /** 멈춘 화면에서 받은 한진 응답(주소는 호스트+경로만·상태·시각·종류). 쿠키·헤더·쿼리·본문 없음 — hanjin-list-wait-diag-1208 */
  network?: HanjintourScreenNetSummaryRow[]
}

export type HanjintourScreenNetSummaryRow = { at: string; method: string; status: number; path: string; type: string }
