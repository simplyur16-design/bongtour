/**
 * 인천국제공항공사 취항정보(airport.kr) 여객 터미널 배정표를 받아 `lib/icn-terminal.ts` SSOT 와 대조한다.
 * 바뀐 항목은 로그만 남기고 표를 자동으로 고치지 않는다.
 *
 * 크론은 기본 꺼짐. 켜는 방법(env 값은 저장소에 넣지 않음):
 *   ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON=1
 * 을 운영 환경에만 설정한다(켜기는 별도 승인, 저장소 env·워크플로에 넣지 않음).
 * env 가 있을 때만 워커가 매주 월요일 08:00(KST, Asia/Seoul) 타이머를 등록하고
 * POST /api/cron/icn-terminal-official-table-check (헤더 x-bongtour-cron-secret)를 호출한다.
 * env 가 없으면 타이머를 등록하지 않는다. 수동은
 * `npx tsx scripts/icn-terminal-official-table-check.ts`.
 * 표는 자동으로 고치지 않는다.
 */
import {
  ICN_TERMINAL_SOURCE_URL,
  ICN_TERMINAL_TABLE,
  ICN_TERMINAL_TABLE_VERIFIED_AT,
  kstTodayYmd,
  resolveIcnTerminal,
  type IcnTerminalCode,
} from '@/lib/icn-terminal'

export const ICN_TERMINAL_TABLE_CHECK_LOG_KEY = 'icn-terminal-official-table-check'
export const ICN_TERMINAL_TABLE_CHECK_CRON_ENV = 'ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON'
/** 매주 월요일 08:00 KST. node-cron + timezone Asia/Seoul. */
export const ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_EXPR = '0 8 * * 1'
export const ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_TZ = 'Asia/Seoul'
/** airport.kr fetch 제한(ms). */
export const ICN_TERMINAL_TABLE_CHECK_FETCH_TIMEOUT_MS = 20_000

export type OfficialAirportKrAirlineRow = {
  name: string
  iata: string
  icao: string
  nation: string
  terminalRaw: string
  terminal: IcnTerminalCode | 'cargo' | 'unknown'
}

export type IcnTerminalTableDiff = {
  kind: 'missing_in_ssot' | 'terminal_mismatch' | 'extra_in_ssot'
  iata: string
  officialName?: string
  officialTerminal?: string
  ssotName?: string
  ssotTerminal?: string | null
}

export type IcnTerminalTableCheckResult = {
  checkedAtKst: string
  sourceUrl: string
  officialPassenger: number
  officialCargo: number
  officialUnknown: number
  ssotCount: number
  diffs: IcnTerminalTableDiff[]
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
}

function cleanCell(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
}

function classifyOfficialTerminal(raw: string): OfficialAirportKrAirlineRow['terminal'] {
  const t = raw.replace(/\s+/g, '')
  if (/cargo|화물/i.test(t)) return 'cargo'
  if (/제?\s*1|T1/.test(t)) return 'T1'
  if (/제?\s*2|T2/.test(t)) return 'T2'
  return 'unknown'
}

/** airport.kr 취항정보 리스트 HTML → 항공사 행. */
export function parseAirportKrAirlineListHtml(html: string): OfficialAirportKrAirlineRow[] {
  const rows: OfficialAirportKrAirlineRow[] = []
  const re =
    /<div class="name">\s*([^<]+?)\s*<\/div>[\s\S]*?국적\s*:\s*<\/i>([^<]*)[\s\S]*?IATA\s*:\s*<\/i>([^<]*)[\s\S]*?ICAO\s*:\s*<\/i>([\s\S]*?)<\/div>[\s\S]*?터미널\s*:\s*<\/i>([\s\S]*?)<\/div>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const name = cleanCell(m[1] ?? '')
    const nation = cleanCell(m[2] ?? '')
    const iata = cleanCell(m[3] ?? '').toUpperCase()
    const icao = cleanCell(m[4] ?? '').toUpperCase()
    const terminalRaw = cleanCell(m[5] ?? '')
    if (!iata && !name) continue
    rows.push({
      name,
      iata,
      icao,
      nation,
      terminalRaw,
      terminal: classifyOfficialTerminal(terminalRaw),
    })
  }
  return rows
}

export function diffOfficialTerminalTable(
  official: readonly OfficialAirportKrAirlineRow[],
  asOf: string = kstTodayYmd(),
): IcnTerminalTableCheckResult {
  const passenger = official.filter((r) => r.terminal === 'T1' || r.terminal === 'T2')
  const cargo = official.filter((r) => r.terminal === 'cargo')
  const unknown = official.filter((r) => r.terminal === 'unknown')
  const officialByIata = new Map<string, OfficialAirportKrAirlineRow>()
  for (const r of passenger) {
    if (r.iata) officialByIata.set(r.iata, r)
  }
  const diffs: IcnTerminalTableDiff[] = []
  const seen = new Set<string>()
  for (const r of passenger) {
    if (!r.iata || seen.has(r.iata)) continue
    seen.add(r.iata)
    const resolved = resolveIcnTerminal({ iata: r.iata, date: asOf })
    if (resolved.status !== 'confirmed') {
      diffs.push({
        kind: 'missing_in_ssot',
        iata: r.iata,
        officialName: r.name,
        officialTerminal: r.terminal,
      })
      continue
    }
    if (resolved.terminal !== r.terminal) {
      diffs.push({
        kind: 'terminal_mismatch',
        iata: r.iata,
        officialName: r.name,
        officialTerminal: r.terminal,
        ssotName: resolved.airlineNameKo,
        ssotTerminal: resolved.terminal,
      })
    }
  }
  for (const rec of ICN_TERMINAL_TABLE) {
    const off = officialByIata.get(rec.iata)
    if (off) continue
    const cargoHit = cargo.find((c) => c.iata === rec.iata)
    // 공식 목록에 화물로만 있거나 아예 없으면 extra 로 남긴다(자동 삭제 없음).
    diffs.push({
      kind: 'extra_in_ssot',
      iata: rec.iata,
      ssotName: rec.nameKo,
      officialName: cargoHit?.name,
      officialTerminal: cargoHit ? cargoHit.terminalRaw : undefined,
    })
  }
  return {
    checkedAtKst: asOf,
    sourceUrl: ICN_TERMINAL_SOURCE_URL,
    officialPassenger: passenger.length,
    officialCargo: cargo.length,
    officialUnknown: unknown.length,
    ssotCount: ICN_TERMINAL_TABLE.length,
    diffs,
  }
}

export function logIcnTerminalTableCheck(result: IcnTerminalTableCheckResult): void {
  console.info(
    `[${ICN_TERMINAL_TABLE_CHECK_LOG_KEY}]`,
    JSON.stringify({
      key: ICN_TERMINAL_TABLE_CHECK_LOG_KEY,
      verifiedAt: ICN_TERMINAL_TABLE_VERIFIED_AT,
      checkedAtKst: result.checkedAtKst,
      sourceUrl: result.sourceUrl,
      officialPassenger: result.officialPassenger,
      officialCargo: result.officialCargo,
      officialUnknown: result.officialUnknown,
      ssotCount: result.ssotCount,
      diffCount: result.diffs.length,
      diffs: result.diffs,
      autoChanged: false,
    }),
  )
}

export function isIcnTerminalOfficialTableCheckCronEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const v = String(env[ICN_TERMINAL_TABLE_CHECK_CRON_ENV] ?? '').trim()
  return v === '1' || v.toLowerCase() === 'true'
}

export async function fetchAirportKrAirlineListHtml(
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const res = await fetcher(ICN_TERMINAL_SOURCE_URL, {
    headers: { 'user-agent': 'bongtour-icn-terminal-table-check/1.0' },
    signal: AbortSignal.timeout(ICN_TERMINAL_TABLE_CHECK_FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`airport.kr HTTP ${res.status}`)
  return res.text()
}

export async function runIcnTerminalOfficialTableCheck(opts?: {
  html?: string
  fetchImpl?: typeof fetch
  asOf?: string
}): Promise<IcnTerminalTableCheckResult> {
  const html = opts?.html ?? (await fetchAirportKrAirlineListHtml(opts?.fetchImpl))
  const official = parseAirportKrAirlineListHtml(html)
  const result = diffOfficialTerminalTable(official, opts?.asOf)
  logIcnTerminalTableCheck(result)
  return result
}
