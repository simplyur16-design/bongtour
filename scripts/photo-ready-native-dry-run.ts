/**
 * 읽기 전용 비교. DB·Pixabay 호출 없음.
 * 대상: 2026-12-03 22:32 KST products.json 스냅샷(FLIP=1 창에서 pending 쓰기 0건 확인됨).
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import fs from 'node:fs'
import path from 'node:path'
import { isRegisterPendingPhotosReady, scheduleDayPhotoNotRequired } from '@/lib/register-pending-photos-ready'
import { isRegisterScheduleNoPlacePhotoDay } from '@/lib/register-schedule-day-summary-finalize'
import { getFinalScheduleDayImageUrl } from '@/lib/final-image-selection'
import { deriveDaySights, sightSearchQueriesWithNative, verifiedNativeSightAliases } from '@/lib/photo-autofill-sight'

const PRODUCTS = '/tmp/gate-dryrun/products.json'
const OUT_DIR = '/workspace/bongtour/2026-12-03/pending-heal/gate-v2'

type DayRow = {
  day?: number
  title?: string | null
  routeText?: string | null
  hotelText?: string | null
  description?: string | null
  imageUrl?: string | null
  imageManualSelected?: boolean
  imageSelectionMode?: string | null
}

function parseDays(schedule: unknown): DayRow[] {
  let raw: unknown = schedule
  if (typeof schedule === 'string') {
    try { raw = JSON.parse(schedule) } catch { return [] }
  }
  if (!Array.isArray(raw)) return []
  return raw.filter((r) => r && typeof r === 'object') as DayRow[]
}

function hasPhoto(row: DayRow): boolean {
  return Boolean(
    getFinalScheduleDayImageUrl({
      imageUrl: row.imageUrl != null ? String(row.imageUrl) : null,
      imageManualSelected: row.imageManualSelected === true,
      imageSelectionMode: typeof row.imageSelectionMode === 'string' ? row.imageSelectionMode : null,
    }),
  )
}

function oldPhotoNotRequired(row: DayRow, maxDay: number): boolean {
  const text = `${row.title ?? ''} ${row.routeText ?? ''}`
  const travel = /귀국|출발|공항/.test(text) || (maxDay >= 2 && Number(row.day) === maxDay)
  if (!travel) return false
  return isRegisterScheduleNoPlacePhotoDay({ ...row, day: Number(row.day) || 0 }, maxDay)
}

function newPhotoNotRequired(row: DayRow, maxDay: number): boolean {
  return scheduleDayPhotoNotRequired({ ...row, day: Number(row.day) || 0, title: row.title, routeText: row.routeText, hotelText: row.hotelText }, maxDay)
}

function oldReady(bg: string | null | undefined, days: DayRow[]): boolean {
  if (!String(bg ?? '').trim()) return false
  if (days.length === 0) return true
  const maxDay = days.reduce((m, r) => Math.max(m, Number(r.day) || 0), 0)
  return !days.some((row) => !oldPhotoNotRequired(row, maxDay) && !hasPhoto(row))
}

async function main() {
  const products = JSON.parse(fs.readFileSync(PRODUCTS, 'utf8')) as Array<Record<string, unknown>>
  const before = { filled: 0, emptyRequired: 0, emptyOptional: 0, ready: 0, notReady: 0, cityOnlyEmptyRequired: 0 }
  const after = { filled: 0, emptyRequired: 0, emptyOptional: 0, ready: 0, notReady: 0, cityOnlyEmptyRequired: 0 }
  let changedPhotos = 0
  const samples: Array<Record<string, unknown>> = []
  let productsWithNative = 0
  let emptyAttractionSlots = 0
  let emptyAttractionWithNative = 0

  for (const p of products) {
    const days = parseDays(p.schedule)
    const maxDay = days.reduce((m, r) => Math.max(m, Number(r.day) || 0), 0)
    const bg = (p.bgImageUrl as string | null) ?? null
    const dest = `${p.destination ?? ''} ${p.primaryDestination ?? ''}`
    if (oldReady(bg, days)) before.ready++
    else before.notReady++
    if (isRegisterPendingPhotosReady(bg, typeof p.schedule === 'string' ? p.schedule : JSON.stringify(p.schedule ?? []))) after.ready++
    else after.notReady++

    let usedNative = false
    for (const row of days) {
      const filled = hasPhoto(row)
      const oldSkip = oldPhotoNotRequired(row, maxDay)
      const newSkip = newPhotoNotRequired(row, maxDay)
      if (filled) {
        before.filled++
        after.filled++
        // 맞는 기존 사진은 교체하지 않는다
      } else if (oldSkip) before.emptyOptional++
      else before.emptyRequired++
      if (!filled && newSkip) after.emptyOptional++
      else if (!filled) after.emptyRequired++

      const routeText = String(row.routeText ?? '')
      const title = String(row.title ?? '')
      const cityOnlyEmpty = !filled && /^[가-힣A-Za-z\s]{2,12}$/.test(routeText.trim()) && !/귀국|출발|공항/.test(`${title} ${routeText}`)
      if (cityOnlyEmpty && !oldSkip) before.cityOnlyEmptyRequired++
      if (cityOnlyEmpty && !newSkip) after.cityOnlyEmptyRequired++
      if (cityOnlyEmpty && oldSkip && !newSkip) {
        /* last-day city-only newly required */
      }

      const sights = deriveDaySights({
        title: row.title ?? null,
        routeText: row.routeText ?? null,
        description: row.description ?? null,
      }, dest)
      if (sights.sights.length > 0 && !filled && !newSkip) {
        emptyAttractionSlots++
      }
      for (const sight of sights.sights) {
        const natives = verifiedNativeSightAliases(sight)
        if (natives.length === 0) continue
        usedNative = true
        if (!filled && !newSkip) emptyAttractionWithNative++
        if (samples.length < 5 || (samples.length < 12 && filled)) {
          if (samples.length < 5) {
            samples.push({
              slug: p.slug,
              day: row.day,
              attraction: sight,
              nativeAliases: natives,
              searchQueries: sightSearchQueriesWithNative(sight),
              photo: filled ? row.imageUrl : null,
              plannedReplaceExisting: false,
              note: filled ? '기존 사진 유지(교체 안 함)' : '빈 칸 — 확인된 현지어 검색어만 계획, Pixabay 미호출',
            })
          }
        }
      }
    }
    if (usedNative) productsWithNative++
  }

  const report = {
    atKst: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }) + ' KST',
    snapshot: { path: PRODUCTS, mtimeKst: '2026-12-03 22:32 KST (file mtime; FLIP=1 wrote 0 pending)' },
    nProducts: products.length,
    pixabayCalls: 0,
    changedPhotos,
    note: '기존에 채워진 사진은 교체하지 않음. Pixabay API 호출 없음(캐시 유지). 확인되지 않은 사진은 넣지 않음.',
    before,
    after,
    delta: {
      ready: after.ready - before.ready,
      emptyRequired: after.emptyRequired - before.emptyRequired,
      filled: after.filled - before.filled,
      changedPhotos,
    },
    productsWithNativeAlias: productsWithNative,
    emptyAttractionSlots,
    emptyAttractionWithNativeQuery: emptyAttractionWithNative,
    samples5: samples.slice(0, 5),
  }
  const outJson = path.join(OUT_DIR, 'photo-native-dry-run-after-ready-fix.json')
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2))
  const md = [
    '# 일차 사진 ready·현지어 별칭 dry-run (DB 쓰기 없음, Pixabay 0회)',
    '',
    `- 시각: ${report.atKst}`,
    `- 스냅샷: ${report.snapshot.path} (${report.snapshot.mtimeKst})`,
    `- 상품 수: ${report.nProducts}`,
    `- Pixabay 호출: 0 / 바뀐 사진: ${changedPhotos} (기존 사진은 교체하지 않음)`,
    '',
    '| 항목 | 변경 전 | 변경 후 | 차이 |',
    '|---|---:|---:|---:|',
    `| 채워진 칸 | ${before.filled} | ${after.filled} | ${after.filled - before.filled} |`,
    `| ready 상품 | ${before.ready} | ${after.ready} | ${after.ready - before.ready} |`,
    `| 빈 칸(사진 필요) | ${before.emptyRequired} | ${after.emptyRequired} | ${after.emptyRequired - before.emptyRequired} |`,
    `| 빈 칸(이동·귀국 생략) | ${before.emptyOptional} | ${after.emptyOptional} | ${after.emptyOptional - before.emptyOptional} |`,
    `| 바뀐 사진 | 0 | 0 | 0 |`,
    '',
    `확인된 현지어 별칭이 붙은 상품: ${productsWithNative}. 관광지 있는 빈 칸 ${emptyAttractionSlots} 중 현지어 검색어가 있는 칸 ${emptyAttractionWithNative}.`,
    '',
    '## 샘플 5건 (관광지 → 확인된 현지어 별칭 → 사진)',
    '',
    ...samples.slice(0, 5).map((s, i) => {
      const natives = (s.nativeAliases as Array<{ alias: string; source: string }>).map((a) => `${a.alias} (${a.source})`).join(', ')
      return `${i + 1}. \`${s.slug}\` day ${s.day}: **${s.attraction}** → ${natives} → ${s.photo ? String(s.photo) : '(빈 칸, 검색어: ' + (s.searchQueries as string[]).join(' / ') + ')'} — ${s.note}`
    }),
    '',
  ].join('\n')
  const outMd = path.join(OUT_DIR, 'photo-native-dry-run-after-ready-fix.md')
  fs.writeFileSync(outMd, md)
  console.log(md)
  console.log('wrote', outJson, outMd)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
