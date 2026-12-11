/**
 * reg2 PR-1 — 기존 사진 판정 테스트 사례 옮기기(2026-12-06 16:31 사장님 "대충하지 말아라" 지시).
 * 기존 테스트 26파일·118사례가 기존 판정 함수에 넣었던 입력 360건(중복 제거)을 그대로 기록해 두고,
 * 같은 입력을 기존 운영 판정(①자동 등록 사진 부분 ∪ ②등록 전 사진 판정 ∪ ③heal 5단계)과 reg2 에 넣어 비교한다.
 * - 합격/보류 판정은 360건 모두 같아야 한다(느슨해짐 0).
 * - 기존 사유는 하나도 빠지면 안 된다(missing 0).
 * - reg2 에만 있는 사유는 아래 EXPLAINED 범주로만 허용하고, 건별 목록을 픽스처에 고정한다.
 */
import { describe, expect, it } from 'vitest'
import calls from './__fixtures__/legacy-photo-calls.json'
import { legacyPhotoPart, ownerStandardLegacyOut, replayRecord, rerunLegacy, type ReplayRecord } from './__fixtures__/legacy-replay-compare'

type Fx = ReplayRecord & { id: string; expect: { legacyOk: boolean; newOk: boolean; extra: string[] } }
const records = calls as unknown as Fx[]

/**
 * reg2 에만 있는 사유의 허용 범주(이유)
 * - 조기 종료: 기존 ①은 빈 칸이 있으면(photos_not_ready·photo_needed) 대표·일차 정책·도시 검사 전에 끝나
 *   다음 회차에야 보였다. reg2 는 채워진 칸을 같은 회차에 모두 본다(DESIGN §9).
 * - 내용 규칙: 사람·초상, 역사·군사·옛 사진, 다른 장소·다른 대상(16:02 지시, photo-subject-rules).
 */
const EARLY_RETURN = new Set([
  'cover_policy_failed', 'cover_city_unverified', 'cover_not_measured',
  'day_photo_policy_failed', 'day_photo_city_unverified', 'day_photo_not_measured',
])
const SUBJECT_RULE = new Set(['person_photo', 'other_place_landmark', 'irrelevant_subject', 'not_photo'])

describe('reg2 legacy replay — 기존 테스트 입력 360건', () => {
  it('픽스처 규모가 기록과 같다', () => {
    expect(records.length).toBe(360)
    expect(new Set(records.map((r) => r.test.split(' > ')[0])).size).toBe(26)
  })

  it.each(records.map((r) => [r.id, r] as const))('%s', (_id, r) => {
    const legacyNow = rerunLegacy(r)
    // 2026-12-11 ②: 지금 운영 판정 = 기록된 옛 출력에서 사장님 사진 기준 밖 사유(해상도·용량·측정 실패·허용 출처 목록)만 뺀 것
    if (legacyNow !== undefined) expect(legacyPhotoPart(r.fn, JSON.parse(JSON.stringify(legacyNow)))).toEqual(legacyPhotoPart(r.fn, ownerStandardLegacyOut(r.fn, r.out)))
    const x = replayRecord(r)
    expect(x.missing).toEqual([])
    expect(x.newOk).toBe(x.legacyOk)
    expect(x.legacyOk).toBe(r.expect.legacyOk)
    expect(x.extra).toEqual(r.expect.extra)
    for (const e of x.extra) {
      const ok = SUBJECT_RULE.has(e) || (x.earlyReturn === true && EARLY_RETURN.has(e))
      expect(ok, `${r.id} 설명 안 된 추가 사유 ${e} (${r.test})`).toBe(true)
    }
  })
})
