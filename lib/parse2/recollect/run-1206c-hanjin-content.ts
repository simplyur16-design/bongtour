/**
 * 한진 내용 전용 수집(1206c-hanjin-content) — 봉실장 00:52 'A 결정'(사장님 00:17 「한공급사의 상품의 내용을 다 가져오는것 확인」).
 * 상품마다 상세 화면을 열고 일정표·호텔&관광정보·선택관광·쇼핑정보·준비물&유의사항 탭을 눌러 화면 글자·HTML·화면이 받은 공개 JSON
 * (event-detail·schedule·schedule-detail·need-item-and-caution)을 NCloud 비공개(hanjintour/<코드>/<해시>.json)에 **상품 하나 끝날 때마다** 저장한다.
 * - 출발일 변경 모달·달력·날짜 클릭·출발일별 가격 요청 0. DB 쓰기 0(이 파일은 DB 를 받지 않는다). 실행 행은 trigger 쪽만 쓴다.
 * - 막힘 신호(403·429·5xx·차단 페이지·빈 화면·메인 넘어감·요소 없음)는 그 자리에서 정지, 재시도·회피 없음. 정지 화면 HTML·스크린샷은 hanjintour-screen-block/ 에 남는다.
 * - 횟수 상한으로 멈추지 않는다(동작 간격 4~7초·시간당 300 은 lib/hanjintour-screen/guard.ts 가 대기로 지킨다).
 * - 코드 오류로 3상품 연속 실패하면 멈춘다(요청 횟수 상한이 아니라 실행기 고장 보호).
 */
import { rawObjectKey } from '@/lib/parse2/recollect/run-1206'
import { stripHanjintourScreenImages } from '@/lib/hanjintour-screen/strip-images'
import type { RecollectTarget } from '@/lib/parse2/recollect/targets-1206'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

export type HanjinContentTarget = Extract<RecollectTarget, { kind: 'hanjin-flight' }>

export type HanjinContentCollectResult = {
  raw?: HanjintourScreenRaw
  /** 분류 번호를 못 찾는 등 막힘이 아닌 건너뜀 사유 */
  skipReason?: string
  stop?: { reason: string; url: string; blockKeys: string[] }
}

export type HanjinContentOps = {
  now(): Date
  /** DB 읽기만: 상품의 등록 상태(없으면 null). 이미 등록된 상품은 원문을 새로 받지 않는다(사장님 01:04 「이미 등록된것들을 검증하지말고」) */
  productState(productId: string): Promise<string | null>
  collect(target: HanjinContentTarget): Promise<HanjinContentCollectResult>
  putPrivateJson(objectKey: string, value: unknown): Promise<void>
}

export type HanjinContentStatus = 'saved' | 'saved_partial' | 'skipped' | 'product_missing' | 'registered_skipped' | 'stopped' | 'error' | 'not_run'

export type HanjinContentRow = {
  code: string
  productId: string
  status: HanjinContentStatus
  rawKey: string | null
  blockKeys: string[]
  /** 화면이 받은 공개 JSON 4종이 원문에 있는지 */
  apis: { eventDetail: boolean; schedule: boolean; scheduleDetail: boolean; needItem: boolean }
  tabs: { label: string; clicked: boolean; html: boolean }[]
  /** 저장 직전에 지운 공급사 사진 주소 칸·태그 수 */
  imageFieldsStripped?: number
  failures: string[]
  detail?: string
}

export type HanjinContentReport = {
  runId: string
  startedAt: string
  finishedAt: string | null
  jobsPlanned: number
  jobsRun: number
  counts: Record<HanjinContentStatus, number>
  stop: { reason: string; url: string } | null
  /** 이 실행이 DB 상품 칸에 쓴 것: 항상 0 */
  dbProductWrites: 0
  rows: HanjinContentRow[]
}

const API = '/api/v1/dp/display'
const has = (raw: HanjintourScreenRaw, p: string) => raw.network.some((n) => n.status === 200 && n.json != null && n.path === `${API}/${p}`)

export function apisPresent(raw: HanjintourScreenRaw): HanjinContentRow['apis'] {
  return { eventDetail: has(raw, 'event-detail'), schedule: has(raw, 'schedule'), scheduleDetail: has(raw, 'schedule-detail'), needItem: has(raw, 'need-item-and-caution') }
}

export const HANJIN_CONTENT_MAX_CONSECUTIVE_ERRORS = 3

/**
 * 내용 수집 때 화면 세션에 넘기는 옵션 — 메인 → 목록 → 상세 사람 경로(분류 번호 dspCtgNo 는 그 흐름에서 한진 페이지가 준 목록 응답으로 확인한 값).
 * content3(2026-12-07 03:55)는 dspCtgNo 없이 상세로 바로 들어갔다가, 한진 페이지가 chk-event isDsp=false 로 부르고 스스로 메인으로 돌려보내 상세가 안 열렸다.
 * 달력·날짜 클릭 없음(months 0), 일정 탭 글자 읽기 없음, 내용 탭만 누름(contentTabs). 상세가 안 열린 상품은 그 상품만 기록하고 넘어간다.
 */
export function hanjinContentCollectOptions(
  target: HanjinContentTarget,
  dspCtgNo: string,
): { gdsNo: string; evtNo: string; dspCtgNo: string; months: 0; schedule: false; contentTabs: true; continueAfterDetailNotRendered: true } {
  return { gdsNo: target.code, evtNo: target.evtNo, dspCtgNo, months: 0, schedule: false, contentTabs: true, continueAfterDetailNotRendered: true }
}

/** 상품 하나만 못 연 것(차단 신호 아님) — 그 상품은 사유만 기록하고 다음 상품으로 간다. 나머지 정지(403·429·5xx·차단 페이지·빈 화면·연결 실패·요소 없음)는 전체 정지 */
export const HANJIN_CONTENT_PRODUCT_LEVEL_STOPS: readonly string[] = ['detail_not_rendered']

export async function runHanjinContent(
  ops: HanjinContentOps,
  targets: readonly HanjinContentTarget[],
  opts: {
    runId: string
    reportKey: string
    /** 1207 전체 수집(사장님 23:33 「한진 147 코드 바꾸고 배포해」): 등록 상품도 받는다. 기본은 기존대로 건너뜀 */
    allowRegistered?: boolean
    /** 이 시각이 되면 새 상품을 열지 않고 멈춘다(02:00 정기 수집과 안 겹치게 01:45 KST) */
    deadline?: Date
    /** 이어 받기: 이전 실행에서 이미 저장된 줄(보고서를 누적으로 유지 — 다시 이어 받을 때 건너뛰기용). 요청 0 */
    priorRows?: readonly HanjinContentRow[]
  },
): Promise<HanjinContentReport> {
  const rows: HanjinContentRow[] = [...(opts.priorRows ?? [])]
  let stop: HanjinContentReport['stop'] = null
  let consecutiveErrors = 0
  const startedAt = ops.now().toISOString()
  const counts = (): HanjinContentReport['counts'] => {
    const c: HanjinContentReport['counts'] = { saved: 0, saved_partial: 0, skipped: 0, product_missing: 0, registered_skipped: 0, stopped: 0, error: 0, not_run: 0 }
    for (const r of rows) c[r.status] += 1
    return c
  }
  const report = (finished: boolean): HanjinContentReport => ({
    runId: opts.runId,
    startedAt,
    finishedAt: finished ? ops.now().toISOString() : null,
    jobsPlanned: targets.length + (opts.priorRows?.length ?? 0),
    jobsRun: rows.filter((r) => r.status !== 'not_run').length,
    counts: counts(),
    stop,
    dbProductWrites: 0,
    rows,
  })

  for (const target of targets) {
    const row: HanjinContentRow = {
      code: target.code,
      productId: target.productId,
      status: 'not_run',
      rawKey: null,
      blockKeys: [],
      apis: { eventDetail: false, schedule: false, scheduleDetail: false, needItem: false },
      tabs: [],
      failures: [],
    }
    rows.push(row)
    if (stop) continue
    if (opts.deadline && ops.now().getTime() >= opts.deadline.getTime()) {
      stop = { reason: 'deadline_0145_kst', url: '' }
      continue
    }
    try {
      const state = await ops.productState(target.productId)
      if (state === null) {
        row.status = 'product_missing'
        continue
      }
      if (state === 'registered' && !opts.allowRegistered) {
        row.status = 'registered_skipped'
        row.detail = '이미 등록된 상품 — 공급사 요청 없음'
        continue
      }
      const got = await ops.collect(target)
      consecutiveErrors = 0
      if (got.raw) {
        // 상품 하나 끝날 때마다 바로 저장(재시작·정지에도 받은 원문은 남는다). 정지 화면이어도 받은 데까지 저장.
        // 공급사 사진 주소는 저장하지 않는다(strip-images.ts): 저장 직전에 제거
        const stripped = stripHanjintourScreenImages(got.raw)
        const body = JSON.stringify(stripped.raw)
        const key = rawObjectKey('hanjintour', target.code, body)
        await ops.putPrivateJson(key, stripped.raw)
        row.imageFieldsStripped = stripped.counts.jsonFields + stripped.counts.htmlTags
        row.rawKey = key
        row.apis = apisPresent(got.raw)
        row.tabs = (got.raw.tabs ?? []).map((t) => ({ label: t.label, clicked: t.clicked, html: t.html != null }))
        row.failures = got.raw.failures.slice(0, 10)
      }
      if (got.stop && HANJIN_CONTENT_PRODUCT_LEVEL_STOPS.includes(got.stop.reason)) {
        row.status = 'skipped'
        row.blockKeys = got.stop.blockKeys
        row.detail = `hanjintour_screen_${got.stop.reason} (상품 단위 — 다음 상품으로 계속)`
      } else if (got.stop) {
        row.status = 'stopped'
        row.blockKeys = got.stop.blockKeys
        row.detail = `hanjintour_screen_${got.stop.reason}`
        stop = { reason: got.stop.reason, url: got.stop.url }
      } else if (!got.raw) {
        row.status = 'skipped'
        row.detail = (got.skipReason ?? 'no_raw').slice(0, 300)
      } else {
        const a = row.apis
        const complete = a.eventDetail && a.schedule && a.scheduleDetail && a.needItem && row.tabs.length > 0 && row.tabs.every((t) => t.clicked) && row.failures.length === 0
        row.status = complete ? 'saved' : 'saved_partial'
      }
    } catch (e) {
      row.status = 'error'
      row.detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      consecutiveErrors += 1
      if (consecutiveErrors >= HANJIN_CONTENT_MAX_CONSECUTIVE_ERRORS) stop = { reason: `consecutive_errors:${row.detail}`.slice(0, 200), url: '' }
    }
    // 진행 보고서도 상품 끝날 때마다 덮어쓴다(중간에 프로세스가 죽어도 어디까지 했는지 남음)
    try {
      await ops.putPrivateJson(opts.reportKey, report(false))
    } catch {
      /* 보고서 저장 실패는 최종 보고서 저장에서 다시 시도 */
    }
  }
  const final = report(true)
  await ops.putPrivateJson(opts.reportKey, final)
  return final
}
