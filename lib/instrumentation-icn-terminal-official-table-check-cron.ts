/**
 * airport.kr 취항정보 대조 크론 — 매주 월요일 08:00 (Asia/Seoul).
 * 스케줄은 워커(background)에 등록하고, ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON=1 일 때만
 * POST /api/cron/icn-terminal-official-table-check 를 호출한다. 표 자동 변경 없음.
 *
 * REGRESSION-FREEZE[icn-terminal-mixed-weekly-1204]
 */
import { getInternalLoopbackOrigin } from '@/lib/internal-loopback-origin'
import {
  ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_EXPR,
  ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_TZ,
  ICN_TERMINAL_TABLE_CHECK_LOG_KEY,
  isIcnTerminalOfficialTableCheckCronEnabled,
} from '@/lib/icn-terminal-official-table-check'

export function startInstrumentationIcnTerminalOfficialTableCheckCron(): void {
  if (process.env.DISABLE_INSTRUMENTATION_ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON === '1') {
    return
  }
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
    console.warn(`[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] skip: BONGTOUR_CRON_SECRET`)
    return
  }
  const path = '/api/cron/icn-terminal-official-table-check'
  const base = getInternalLoopbackOrigin()
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'x-bongtour-cron-secret': secret },
    })
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; skipped?: boolean; error?: string }
    console.log(`[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] ${path}`, res.status, j)
  } catch (e) {
    console.error(`[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}-cron] ${path} error`, e)
  }
}
