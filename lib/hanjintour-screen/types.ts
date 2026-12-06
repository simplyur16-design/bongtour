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
  network: HanjintourScreenNetworkRow[]
  log: string[]
  failures: string[]
  stop: { reason: string; url: string; at: string } | null
}
