/**
 * 한진 새 파서 내용 칸 → 공통 기준 칸 (빈 칸만 채우는 계획). 쓰기는 하지 않는다 — 호출부가 승인 뒤 patch 만 반영한다.
 * 입력은 저장된 화면 원문에서 extractHanjintourContent 가 읽은 값뿐(추정·LLM 없음). 이미 값이 있는 칸은 건드리지 않는다.
 * REGRESSION-FREEZE[register-standard-1207]: 한진 내용 칸 채움 계획(빈 칸만) — manifest
 */
import { hasValue } from '@/lib/parse2/common/spec'
import type { HanjinContent } from '@/lib/parse2/hanjintour/content'

/** Product 의 내용 칸(현재 값) */
export type HanjinExistingContentCells = {
  duration?: string | null
  includedText?: string | null
  excludedText?: string | null
  shoppingCount?: number | null
  shoppingItems?: string | null
  hotelSummaryRaw?: string | null
}

export type HanjinContentFillPlan = {
  /** 빈 칸에만 넣을 값 */
  patch: Partial<Record<keyof HanjinExistingContentCells, string | number>>
  /** 원문에 값이 없어 못 채운 칸(사유) */
  notInRaw: Record<string, string>
  /** 이미 값이 있어 건드리지 않은 칸 */
  keptExisting: string[]
}

const empty = (s: string | null | undefined) => !(typeof s === 'string' && s.trim())

export function planHanjinContentFill(existing: HanjinExistingContentCells, c: HanjinContent): HanjinContentFillPlan {
  const patch: HanjinContentFillPlan['patch'] = {}
  const notInRaw: Record<string, string> = {}
  const kept: string[] = []
  const put = (cell: keyof HanjinExistingContentCells, isEmpty: boolean, value: string | number | null, reason: string) => {
    if (!isEmpty) {
      kept.push(cell)
      return
    }
    if (value == null || value === '') notInRaw[cell] = reason
    else patch[cell] = value
  }
  put('duration', empty(existing.duration), hasValue(c.period) ? `${c.period.value.nights}박 ${c.period.value.days}일` : null, 'period 값 없음')
  put('includedText', empty(existing.includedText), hasValue(c.included) ? c.included.value.join('\n') : null, 'included 값 없음')
  put('excludedText', empty(existing.excludedText), hasValue(c.excluded) ? c.excluded.value.join('\n') : null, 'excluded 값 없음')
  put('shoppingCount', existing.shoppingCount == null, hasValue(c.shopping) ? c.shopping.value.count : null, 'shopping 값 없음')
  put('shoppingItems', empty(existing.shoppingItems), hasValue(c.shopping) && c.shopping.value.items.length ? c.shopping.value.items.join(', ') : null, '쇼핑 품목 없음')
  put('hotelSummaryRaw', empty(existing.hotelSummaryRaw), hasValue(c.hotelGrade) ? c.hotelGrade.value : null, 'hotelGrade 값 없음')
  return { patch, notInRaw, keptExisting: kept }
}
