/** 저장분(JSON) 일차별 이미지 키워드: 옛 코드 저장값 vs 새 파서(일정 장소) — 공급사·DB 요청 없음 */
import fs from 'node:fs'
import { storedDaysToSpec } from '../lib/parse2/common/stored'
const src = JSON.parse(fs.readFileSync(process.argv[2]!, 'utf8')) as Array<Record<string, any>>
const rows: string[] = []
for (const p of src) {
  const days = storedDaysToSpec(p.sch, p.idays, p.countryKey)
  for (const d of days) {
    const old = (p.sch as any[]).find((x) => x.day === d.day)
    const k1 = d.imageKeyword && 'value' in d.imageKeyword ? d.imageKeyword.value : ''
    const k2 = d.imageKeyword2 && 'value' in d.imageKeyword2 ? d.imageKeyword2.value : ''
    rows.push([p.code, d.day, old?.imageKeyword ?? '', old?.imageKeyword2 ?? '', k1, k2, d.places.map((x) => ('value' in x.name ? x.name.value : '?')).join('|')].join('\t'))
  }
}
console.log('code\tday\told1\told2\tnew1\tnew2\tplaces')
console.log(rows.join('\n'))
