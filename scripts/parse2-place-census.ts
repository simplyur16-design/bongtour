/**
 * 일차 장소(장소명·도시·나라) 전수 — 저장 일정 원문에서 뽑은 값의 정확·빈칸·애매 건수와 예시. DB·공급사 요청 0.
 * 사용: npx tsx scripts/parse2-place-census.ts --base=hanatour-all-stored.json --out=place-census.json
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import fs from 'node:fs'
import { storedDaysToSpec } from '../lib/parse2/common/stored'
import { hasValue } from '../lib/parse2/common/spec'

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3)
const base = JSON.parse(fs.readFileSync(arg('base')!, 'utf8')) as Array<{ id: string; code: string; countryKey: string; sch: any[]; idays: any[] }>
const bucket = (g: any) => (hasValue(g) ? 'ok' : g.reason)
const c = { name: {} as Record<string, number>, city: {} as Record<string, number>, country: {} as Record<string, number> }
const inc = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1)
let days = 0, daysNoPlace = 0, dayAmb = 0, rows = 0
const contra: Array<{ code: string; day: number; items: string[] }> = []
let composed = 0, bodyDays = 0
const dayKw: Array<Record<string, unknown>> = []
const ambSamples: Array<Record<string, unknown>> = []
for (const p of base) {
  const out = storedDaysToSpec(p.sch, p.idays, p.countryKey, { titleVsItems: true })
  for (const d of out) {
    days++
    if (d.bodyFacts) { bodyDays++; if (d.bodyFacts.composed) composed++; if (d.bodyFacts.contradictions.length) contra.push({ code: p.code, day: d.day, items: d.bodyFacts.contradictions }) }
    if (!d.places.length) { daysNoPlace++; continue }
    let amb = false
    for (const pl of d.places) {
      rows++
      inc(c.name, bucket(pl.name)); inc(c.city, bucket(pl.city)); inc(c.country, bucket(pl.country))
      if (!hasValue(pl.city)) { amb = true; if (ambSamples.length < 400) ambSamples.push({ code: p.code, day: d.day, name: (pl.name as any).value, city: (pl.city as any).detail }) }
    }
    if (amb) dayAmb++
    const sd = p.sch.find((x) => x.day === d.day)
    dayKw.push({ code: p.code, day: d.day, rawItems: ((sd?.supplierOriginal?.items ?? []) as any[]).map((x) => x.name ?? x.text), places: d.places.map((x) => `${(x.name as any).value ?? '∅'} | ${(x.city as any).value ?? 'reason:' + (x.city as any).reason} | ${(x.country as any).value ?? '∅'}`), storedKeyword: sd?.imageKeyword ?? null })
  }
}
fs.writeFileSync(arg('out')!, JSON.stringify({ days, daysNoPlace, dayAmb, rows, name: c.name, city: c.city, country: c.country, bodyDays, composed, contraCount: contra.length, contra, ambSamples: ambSamples.slice(0, 60), dayKw }, null, 1))
console.log(JSON.stringify({ days, daysNoPlace, dayAmb, rows, name: c.name, city: c.city, country: c.country, bodyDays, composed, contraCount: contra.length }))
