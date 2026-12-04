/**
 * airport.kr 취항정보 대조 크론 — 매주 월요일 08:00 (Asia/Seoul).
 * ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON=1 일 때만 워커에 타이머를 등록하고
 * POST /api/cron/icn-terminal-official-table-check 를 호출한다.
 * env 가 없으면 타이머를 등록하지 않는다(스케줄만 만들어 두고 틱에서 건너뛰지 않음).
 * 표 자동 변경 없음. 켜기는 별도 승인(저장소 env·워크플로에 넣지 않음).
 *
 * REGRESSION-FREEZE[icn-terminal-mixed-weekly-1204]
 */
import { getInternalLoopbackOrigin } from '@/lib/internal-loopback-origin'
import {
  ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_EXPR,
  ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_TZ,
  ICN_TERMINAL_TABLE_CHECK_FETCH_TIMEOUT_MS,
  ICN_TERMINAL_TABLE_CHECK_LOG_KEY,
  isIcnTerminalOfficialTableCheckCronEnabled,
} from '@/lib/icn-terminal-official-table-check'

let started = false

export function startInstrumentationIcnTerminalOfficialTableCheckCron(): void {
  if (process.env.DISABLE_INSTRUMENTATION_ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON === '1') {
    return
  }
  // env 없으면 타이머를 등록하지 않는다.
  if (!isIcnTerminalOfficialTableCheckCronEnabled()) {
    return
  }
  if (started) return
  started = true
  void import('node-cron')
    .then((m) => {
      const cron = m.default
      cron.schedule(
        ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_EXPR,
        () => {
          void tickIcnTerminalOfficialTableCheckCron()
        },
        { timezone: ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_TZ },
      )
      console.log(
        `[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] registered: ${ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_EXPR} (${ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_TZ})`,
      )
    })
    .catch((e) => {
      started = false
      console.error(`[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] failed to load node-cron`, e)
    })
}

async function tickIcnTerminalOfficialTableCheckCron(): Promise<void> {
  if (!isIcnTerminalOfficialTableCheckCronEnabled()) {
    console.log(`[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] skip: cron disabled`)
    return
  }
  const secret = (process.env.BONGTOUR_CRON_SECRET ?? '').trim()
  if (!secret) {
    console.warn(`[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] skip: BONGTOUR_CRON_SECRET unset`)
    return
  }
  const path = '/api/cron/icn-terminal-official-table-check'
  const base = getInternalLoopbackOrigin()
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'x-bongtour-cron-secret': secret },
      signal: AbortSignal.timeout(ICN_TERMINAL_TABLE_CHECK_FETCH_TIMEOUT_MS),
    })
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; skipped?: boolean; error?: string }
    console.log(`[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] ${path}`, res.status, j)
  } catch (e) {
    console.error(`[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] ${path} error`, e)
  }
}
