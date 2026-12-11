// 하나 아동가 대조(요청 0·DB 쓰기 0): 저장 표 원문(priceTableRawText)과 저장 출발행 vs 수집 코드(현재 체크아웃)가 만들어 낼 값
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import fs from 'node:fs'
import { extractHanatourThreeSlotPricesFromBlob } from '../lib/register-hanatour-price'
import { enrichHanatourDepartureInputsFromProductPriceTable } from '../lib/product-departure-to-price-rows-hanatour'

const codes = process.argv[2]!.split(',')
const rows = JSON.parse(fs.readFileSync(process.argv[3]!, 'utf8')) as Array<Record<string, any>>
const out: any[] = []
for (const code of codes) {
  const y = rows.find((r) => r.code === code)
  if (!y) { out.push({ code, missing: true }); continue }
  const blob: string = y.ss?.priceTableRawText ?? ''
  const base = extractHanatourThreeSlotPricesFromBlob(blob)
  const text = new Map<string, { a: number; c: number; i: number }>()
  for (const m of blob.matchAll(/(\d{4}-\d{2}-\d{2}) 성인 ([\d,]+)원 아동 ([\d,]+)원 유아 ([\d,]+)원/g)) text.set(m[1]!, { a: +m[2]!.replace(/,/g, ''), c: +m[3]!.replace(/,/g, ''), i: +m[4]!.replace(/,/g, '') })
  const table = { adultPrice: base?.adultPrice ?? null, childExtraBedPrice: base?.childPrice ?? null, childNoBedPrice: null, infantPrice: base?.infantPrice ?? null }
  const inputs = (y.deps as any[]).map((d) => ({ departureDate: d.date, adultPrice: d.adult }))
  const enr = enrichHanatourDepartureInputsFromProductPriceTable(inputs as any, table)
  let n = 0, withText = 0, dbOk = 0, newOk = 0
  const detail: any[] = []
  ;(y.deps as any[]).forEach((d, k) => {
    n++
    const t = text.get(d.date)
    if (!t) { detail.push({ date: d.date, adult: d.adult, db: d.childBed, noText: true }); return }
    withText++
    const nw = (enr[k] as any).childBedPrice ?? null
    if (d.childBed === t.c) dbOk++
    if (nw === t.c) newOk++
    detail.push({ date: d.date, rawAdult: t.a, rawChild: t.c, dbChildBed: d.childBed, dbChildNoBed: d.childNoBed, newChildBed: nw })
  })
  out.push({ code, tableBase: base, rows: n, rowsWithRawText: withText, dbChildEqRaw: dbOk, newChildEqRaw: newOk, detail })
}
fs.writeFileSync(process.argv[4]!, JSON.stringify(out, null, 1))
for (const o of out) console.log(o.code, o.missing ? 'MISSING' : `base ${JSON.stringify(o.tableBase)} rows ${o.rows} rawText ${o.rowsWithRawText} dbChild==raw ${o.dbChildEqRaw} newChild==raw ${o.newChildEqRaw}`)
console.log('TOTAL rows', out.reduce((a, o) => a + (o.rows ?? 0), 0), 'rawText', out.reduce((a, o) => a + (o.rowsWithRawText ?? 0), 0), 'db ok', out.reduce((a, o) => a + (o.dbChildEqRaw ?? 0), 0), 'new ok', out.reduce((a, o) => a + (o.newChildEqRaw ?? 0), 0))
