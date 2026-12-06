/**
 * 승인 재수집(사장님 2026-12-06 21:03 「재수집하고 DB 반영 진행해」): 한진 행사 상세(event-detail) 상품당 1회.
 * 동시 1, 호출 간격 4~8초(클라이언트 기본 2.5~4초 + 추가 대기), 고정 UA(lib/hanjintour-http.ts:28),
 * 403·429·오류·빈 응답 1회에 즉시 멈춤(재시도 없음). 원문은 --out/<code>/<sha256 앞 16>.json 로 저장(덮어쓰기 없음).
 * 사용: npx tsx scripts/parse2-recollect-hanjintour.ts --plan=plan.json --out=dir --log=log.json
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createHanjintourClient } from '@/lib/hanjintour-http'
import { fetchHanjintourEventDetail } from '@/lib/hanjintour-api'
import { parseHanjintourFlightsFromEventDetail } from '@/lib/flight-parser-hanjintour'

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? ''
type PlanRow = { code: string; productId: string; evtNo: string; date: string }

async function main() {
  const plan = JSON.parse(fs.readFileSync(arg('plan'), 'utf8')) as PlanRow[]
  const outDir = arg('out')
  const max = Number(arg('max') || plan.length)
  // 연속 재시도 금지: 403·429·5xx 를 한 번 받으면 이후 실제 요청을 보내지 않는다(supplierFetch 재시도 1회도 공급사에 닿지 않음).
  let hardStop: Response | null = null
  const fetchOnce: typeof fetch = async (input, init) => {
    if (hardStop) return hardStop.clone()
    const res = await fetch(input, init)
    if (res.status === 403 || res.status === 429 || res.status >= 500) hardStop = res.clone()
    return res
  }
  const c = createHanjintourClient({ fetchImpl: fetchOnce })
  const log: Array<Record<string, unknown>> = []
  let stop: string | null = null
  for (const [i, row] of plan.slice(0, max).entries()) {
    if (hardStop) { stop = 'hard-stop status'; break }
    if (i > 0) await new Promise((r) => setTimeout(r, 1500 + Math.floor(Math.random() * 3000)))
    const at = new Date().toISOString()
    try {
      const body = await fetchHanjintourEventDetail(c, row.evtNo)
      const text = JSON.stringify(body)
      const flights = parseHanjintourFlightsFromEventDetail(body)
      if (!body || text === '{}' || text === 'null' || text.length < 20) {
        log.push({ ...row, at, status: 'empty' })
        stop = `empty ${row.code}`
        break
      }
      const hash = createHash('sha256').update(text).digest('hex').slice(0, 16)
      const dir = path.join(outDir, row.code)
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, `${hash}.json`)
      if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ supplier: 'hanjintour', part: 'event-detail', evtNo: row.evtNo, fetchedAt: at, body }))
      log.push({ ...row, at, status: 'ok', file, hasFlights: !!flights, ob: flights?.outbound?.flightNo ?? null, ib: flights?.inbound?.flightNo ?? null })
    } catch (e) {
      log.push({ ...row, at, status: 'error', error: String((e as Error).message).slice(0, 200) })
      stop = `error ${row.code}: ${String((e as Error).message).slice(0, 120)}`
      break
    }
  }
  fs.writeFileSync(arg('log'), JSON.stringify({ stop, calls: c.callCount(), httpLog: c.log, rows: log }, null, 1))
  console.log(JSON.stringify({ stop, calls: c.callCount(), ok: log.filter((r) => r.status === 'ok').length, withFlights: log.filter((r) => r.hasFlights).length }))
}
main()
