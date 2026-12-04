import { getBongtourCronSecret, isAuthorizedCronRequest } from '@/lib/cron-auth'
import { jsonWithLeakGuard } from '@/lib/public-response-guard'
import {
  ICN_TERMINAL_TABLE_CHECK_CRON_ENV,
  isIcnTerminalOfficialTableCheckCronEnabled,
  runIcnTerminalOfficialTableCheck,
} from '@/lib/icn-terminal-official-table-check'

export const dynamic = 'force-dynamic'

/**
 * POST /api/cron/icn-terminal-official-table-check
 * airport.kr 취항정보와 lib/icn-terminal.ts 표를 대조하고 차이만 로그한다(표 자동 변경 없음).
 * 기본 비활성. 켜려면 운영 환경에 ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON=1 을 설정한다(별도 승인).
 * env 가 있을 때만 워커가 매주 월요일 08:00(KST) 타이머를 등록하고 Header x-bongtour-cron-secret 로 호출한다.
 * env 가 없으면 타이머를 등록하지 않는다. 저장소 env·GitHub 워크플로에는 넣지 않는다. 표 자동 변경 없음.
 */
export async function POST(req: Request) {
  if (!getBongtourCronSecret()) {
    return jsonWithLeakGuard(
      { error: 'cron_secret_unconfigured' },
      'cron-icn-terminal-official-table-check',
      { status: 401 },
    )
  }
  if (!isAuthorizedCronRequest(req)) {
    return jsonWithLeakGuard({ error: 'unauthorized' }, 'cron-icn-terminal-official-table-check', {
      status: 401,
    })
  }
  if (!isIcnTerminalOfficialTableCheckCronEnabled()) {
    return jsonWithLeakGuard(
      {
        ok: true,
        skipped: true,
        reason: 'cron_disabled',
        enableWith: `${ICN_TERMINAL_TABLE_CHECK_CRON_ENV}=1`,
      },
      'cron-icn-terminal-official-table-check',
    )
  }
  try {
    const result = await runIcnTerminalOfficialTableCheck()
    return jsonWithLeakGuard(
      { ok: true, skipped: false, autoChanged: false, diffCount: result.diffs.length, counts: {
        officialPassenger: result.officialPassenger,
        officialCargo: result.officialCargo,
        ssotCount: result.ssotCount,
      } },
      'cron-icn-terminal-official-table-check',
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return jsonWithLeakGuard(
      { error: 'check_failed', message },
      'cron-icn-terminal-official-table-check',
      { status: 500 },
    )
  }
}
